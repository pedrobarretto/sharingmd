import Foundation

public struct SkillFolder: Sendable {
    let folder: URL
    public let document: SkillDocument

    init(_ folder: URL) throws {
        guard try fileType(folder) == .typeDirectory,
              let data = try readFile(folder.appendingPathComponent("SKILL.md")),
              let source = String(data: data, encoding: .utf8) else {
            throw Failure(tr("Selecione uma pasta com SKILL.md em UTF-8.", "Select a folder with a UTF-8 SKILL.md file."))
        }
        document = try SkillDocument(source)
        try validateName(document.name, kind: .skills)
        self.folder = folder
    }
}

public enum ImportChoice: Identifiable, Sendable {
    case skill(SkillFolder)
    case server(ServerDefinition)

    public var name: String {
        switch self {
        case .skill(let skill): skill.document.name
        case .server(let server): server.name
        }
    }

    public var kind: Kind {
        switch self {
        case .skill: .skills
        case .server: .mcps
        }
    }

    public var id: String { kind.rawValue + "/" + name }

    public var detail: String {
        switch self {
        case .skill(let skill): skill.document.description
        case .server(let server): server.summary
        }
    }
}

extension Library {
    /// Copy and hash outside the cross-process lock. Only the preflight and atomic renames
    /// need exclusive access to the library, even when importing an entire repository.
    public func install(_ choices: [ImportChoice]) throws {
        guard !choices.isEmpty else { return }
        let stage = home.appendingPathComponent(UUID().uuidString)
        try directory(home)
        try directory(stage)
        defer { try? fm.removeItem(at: stage) }
        var names: Set<String> = []
        var moves: [(staged: URL, destination: URL)] = []
        for choice in choices {
            try Task.checkCancellation()
            guard names.insert(choice.id).inserted else {
                throw Failure(tr("Escolha apenas uma versão de ", "Choose only one version of ") + choice.name + ".")
            }
            let destination = try location(choice.kind, choice.name)
            let temp = stage.appendingPathComponent(UUID().uuidString)
            switch choice {
            case .skill(let skill):
                let version = try treeDigest(skill.folder)
                try fm.copyItem(at: skill.folder, to: temp)
                guard try treeDigest(temp) == version, try SkillFolder(temp).document.name == choice.name else {
                    throw Failure(tr("A skill mudou durante a importação.", "The skill changed during import."))
                }
            case .server(let server):
                try writeFile(Data(server.json.utf8), to: temp)
            }
            moves.append((temp, destination))
        }
        try Task.checkCancellation()
        try locked {
            for move in moves where try fileType(move.destination) != nil {
                throw Failure(move.destination.lastPathComponent + tr(" já está na biblioteca. Atualize a lista.", " is already in the library. Refresh the list."))
            }
            var installed: [URL] = []
            do {
                for move in moves {
                    try fm.moveItem(at: move.staged, to: move.destination)
                    installed.append(move.destination)
                }
            } catch {
                for path in installed { try? fm.removeItem(at: path) }
                throw error
            }
        }
    }
}

public struct GitHubSource: Sendable {
    public let repository: String
    public let requested: Set<String>
    fileprivate let scope: (commit: String, paths: Set<String>)?

    public init(_ input: String) throws {
        var words = trim(input).split(whereSeparator: \.isWhitespace).map(String.init)
        let invalid = Failure(tr("Use autor/repositório, um link do GitHub ou npx skills add autor/repositório.", "Use owner/repository, a GitHub link, or npx skills add owner/repository."))
        if words.first == "npx" || words.first == "bunx" { words.removeFirst() }
        if words.starts(with: ["skills", "add"]) { words.removeFirst(2) }
        guard !words.isEmpty else { throw invalid }
        var repo = words.removeFirst()
        if let components = URLComponents(string: repo), components.scheme?.lowercased() == "https",
           components.host?.lowercased() == "github.com", components.user == nil, components.password == nil,
           components.port == nil, components.path.hasPrefix("/") {
            repo = String(components.percentEncodedPath.dropFirst())
        }
        if repo.hasSuffix("/") { repo.removeLast() }
        if repo.hasSuffix(".git") { repo.removeLast(4) }
        guard matches(repo, "^[a-zA-Z0-9][a-zA-Z0-9-]*/[a-zA-Z0-9_.-]+$"),
              !repo.hasSuffix("/."), !repo.hasSuffix("/..") else { throw invalid }
        repository = repo
        var names: Set<String> = []
        while !words.isEmpty {
            switch words.removeFirst() {
            case "--skill", "-s":
                guard !words.isEmpty else { throw invalid }
                let name = words.removeFirst()
                try validateName(name, kind: .skills)
                names.insert(name)
            case "-g", "-y", "--global", "--yes": continue
            default: throw invalid
            }
        }
        requested = names
        scope = nil
    }

