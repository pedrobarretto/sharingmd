import XCTest
import SwiftUI
import SharingCore
@testable import SharingMD

final class ReadingTests: XCTestCase {
    func testBlocks() {
        let blocks = MarkdownReader.parse("# Hello\n\n- **One**\n- Two\n\n```swift\nlet a = 1\n```")
        XCTAssertEqual(blocks.first?.heading, 1)
        XCTAssertEqual(blocks.filter { $0.marker == "•" }.count, 2)
        XCTAssertTrue(blocks.last?.code == true)
    }

    @MainActor
    func testScreenshots() async throws {
        guard let output = ProcessInfo.processInfo.environment["SHARINGMD_SCREENSHOTS"] else {
            throw XCTSkip("Set SHARINGMD_SCREENSHOTS to export previews")
        }
        _ = NSApplication.shared
        let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: home) }
        let library = Library(home: home, user: home)
        func capture<V: View>(_ view: V, _ name: String, _ width: CGFloat, _ height: CGFloat) async throws {
            let frame = CGRect(x: 0, y: 0, width: width, height: height)
            let window = NSWindow(contentRect: frame, styleMask: [.borderless], backing: .buffered, defer: false)
            let host = NSHostingView(rootView: view.frame(width: width, height: height)
                .background(Color.paper).tint(Color.actionInk).environment(\.locale, Locale(identifier: "pt_BR")))
            window.contentView = host
            window.appearance = NSAppearance(named: .aqua)
            window.orderFrontRegardless()
            try await Task.sleep(for: .seconds(1))
            host.layoutSubtreeIfNeeded()
            let image = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: image)
            let data = try XCTUnwrap(image.representation(using: .png, properties: [:]))
            try data.write(to: URL(fileURLWithPath: output).appendingPathComponent(name + ".png"))
            window.orderOut(nil)
        }
        try await capture(Marketplace(library: library, kind: .skills, installed: ["figma"], added: { _ in }), "skills", 650, 540)
        try await capture(Marketplace(library: library, kind: .mcps, installed: [], added: { _ in }), "mcps", 650, 540)
        try await capture(Marketplace(library: library, kind: .mcps, installed: [], added: { _ in },
                                tab: .command, command: "npx -y @playwright/mcp@latest"), "comando", 650, 540)
        if ProcessInfo.processInfo.environment["SHARINGMD_LIVE"] == "1" {
            let source = try GitHubSource("anthropics/skills")
            let repo = try await RepositoryImport(source, kind: .skills)
            try await capture(Marketplace(library: library, kind: .skills, installed: [], added: { _ in },
                                    tab: .github, input: source.repository, result: repo, selected: [0, 1]), "github", 650, 540)
        }
        let servers = try ["figma", "linear", "notion"].map { name in
            try library.save(.mcps, name: name, body: ServerDefinition(input: name == "linear" ? "https://mcp.linear.app/mcp" : "https://mcp." + name + ".com/mcp").json)
        }
        let bin = home.appendingPathComponent(".local/bin")
        try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
        let fixture = """
        #!/bin/sh
        echo '[
          {"name":"figma","transport":{"url":"https://mcp.figma.com/mcp"},"auth_status":"oauth"},
          {"name":"linear","transport":{"url":"https://mcp.linear.app/mcp"},"auth_status":"not_logged_in"}
        ]'
        """
        try Data(fixture.utf8).write(to: bin.appendingPathComponent("codex"))
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: bin.appendingPathComponent("codex").path)
        try Data("{}".utf8).write(to: home.appendingPathComponent("codex.json"))
        try await capture(AuthenticationView(library: library, servers: servers), "logins", 615, 515)
        try await capture(SyncView(library: library, lastChecked: Date(), issue: nil, didSync: {}), "sync", 540, 500)
        let item = try library.save(.skills, name: "guia-de-revisao", body: """
        ---
        name: guia-de-revisao
        description: Revise pull requests em Swift antes de publicar uma nova versão.
        ---

        # Revisão de código

        Comece pelo **comportamento esperado**. Confira se a mudança preserva os arquivos locais e as preferências de cada agente.

        ## Antes de aprovar

        - Revise o diff e os testes de regressão.
        - Verifique a aparência nos modos claro e escuro.
        - Teste a navegação pelo teclado.

        ```sh
        cd macos
        swift test
        ```
        """)
        try await capture(DocumentView(item: item, items: [item], navigate: { _ in }, edit: {}, reveal: {}, delete: {}), "leitura", 680, 720)
    }
}
