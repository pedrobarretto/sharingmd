import SharingCore
import SwiftUI

// Both clients use the same address checks, size limits and digest comparison.
private struct Download: Decodable {
    let id: String
    let source: String
    let version: String
    let files: [File]
    struct File: Decodable {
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

struct RemoteSkill: View {
    let library: Library
    let installed: Set<String>
    let added: (String) -> Void
    @Binding var saving: Bool
    @State private var source = ""
    @State private var preview: Download?
    @State private var problem: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(tr("URL pública de SKILL.md ou de uma pasta do GitHub", "Public SKILL.md URL or GitHub folder")).font(.headline)
            HStack {
                TextField("https://…/SKILL.md", text: $source)
                    .textFieldStyle(.roundedBorder).controlSize(.large)
                    .onChange(of: source) { preview = nil; problem = nil }
                    .onSubmit { fetch(nil) }
                Button(tr("Revisar", "Review")) { fetch(nil) }.buttonStyle(ActionStyle()).disabled(source.isEmpty)
            }
            if let preview {
                HStack {
                    Text(verbatim: preview.id).font(.title3.bold())
                    Spacer()
                    if installed.contains(preview.id) {
                        Text(tr("Na biblioteca", "In library")).foregroundStyle(Color.connected)
                    } else {
                        Button(tr("Instalar na biblioteca", "Install in library")) { fetch(preview.version) }
                            .buttonStyle(ActionStyle(prominent: true))
                    }
                }
                ScrollView {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(preview.files, id: \.path) { file in
                            Label(file.path, systemImage: file.executable ? "terminal" : "doc")
                        }
                        Divider()
                        Text(verbatim: preview.source).font(.body.monospaced()).textSelection(.enabled)
                    }.frame(maxWidth: .infinity, alignment: .leading).padding()
                }.raisedSurface()
            } else {
                Text(tr("Links HTTPS diretos importam um arquivo. Uma pasta do GitHub inclui arquivos de apoio. Revise os scripts antes de usar.", "Direct HTTPS links import one file. GitHub folders include supporting files. Review scripts before use."))
                    .foregroundStyle(Color.muted)
            }
            if let problem { Notice(text: problem) }
            Spacer(minLength: 0)
        }
    }

    private func fetch(_ version: String?) {
        let address = source.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !saving, !address.isEmpty else { return }
        saving = true
        problem = nil
        let home = library.home
        Task {
            defer { saving = false }
            do {
                let data = try await Task.detached { try runInstaller(address, home: home, confirming: version) }.value
                if version != nil, let preview {
                    added("skills/" + preview.id)
                    dismiss()
                } else {
                    guard let result = try? JSONDecoder().decode(Download.self, from: data) else {
                        throw Failure(tr("Use a aba GitHub para escolher entre várias skills.", "Use the GitHub tab to choose between multiple skills."))
                    }
                    preview = result
                }
            } catch { problem = error.localizedDescription }
        }
    }
}