    // The installer pins a multi-skill folder to a GitHub commit. Never fall back to HEAD.
    public init(documents: [URL]) throws {
        let invalid = Failure(tr("Confira os links da pasta no GitHub.", "Check the GitHub folder links."))
        guard let first = documents.first, first.pathComponents.count >= 6 else { throw invalid }
        let parts = first.pathComponents
        let source = try GitHubSource(parts[1] + "/" + parts[2])
        guard matches(parts[4], "^[a-f0-9]{40}$") else { throw invalid }
        var paths = Set<String>()
        for url in documents {
            guard url.scheme == "https", url.host == "github.com", url.pathComponents.prefix(5) == parts.prefix(5),
                  url.pathComponents[3] == "blob", url.lastPathComponent == "SKILL.md" else { throw invalid }
            paths.insert(url.pathComponents.dropFirst(5).joined(separator: "/"))
        }
        repository = source.repository
        requested = []
        scope = (parts[4], paths)
    }
}

// Keeps the private checkout alive only while the result is in use.
public final class RepositoryImport: Sendable {
    private let temporary: URL
    public let choices: [ImportChoice]
    public let source: GitHubSource

    public init(_ source: GitHubSource, kind: Kind) async throws {
        self.source = source
        temporary = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try directory(temporary)
        let checkout = temporary.appendingPathComponent("source")
        do {
            let deadline = ContinuousClock.now.advanced(by: .seconds(60))
            let remote = "https://github.com/" + source.repository + ".git"
            if let scope = source.scope {
                try await Self.git(["init", "--quiet", "source"], in: temporary, until: deadline)
                try await Self.git(["fetch", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", remote, scope.commit],
                                   in: checkout, until: deadline)
                try await Self.git(["checkout", "--detach", "--quiet", "FETCH_HEAD"], in: checkout, until: deadline)
            } else {
                try await Self.git(["clone", "--depth=1", "--no-tags", "--no-recurse-submodules", "--", remote, "source"],
                                   in: temporary, until: deadline)
            }
            try fm.removeItem(at: checkout.appendingPathComponent(".git"))
            choices = try Self.discover(in: checkout, kind: kind, allowed: source.scope?.paths)
            if choices.isEmpty {
                throw Failure(kind == .skills ? tr("Nenhum SKILL.md válido neste repositório.", "No valid SKILL.md in this repository.") :
                    tr("Nenhum MCP compatível. Procure um comando ou URL no README e use a aba Comando ou URL.", "No compatible MCP server. Look for a command or URL in the README and use the Command or URL tab."))
            }
        } catch {
            try? fm.removeItem(at: temporary)
            throw error
        }
    }

    public func folder(of choice: ImportChoice) -> String? {
        guard case .skill(let skill) = choice else { return nil }
        let base = temporary.appendingPathComponent("source").path
        guard skill.folder.path.hasPrefix(base + "/") else { return nil }
        return String(skill.folder.path.dropFirst(base.count + 1))
    }

    deinit {
        let directory = temporary
        Task.detached(priority: .utility) { try? fm.removeItem(at: directory) }
    }

    private static func git(_ arguments: [String], in temporary: URL, until deadline: ContinuousClock.Instant) async throws {
        try Task.checkCancellation()
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        task.currentDirectoryURL = temporary
        task.environment = ["PATH": "/usr/bin:/bin", "HOME": temporary.path, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null",
                            "GIT_ALLOW_PROTOCOL": "https", "GIT_TERMINAL_PROMPT": "0"]
        task.arguments = ["-c", "core.hooksPath=/dev/null"] + arguments
        task.standardInput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try task.run()
        defer { if task.isRunning { task.terminate() } }
        while task.isRunning {
            guard ContinuousClock.now < deadline else { throw Failure(tr("O GitHub demorou para responder. Tente de novo.", "GitHub took too long to respond. Try again.")) }
            try await Task.sleep(for: .milliseconds(100))
        }
        guard task.terminationStatus == 0 else {
            throw Failure(tr("Não foi possível baixar o repositório. Confira o endereço, o acesso público e a instalação do Git.", "Couldn’t download the repository. Check the address, public access, and Git installation."))
        }
    }

    static func discover(in checkout: URL, kind: Kind, allowed: Set<String>? = nil) throws -> [ImportChoice] {
        // Enumerate relative paths. URL enumeration can turn /var into /private/var on macOS,
        // breaking both commit-scoped path checks and curated folder matching.
        guard let paths = fm.enumerator(atPath: checkout.path) else {
            throw Failure(tr("Não foi possível ler o repositório.", "Couldn’t read the repository."))
        }
        var results: [ImportChoice] = []
        for case let relative as String in paths {
            try Task.checkCancellation()
            let file = checkout.appendingPathComponent(relative)
            let name = file.lastPathComponent
            if [".git", "node_modules"].contains(name) { paths.skipDescendants(); continue }
            if let allowed, !allowed.contains(relative) { continue }
            if kind == .skills, name == "SKILL.md", let skill = try? SkillFolder(file.deletingLastPathComponent()) {
                results.append(.skill(skill))
            } else if kind == .mcps, [".mcp.json", "mcp.json", "server.json"].contains(name),
                      let data = try? readFile(file) {
                results.append(contentsOf: ServerDefinition.discover(data).map(ImportChoice.server))
            }
        }
        return results.sorted { $0.name < $1.name }
    }
}
