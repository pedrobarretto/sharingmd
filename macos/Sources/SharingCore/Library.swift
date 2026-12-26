import Foundation
import Yams
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto
#endif

public struct Failure: LocalizedError {
    public let errorDescription: String?
    public init(_ message: String) { errorDescription = message }
}

public enum Kind: String, CaseIterable, Identifiable, Sendable {
    case memories, skills, mcps
    public var id: String { rawValue }
    public var title: String {
        switch self {
        case .memories: return tr("Memórias", "Memories")
        case .skills: return "Skills"
        case .mcps: return tr("Servidores MCP", "MCP servers")
        }
    }
    public var suffix: String {
        switch self {
        case .memories: return ".md"
        case .skills: return ""
        case .mcps: return ".json"
        }
    }
}

public struct Item: Identifiable, Sendable {
    public let kind: Kind
    public let name: String
    public let title: String
    public let body: String
    public let summary: String
    public let version: String
    public let links: [String]
    public let modified: Date
    public var id: String { kind.rawValue + "/" + name }
    public var source: String { kind == .memories ? "# \(title)\n\n\(body)\n" : body }
}

typealias Object = [String: Any]
let fm = FileManager.default
func encodeJSON(_ value: Any, pretty: Bool = false) throws -> Data {
    try JSONSerialization.data(withJSONObject: value, options: pretty
        ? [.sortedKeys, .prettyPrinted, .withoutEscapingSlashes] : [.withoutEscapingSlashes])
}

