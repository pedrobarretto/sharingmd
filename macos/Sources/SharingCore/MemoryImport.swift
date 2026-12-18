import Foundation

public struct MemoryPreview: Decodable, Sendable {
    public struct Note: Decodable, Identifiable, Sendable {
        public let key, agent, project, source, title, body: String
        public let duplicate: Bool
        public var id: String { key }
        public var group: String { agent + " · " + project }
    }

    public let notes: [Note]
    public let skipped: Int
    public let truncated: Bool
}

extension ManagedGateway {
    // Use only the bundled, verified CLI. A custom gateway must never receive local memories.
    public func previewMemories(in library: Library) throws -> MemoryPreview {
        try prepare()
        return try JSONDecoder().decode(MemoryPreview.self, from: memoryCommand(library.home))
    }

    public func importMemories(in library: Library, keys: Set<String>) throws -> [String] {
        struct Result: Decodable { let imported: [String] }
        let output = try memoryCommand(library.home, selection: JSONEncoder().encode(keys))
        return try JSONDecoder().decode(Result.self, from: output).imported
    }

    private func memoryCommand(_ home: URL, selection: Data? = nil) throws -> Data {
        let task = Process(), output = Pipe(), input = Pipe()
        task.executableURL = URL(fileURLWithPath: path)
        task.arguments = ["import-memories", "--home", home.path] + (selection == nil ? ["--dry-run"] : [])
        task.standardInput = input
        task.standardOutput = output
        task.standardError = FileHandle.nullDevice
        try task.run()
        if let selection { try input.fileHandleForWriting.write(contentsOf: selection) }
        try input.fileHandleForWriting.close()
        let data = try output.fileHandleForReading.readToEnd() ?? Data()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else {
            throw Failure(tr("Não foi possível concluir. Confira a biblioteca e atualize a prévia antes de tentar novamente.", "Couldn’t complete the operation. Check your library and refresh the preview before retrying."))
        }
        return data
    }
}
