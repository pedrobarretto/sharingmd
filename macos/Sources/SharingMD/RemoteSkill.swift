import SharingCore
import SwiftUI

// Both clients use the same address checks, size limits and digest comparison.
struct RemoteSkill: Decodable, Sendable {
    let id: String
    let source: String
    let version: String
    let files: [File]
    struct File: Decodable, Sendable {
        let path: String
        let executable: Bool
    }
}

private func runInstaller(_ source: String, home: URL, confirming version: String?) throws -> Data {
    let task = Process()
    var arguments = ["--home", home.path, "install"]
    if let version { arguments += ["--confirm", version] }
    arguments += ["--", source]
    #if SHARINGMD_APP
    guard let gateway = ManagedGateway.bundled else { throw Failure(tr("Reinstale o app.", "Reinstall the app.")) }
    try gateway.prepare()
    task.executableURL = URL(fileURLWithPath: gateway.path)
    task.arguments = arguments
    #else
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../..")
    task.executableURL = URL(fileURLWithPath: "/usr/bin/env")
    task.arguments = ["node", root.appendingPathComponent("src/cli.js").standardizedFileURL.path] + arguments
    #endif
    let output = Pipe()
    task.standardInput = FileHandle.nullDevice
    task.standardOutput = output
    task.standardError = FileHandle.nullDevice
    try task.run()
    let data = output.fileHandleForReading.readDataToEndOfFile()
    task.waitUntilExit()
    guard task.terminationStatus == 0 else {
        throw Failure(version == nil
            ? tr("Confira o link público e o cabeçalho do SKILL.md.", "Check the public link and SKILL.md header.")
            : tr("A instalação falhou. Confira se a origem mudou ou se a skill já existe.", "Install failed. Check for a changed source or an existing skill."))
    }
    return data
}

enum SkillPreview: Sendable {
    case file(RemoteSkill)
    case folder(GitHubSource)

    static func fetch(_ address: String, home: URL) async throws -> SkillPreview {
        struct Folder: Decodable {
            struct Entry: Decodable { let url: URL }
            let choices: [Entry]
        }
        let data = try runInstaller(address, home: home, confirming: nil)
        try Task.checkCancellation()
        if let result = try? JSONDecoder().decode(RemoteSkill.self, from: data) { return .file(result) }
        let folder = try JSONDecoder().decode(Folder.self, from: data)
        return .folder(try GitHubSource(documents: folder.choices.map(\.url)))
    }
}

extension RemoteSkill {
    func install(_ address: String, home: URL) async throws {
        _ = try runInstaller(address, home: home, confirming: version)
    }
}

struct SkillPreviewContents: View {
    let preview: RemoteSkill
    let installed: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                ProviderIcon(skill: preview.id, size: 32)
                Text(verbatim: preview.id).font(.title3.weight(.semibold))
                Spacer()
                if installed { Badge(tr("Na biblioteca", "In library"), .success) }
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(preview.files, id: \.path) { file in
                        Label(file.path, systemImage: file.executable ? "terminal" : "doc")
                            .foregroundStyle(file.executable ? Color.caution : Color.muted)
                    }
                    Divider()
                    Text(verbatim: preview.source).font(.body.monospaced()).textSelection(.enabled)
                }.frame(maxWidth: .infinity, alignment: .leading).padding(.trailing, 10)
            }
        }
    }
}