func digest(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }
func trim(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

func fileType(_ path: URL) throws -> FileAttributeType? {
    do {
        let attr = try fm.attributesOfItem(atPath: path.path)
        return attr[.type] as? FileAttributeType
    } catch CocoaError.fileReadNoSuchFile { return nil }
      catch CocoaError.fileNoSuchFile { return nil }
}

func directory(_ path: URL) throws {
    if try fileType(path) == nil {
        try fm.createDirectory(at: path, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
    }
    guard try fileType(path) == .typeDirectory else { throw Failure(tr("Pasta inválida ou link em ", "Invalid folder or link at ") + path.path) }
}

func readFile(_ path: URL) throws -> Data? {
    guard let type = try fileType(path) else { return nil }
    guard type == .typeRegular else { throw Failure(tr("Arquivo inválido ou link em ", "Invalid file or link at ") + path.path) }
    return try Data(contentsOf: path)
}

func writeFile(_ bytes: Data, to path: URL) throws {
    let parent = path.deletingLastPathComponent()
    try directory(parent)
    let temp = parent.appendingPathComponent(".sharingmd-" + UUID().uuidString)
    guard fm.createFile(atPath: temp.path, contents: bytes, attributes: [.posixPermissions: 0o600]) else {
        throw Failure(tr("Não foi possível escrever em ", "Couldn’t write to ") + parent.path)
    }
    defer { try? fm.removeItem(at: temp) }
    guard rename(temp.path, path.path) == 0 else { throw Failure(tr("Falha ao salvar ", "Couldn’t save ") + path.path) }
}

func matches(_ string: String, _ pattern: String) -> Bool {
    string.range(of: pattern, options: .regularExpression).map { $0 == string.startIndex..<string.endIndex } ?? false
}

func validateName(_ name: String, kind: Kind) throws {
    guard !trim(name).isEmpty else {
        throw Failure(tr("Informe um identificador, como guia-de-estilo.", "Enter an identifier, such as style-guide."))
    }
    guard name != "constructor", !(kind == .skills && ["synced", "anthropic-skills"].contains(name)),
          !(kind == .mcps && name == "sharingmd") else {
        throw Failure(tr("Este identificador é reservado. Escolha outro.", "This identifier is reserved. Choose another one."))
    }
    guard name.utf8.count <= 64, matches(name, "^[a-z0-9]+([-_][a-z0-9]+)*$"),
          kind != .skills || !name.contains("_") else {
        throw Failure(tr("Use até 64 letras minúsculas sem acentos ou números. Separe as palavras com hífens.",
                         "Use up to 64 lowercase letters or numbers. Separate words with hyphens."))
    }
}

func serverConfig(_ source: String) throws -> Object {
    let invalid = Failure(tr("Confira o JSON do MCP. Use stdio ou http, sem credenciais, e apenas nomes de variáveis.", "Check the MCP JSON. Use stdio or http, omit credentials, and use only variable names."))
    guard var data = try? JSONSerialization.jsonObject(with: Data(source.utf8)) as? Object else {
        throw Failure(tr("O JSON está incompleto ou inválido. Confira as aspas, as vírgulas e as chaves.",
                         "This JSON is incomplete or invalid. Check the quotes, commas, and braces."))
    }
    guard let type = data["type"] as? String else { throw invalid }
    func variable(_ s: String) -> Bool { matches(s, "^[A-Za-z_][A-Za-z_0-9]*$") }
    if type == "stdio" {
        guard Set(data.keys).isSubset(of: ["type", "command", "args", "env"]),
              let command = data["command"] as? String, !trim(command).isEmpty,
              !command.contains(where: { $0.isNewline || $0 == "\0" }),
              let args = (data["args"] ?? [String]()) as? [String], args.allSatisfy({ !$0.contains("\0") }),
              let env = (data["env"] ?? [String]()) as? [String], env.allSatisfy(variable) else { throw invalid }
        data["command"] = trim(command)
        data["args"] = args
        data["env"] = env
    } else {
        guard type == "http", Set(data.keys).isSubset(of: ["type", "url", "tokenEnv"]),
              let text = data["url"] as? String, let url = URLComponents(string: text),
              ["http", "https"].contains(url.scheme?.lowercased() ?? ""), !(url.host ?? "").isEmpty,
              url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
              data["tokenEnv"] == nil || variable(data["tokenEnv"] as? String ?? "") else { throw invalid }
    }
    return data
}

public struct SkillDocument: Sendable {
    public let name: String
    public let description: String
    public let markdown: String

    public init(_ source: String) throws {
        struct Header: Decodable { let name: String; let description: String }
        let text = source.replacingOccurrences(of: "\r\n", with: "\n") + "\n"
        guard text.hasPrefix("---\n"), let end = text.dropFirst(4).range(of: "\n---\n"),
              let info = try? YAMLDecoder().decode(Header.self, from: String(text[..<end.lowerBound].dropFirst(4))),
              !trim(info.description).isEmpty else {
            throw Failure(tr("Preencha name e description no cabeçalho YAML de SKILL.md.", "Fill in name and description in the SKILL.md YAML header."))
        }
        name = info.name
        description = info.description
        markdown = String(text[end.upperBound...].dropLast())
    }
}

func skillDescription(_ source: String, name: String) throws -> String {
    let document = try SkillDocument(source)
    guard document.name == name else {
        throw Failure(tr("O campo name de SKILL.md deve ser igual a ", "The SKILL.md name field must match ") + name + ".")
    }
    return document.description
}

// Match the CLI's version of the entire skill, including assets and executable bits.
func treeDigest(_ root: URL) throws -> String {
    var hash = SHA256()
    func walk(_ dir: URL, _ prefix: String) throws {
        guard try fileType(dir) == .typeDirectory else { throw Failure(tr("Pasta inválida em ", "Invalid folder at ") + dir.path) }
        let names = try fm.contentsOfDirectory(atPath: dir.path).sorted { $0.utf16.lexicographicallyPrecedes($1.utf16) }
        for name in names {
            let path = dir.appendingPathComponent(name)
            let lower = name.lowercased()
            guard ![".git", ".gitattributes", ".gitmodules", ".ssh", "node_modules", ".ds_store"].contains(lower),
                  !lower.hasPrefix(".env"), !lower.hasSuffix(".pem"), !lower.hasSuffix(".key") else {
                throw Failure(tr("Remova o arquivo sensível ou local antes de importar: ", "Remove this sensitive or local file before importing: ") + name)
            }
            if try fileType(path) == .typeDirectory {
                try walk(path, prefix + name + "/")
            } else if let bytes = try readFile(path) {
                let mode = try fm.attributesOfItem(atPath: path.path)[.posixPermissions] as? NSNumber
                let entry: [Any] = [prefix + name, ((mode?.intValue ?? 0) & 0o100) != 0, digest(bytes)]
                hash.update(data: try encodeJSON(entry))
            }
        }
    }
    try walk(root, "")
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
}

public struct LibraryBusy: LocalizedError {
    public var errorDescription: String? {
        tr("A biblioteca ainda está sendo atualizada. Tente de novo quando a operação terminar.",
           "The library is still updating. Try again when the current operation finishes.")
    }
}

public struct Library: Sendable, Equatable {
    public let home: URL
    public let user: URL
    public var root: URL { home.appendingPathComponent("library") }

    public init(home: URL? = nil, user: URL = FileManager.default.homeDirectoryForCurrentUser) {
        self.user = user
        self.home = home ?? ProcessInfo.processInfo.environment["SHARINGMD_HOME"].map { URL(fileURLWithPath: $0) }
            ?? user.appendingPathComponent(".sharingmd")
    }

    // Only retry contention at lock acquisition. Callers pass one transaction or a read.
    // A suspended wait leaves the main thread free and never removes another process's lock.
    public func perform<T>(_ operation: @Sendable (Library) throws -> T) async throws -> T {
        let deadline = ContinuousClock.now.advanced(by: .seconds(3))
        var delay = 35
        while true {
            try Task.checkCancellation()
            do { return try operation(self) }
            catch is LibraryBusy where ContinuousClock.now < deadline {
                try await Task.sleep(for: .milliseconds(delay))
                delay = min(delay * 2, 250)
            }
        }
    }

    // Same cross-process exclusion as the CLI. Keep the lock across reads and mutations.
    func locked<T>(_ action: () throws -> T) throws -> T {
        try directory(home)
        let lock = home.appendingPathComponent(".lock")
        let fd = open(lock.path, O_WRONLY | O_CREAT | O_EXCL, 0o600)
        guard fd >= 0 else {
            if errno == EEXIST { throw LibraryBusy() }
            throw Failure(tr("Sem acesso de gravação em ", "No write access to ") + home.path)
        }
        let handle = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        defer { try? handle.close(); try? fm.removeItem(at: lock) }
        try handle.write(contentsOf: Data(String(getpid()).utf8))
        try initialize()
        return try action()
    }

    func initialize() throws {
        try directory(root)
        try directory(root.appendingPathComponent("logins"))
        for kind in Kind.allCases { try directory(root.appendingPathComponent(kind.rawValue)) }
    }

    func location(_ kind: Kind, _ name: String) throws -> URL {
        try validateName(name, kind: kind)
        return root.appendingPathComponent(kind.rawValue).appendingPathComponent(name + kind.suffix)
    }

    public func file(for item: Item) throws -> URL {
        let path = try location(item.kind, item.name)
        return item.kind == .skills ? path.appendingPathComponent("SKILL.md") : path
    }

    func load(_ kind: Kind, _ name: String) throws -> Item? {
        let path = try location(kind, name)
        guard let type = try fileType(path) else { return nil }
        if kind == .skills && type != .typeDirectory { throw Failure(tr("Pasta de skill inválida.", "Invalid skill folder.")) }
        let file = kind == .skills ? path.appendingPathComponent("SKILL.md") : path
        guard let raw = try readFile(file), let source = String(data: raw, encoding: .utf8) else {
            throw Failure(tr("Arquivo ausente ou fora de UTF-8 em ", "Missing or non-UTF-8 file at ") + file.path)
        }
        var title = name, body = source, summary = ""
        switch kind {
        case .memories:
            if source.hasPrefix("# "), let newline = source.firstIndex(where: { $0.isNewline }) {
                title = trim(String(source[..<newline].dropFirst(2)))
                body = String(source[source.index(after: newline)...])
            }
            body = trim(body)
            summary = String(body.prefix(230))
        case .skills:
            summary = try skillDescription(source, name: name)
        case .mcps:
            let config = try serverConfig(source)
            summary = (config["url"] ?? config["command"]) as? String ?? ""
        }
        let modified = try fm.attributesOfItem(atPath: file.path)[.modificationDate] as? Date ?? .distantPast
        return try Item(kind: kind, name: name, title: title, body: body, summary: summary,
                        version: kind == .skills ? treeDigest(path) : digest(raw),
                        links: kind == .memories ? memoryLinks(body) : [], modified: modified)
    }

    func catalog(_ kinds: [Kind] = Kind.allCases) throws -> [Item] {
        var items: [Item] = []
        for kind in kinds {
            let dir = root.appendingPathComponent(kind.rawValue)
            for filename in try fm.contentsOfDirectory(atPath: dir.path) where filename != ".DS_Store" {
                guard kind.suffix.isEmpty || filename.hasSuffix(kind.suffix) else {
                    throw Failure(tr("Arquivo inesperado: ", "Unexpected file: ") + filename)
                }
                do {
                    if let item = try load(kind, String(filename.dropLast(kind.suffix.count))) { items.append(item) }
                } catch {
                    throw Failure(kind.rawValue + "/" + filename + " · " + error.localizedDescription)
                }
            }
        }
        return items.sorted { $0.modified > $1.modified }
    }

    public func items(_ kinds: [Kind] = Kind.allCases) throws -> [Item] { try locked { try catalog(kinds) } }
    public func memory(_ id: String) throws -> Item? { try locked { try load(.memories, id) } }

    @discardableResult
    public func save(_ kind: Kind, name: String, title: String = "", body: String, version: String? = nil) throws -> Item {
        try locked {
            let path = try location(kind, name)
            guard try load(kind, name)?.version == version else {
                if version == nil {
                    throw Failure(tr("Este identificador já está em uso. Escolha outro ou edite o item existente.",
                                     "This identifier is already in use. Choose another one or edit the existing item."))
                }
                throw Failure(tr("Este item mudou em outra sessão. Copie suas edições e reabra a versão mais recente.",
                                 "This item changed in another session. Copy your edits and reopen the latest version."))
            }
            var content = body
            switch kind {
            case .memories:
                guard !trim(title).isEmpty, !title.contains(where: { $0.isNewline }), trim(title).utf16.count <= 160,
                      !trim(body).isEmpty, trim(body).utf16.count <= 200000 else {
                    throw Failure(tr("Informe o título em uma linha (até 160 caracteres) e o texto da memória (até 200 mil).", "Enter a single-line title (up to 160 characters) and memory text (up to 200,000 characters)."))
                }
                content = "# \(trim(title))\n\n\(trim(body))\n"
            case .skills:
                _ = try skillDescription(body, name: name)
            case .mcps:
                content = String(decoding: try encodeJSON(serverConfig(body), pretty: true), as: UTF8.self) + "\n"
            }
            let file = kind == .skills ? path.appendingPathComponent("SKILL.md") : path
            try writeFile(Data(content.utf8), to: file)
            guard let saved = try load(kind, name) else { throw Failure(tr("Falha ao salvar.", "Couldn’t save.")) }
            return saved
        }
    }

    @discardableResult
    public func importSkill(_ source: URL) throws -> String {
        try importSkills([source])[0]
    }

    @discardableResult
    public func importSkills(_ sources: [URL]) throws -> [String] {
        let choices = try sources.map { ImportChoice.skill(try SkillFolder($0)) }
        try install(choices)
        return choices.map(\.name)
    }

    public func remove(_ item: Item) throws { try remove([item]) }

    public func remove(_ items: [Item]) throws {
        guard let first = items.first else { return }
        try locked {
            guard items.allSatisfy({ $0.kind == first.kind }), Set(items.map(\.id)).count == items.count else {
                throw Failure(tr("Confira os itens selecionados.", "Check your selection."))
            }
            let trash = home.appendingPathComponent("trash").appendingPathComponent(UUID().uuidString)
            let paths = try items.map { item in
                let path = try location(item.kind, item.name)
                guard try load(item.kind, item.name)?.version == item.version else {
                    throw Failure(tr("“\(item.title)” mudou em outra sessão. Atualize a lista antes de excluir.",
                                     "“\(item.title)” changed in another session. Refresh the list before deleting."))
                }
                return (path, trash.appendingPathComponent(path.lastPathComponent))
            }
            try directory(trash)
            var moved = 0
            do {
                for (source, destination) in paths {
                    try fm.moveItem(at: source, to: destination)
                    moved += 1
                }
            } catch {
                for (source, destination) in paths.prefix(moved).reversed() {
                    try fm.moveItem(at: destination, to: source)
                }
                throw error
            }
        }
    }
}
