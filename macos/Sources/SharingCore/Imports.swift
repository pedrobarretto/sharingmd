import Foundation

public struct SkillFolder {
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

public enum ImportChoice: Identifiable {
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
    // Stage and validate the entire selection before publishing any of it.
    public func install(_ choices: [ImportChoice]) throws {
        try locked {
            let stage = home.appendingPathComponent(UUID().uuidString)
            try directory(stage)
            defer { try? fm.removeItem(at: stage) }
            var moves: [(URL, URL)] = []
            for choice in choices {
                let destination = try location(choice.kind, choice.name)
                let temp = stage.appendingPathComponent(UUID().uuidString)
                guard try fileType(destination) == nil, !moves.contains(where: { $0.1 == destination }) else {
                    throw Failure(tr("Identificador duplicado ou já adicionado: ", "Duplicate or previously added identifier: ") + choice.name)
                }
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
            var installed: [URL] = []
            do {
                for (temp, destination) in moves {
                    try fm.moveItem(at: temp, to: destination)
                    installed.append(destination)
                }
            } catch {
                for path in installed { try? fm.removeItem(at: path) }
                throw error
            }
        }
    }
}

public struct GitHubSource {
    public let repository: String
    public let requested: Set<String>

    public init(_ input: String) throws {
        var words = trim(input).split(whereSeparator: \.isWhitespace).map(String.init)
        let invalid = Failure(tr("Use autor/repositório, um link do GitHub ou npx skills add autor/repositório.", "Use owner/repository, a GitHub link, or npx skills add owner/repository."))
        if words.first == "npx" || words.first == "bunx" { words.removeFirst() }
        if words.starts(with: ["skills", "add"]) { words.removeFirst(2) }
        guard !words.isEmpty else { throw invalid }
        var repo = words.removeFirst()
        if repo.hasPrefix("https://github.com/") { repo.removeFirst("https://github.com/".count) }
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
    }
}

// Keeps the private checkout alive only while the result is in use.
public final class RepositoryImport {
    private let temporary: URL
    public let choices: [ImportChoice]
    public let source: GitHubSource

    public init(_ source: GitHubSource, kind: Kind) async throws {
        self.source = source
        temporary = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try directory(temporary)
        let checkout = temporary.appendingPathComponent("source")
        do {
            let task = Process()
            task.executableURL = URL(fileURLWithPath: "/usr/bin/git")
            task.currentDirectoryURL = temporary
            task.environment = ["PATH": "/usr/bin:/bin", "HOME": temporary.path, "GIT_CONFIG_NOSYSTEM": "1",
                                "GIT_ALLOW_PROTOCOL": "https", "GIT_TERMINAL_PROMPT": "0"]
            task.arguments = ["-c", "core.hooksPath=/dev/null", "clone", "--depth=1", "--no-tags",
                              "--no-recurse-submodules", "--", "https://github.com/" + source.repository + ".git", "source"]
            task.standardInput = FileHandle.nullDevice
            task.standardError = FileHandle.nullDevice
            try task.run()
            let deadline = ContinuousClock.now.advanced(by: .seconds(90))
            defer { if task.isRunning { task.terminate() } }
            while task.isRunning {
                guard ContinuousClock.now < deadline else { throw Failure(tr("O GitHub demorou para responder. Tente de novo.", "GitHub took too long to respond. Try again.")) }
                try await Task.sleep(for: .milliseconds(100))
            }
            guard task.terminationStatus == 0 else {
                throw Failure(tr("Não foi possível baixar o repositório. Confira o endereço, o acesso público e a instalação do Git.", "Couldn’t download the repository. Check the address, public access, and Git installation."))
            }
            try fm.removeItem(at: checkout.appendingPathComponent(".git"))
            choices = try Self.discover(in: checkout, kind: kind)
            if choices.isEmpty {
                throw Failure(kind == .skills ? tr("Nenhum SKILL.md válido neste repositório.", "No valid SKILL.md in this repository.") :
                    tr("Nenhum MCP compatível. Procure um comando ou URL no README e use a aba Comando ou URL.", "No compatible MCP server. Look for a command or URL in the README and use the Command or URL tab."))
            }
        } catch {
            try? fm.removeItem(at: temporary)
            throw error
        }
    }

    deinit { try? fm.removeItem(at: temporary) }

    static func discover(in checkout: URL, kind: Kind) throws -> [ImportChoice] {
        guard let paths = fm.enumerator(at: checkout, includingPropertiesForKeys: nil) else {
            throw Failure(tr("Não foi possível ler o repositório.", "Couldn’t read the repository."))
        }
        var results: [ImportChoice] = []
        for case let file as URL in paths {
            try Task.checkCancellation()
            let name = file.lastPathComponent
            if [".git", "node_modules"].contains(name) { paths.skipDescendants(); continue }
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
