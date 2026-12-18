import Foundation

/// Only the launcher shipped in the app can install its pinned, private runtime.
/// Custom executables remain under the user's control.
public struct ManagedGateway: Sendable {
    public let path: String
    public let cliVersion: String
    public let nodeVersion: String

    public static let bundled = Bundle.main.resourceURL.flatMap { ManagedGateway(folder: $0.appendingPathComponent("Gateway")) }

    init?(folder: URL) {
        let launcher = folder.appendingPathComponent("sharingmd")
        guard fm.isExecutableFile(atPath: launcher.path),
              let cli = try? String(contentsOf: folder.appendingPathComponent("version.txt"), encoding: .utf8),
              let pins = try? String(contentsOf: folder.appendingPathComponent("node.txt"), encoding: .utf8),
              let node = pins.split(separator: "\n").first else { return nil }
        path = launcher.path
        cliVersion = trim(cli)
        nodeVersion = String(node)
    }

    public func prepare() throws {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: path)
        task.arguments = ["--prepare-runtime"]
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try task.run()
        task.waitUntilExit()
        switch task.terminationStatus {
        case 0: return
        case 70: throw Failure(tr("A CLI do app foi alterada. Reinstale o SharingMD.", "The bundled CLI has changed. Reinstall SharingMD."))
        case 73: throw Failure(tr("Não foi possível baixar o Node.js de nodejs.org. Confira a conexão e tente novamente em Agentes.", "Couldn’t download Node.js from nodejs.org. Check your connection and retry under Agents."))
        case 74: throw Failure(tr("O Node.js não corresponde à versão verificada pelo app. A instalação foi interrompida.", "Node.js doesn’t match the verified version. Installation stopped."))
        default: throw Failure(tr("Não foi possível instalar o Node.js do SharingMD. Confira o espaço e as permissões em Application Support.", "Couldn’t install SharingMD’s Node.js runtime. Check free space and permissions in Application Support."))
        }
    }
}
