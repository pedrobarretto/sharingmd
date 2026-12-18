import XCTest
import SwiftUI
import ScreenCaptureKit
import SharingCore
@testable import SharingMD

final class ReadingTests: XCTestCase {
    @MainActor
    func testProviderResources() async {
        XCTAssertEqual(Set(Provider.images.keys), Set(Provider.allCases))
        XCTAssertEqual(Provider.server("https://mcp.cloudflare.com/mcp"), .cloudflare)
        XCTAssertEqual(Provider.server("https://api.wisprflow.ai/connect/mcp"), .wisprflow)
        XCTAssertEqual(Provider.server("https://MCP.VERCEL.COM"), .vercel)
        XCTAssertNil(Provider.server("https://mcp.cloudflare.com.example.com/mcp"))
        XCTAssertNil(Provider.server("https://unknown.example/mcp"))
        XCTAssertNil(Provider.server("http://mcp.vercel.com"))
        XCTAssertNil(Provider.server("npx"))
    }

    @MainActor
    func testSystemAppearanceRemovesOverride() async {
        XCTAssertEqual(Appearance.light.appAppearance?.name, .aqua)
        XCTAssertEqual(Appearance.dark.appAppearance?.name, .darkAqua)
        XCTAssertNil(Appearance.system.appAppearance)
    }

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
        let app = NSApplication.shared
        let assets = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../assets").standardizedFileURL
        app.applicationIconImage = try XCTUnwrap(NSImage(contentsOf: assets.appendingPathComponent("sharingmd-avatar.png")))
        defer { app.applicationIconImage = nil }
        let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: home) }
        let library = Library(home: home, user: home)
        // A view bitmap omits composited layers such as the sidebar and glass buttons.
        // Restrict the capture to this test process and the exact fixture window.
        func snapshot(_ window: NSWindow, host: NSView) async throws -> NSBitmapImageRep {
            if #available(macOS 14.4, *),
               let content = try? await SCShareableContent.currentProcess,
               let target = content.windows.first(where: { Int($0.windowID) == window.windowNumber }) {
                let config = SCStreamConfiguration()
                config.width = Int(target.frame.width)
                config.height = Int(target.frame.height)
                config.showsCursor = false
                config.ignoreShadowsSingleWindow = true
                let filter = SCContentFilter(desktopIndependentWindow: target)
                if let image = try? await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config) {
                    return NSBitmapImageRep(cgImage: image)
                }
            }
            print("Composited window unavailable. Exporting a view bitmap for this preview.")
            let image = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: image)
            return image
        }

        let windowStyle: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable]
        @discardableResult
        func capture<V: View>(_ view: V, _ name: String, _ width: CGFloat, _ height: CGFloat,
                              dark: Bool = false, titled: Bool = false,
                              prepare: (@MainActor (NSWindow) async throws -> Void)? = nil) async throws -> NSBitmapImageRep {
            let frame = CGRect(x: 0, y: 0, width: width, height: height)
            let style: NSWindow.StyleMask = titled ? windowStyle : [.borderless]
            let window = NSWindow(contentRect: frame, styleMask: style, backing: .buffered, defer: false)
            defer { window.orderOut(nil) }
            if titled {
                let icon = assets.appendingPathComponent(dark ? "sharingmd-dark.png" : "sharingmd-avatar.png")
                app.applicationIconImage = try XCTUnwrap(NSImage(contentsOf: icon))
            }
            let host = NSHostingView(rootView: view.frame(width: width, height: height, alignment: .topLeading)
                .background(Color.paper).tint(Color.actionInk).environment(\.locale, Locale(identifier: "pt_BR")))
            window.contentView = host
            window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            window.center()
            app.activate()
            window.makeKeyAndOrderFront(nil)
            try await Task.sleep(for: .seconds(1))
            try await prepare?(window)
            host.layoutSubtreeIfNeeded()
            let image = try await snapshot(window, host: host)
            let data = try XCTUnwrap(image.representation(using: .png, properties: [:]))
            try data.write(to: URL(fileURLWithPath: output).appendingPathComponent(name + ".png"))
            return image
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
        let endpoints = [
            ("cloudflare", "https://mcp.cloudflare.com/mcp"),
            ("wispr-flow", "https://api.wisprflow.ai/connect/mcp"),
            ("vercel", "https://mcp.vercel.com")
        ]
        let servers = try endpoints.map { name, url in
            try library.save(.mcps, name: name, body: ServerDefinition(input: url).json)
        }
        let bin = home.appendingPathComponent(".local/bin")
        try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
        let fixture = #"""
        #!/bin/sh
        status=disconnected
        if test "$3" = cloudflare; then status=connected; fi
        case "$2" in
          status) ;;
          verify) if test "$3" = cloudflare; then status=verified; fi ;;
          *) exit 1 ;;
        esac
        printf '{"id":"%s","status":"%s"}' "$3" "$status"
        """#
        let cli = bin.appendingPathComponent("sharingmd")
        try Data(fixture.utf8).write(to: cli)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: cli.path)
        let defaults = UserDefaults.standard
        let previous = defaults.string(forKey: "gatewayCLI.codex")
        defer { defaults.set(previous, forKey: "gatewayCLI.codex") }
        defaults.set(cli.path, forKey: "gatewayCLI.codex")
        for agent in Agent.allCases {
            var draft = try library.access(agent)
            draft.settings.gateway = true
            if agent == .claude { draft.settings.disabledServers = ["vercel"] }
            let plan = try library.plan(agent, helper: cli, draft: draft, gatewayCLI: cli.path)
            guard plan.paths.allSatisfy({ $0.hasPrefix(home.path + "/") }) else {
                throw XCTSkip("Use isolated agent directories for screenshot fixtures")
            }
            try library.apply(plan)
        }
        // The saved login is verified as soon as the server opens, without a button.
        let routes = try library.loginRoutes(servers, paths: [.codex: cli.path])
        XCTAssertEqual(try routes.clients["cloudflare"]?.verify(servers[0]), .verified)
        try await capture(DocumentView(item: servers[0], items: servers, navigate: { _ in }, edit: {},
                                       reveal: {}, delete: {}, library: library), "servidor-login", 680, 560)
        try await capture(DocumentView(item: servers[1], items: servers, navigate: { _ in }, edit: {},
                                       reveal: {}, delete: {}, library: library), "servidor-entrar", 680, 560, dark: true)
        try await capture(AgentView(library: library, busy: .constant(false), hasChanges: .constant(false),
                                    requestedAgent: .constant(nil)).padding(24), "agentes", 780, 515, dark: true)
        try await capture(UsageView(library: library, items: servers).padding(24), "uso", 780, 515)
        try await capture(SyncView(library: library, lastChecked: Date(), issue: nil, busy: .constant(false), didSync: {}).padding(24), "sync", 780, 515)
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
        try await capture(DocumentView(item: servers[1], items: servers, navigate: { _ in }, edit: {}, reveal: {}, delete: {}),
                          "servidor-http", 520, 555)
        let local = try library.save(.mcps, name: "playwright",
                                     body: ServerDefinition(input: "npx -y @playwright/mcp@latest").json)
        try await capture(DocumentView(item: local, items: [local], navigate: { _ in }, edit: {}, reveal: {}, delete: {}),
                          "servidor-local", 520, 555)
        let updates = AppUpdates()
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialKind: .skills)
            .environmentObject(updates), "biblioteca", 1180, 750, titled: true)
        try await capture(LibraryView(appearance: .constant(.dark), library: library, initialKind: .mcps)
            .environmentObject(updates), "servidores", 960, 555, dark: true, titled: true)
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialKind: .mcps,
                                      initialSelection: servers[0].id)
            .environmentObject(updates), "servidores-login", 1180, 750, titled: true)
        // Exercise the transition from the split library through the real sidebar.
        let frame = CGRect(x: 0, y: 0, width: 1000, height: 640)
        let content = NSWindow.contentRect(forFrameRect: frame, styleMask: windowStyle)
        for (page, name) in [("Uso", "uso-janela"), ("Agentes", "agentes-janela")] {
            let image = try await capture(LibraryView(appearance: .constant(.light), library: library)
                .environmentObject(updates), name, content.width, content.height, titled: true) { window in
                // The hosted SwiftUI sidebar is absent from the runner's accessibility tree.
                // Send clicks only to this fixture, measured from the top of its content.
                @MainActor func press(_ title: String, top: CGFloat) async throws {
                    // Click the empty part of the row so the highlight is visible at the click.
                    let point = NSPoint(x: 174, y: window.contentLayoutRect.maxY - top)
                    @MainActor func event(_ type: NSEvent.EventType) throws -> NSEvent {
                        try XCTUnwrap(NSEvent.mouseEvent(with: type, location: point, modifierFlags: [],
                            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
                            context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
                    }
                    // AppKit may track the mouse synchronously during mouseDown.
                    let down = try event(.leftMouseDown)
                    let up = try event(.leftMouseUp)
                    window.postEvent(up, atStart: true)
                    window.sendEvent(down)
                    if let pending = window.nextEvent(matching: .leftMouseUp, until: .distantPast,
                                                      inMode: .default, dequeue: true) {
                        window.sendEvent(pending)
                    }
                    try await Task.sleep(for: .milliseconds(500))
                    XCTAssertEqual(window.title, title)
                    // The title alone can pass when the sidebar draws a toolbar-height
                    // below its hit targets. Check the composited window at the same point.
                    let host = try XCTUnwrap(window.contentView)
                    let rendered = try await snapshot(window, host: host)
                    if rendered.pixelsHigh == Int(window.frame.height) {
                        let pixel = try XCTUnwrap(rendered.colorAt(x: Int(point.x),
                            y: Int(window.frame.height - point.y))?.usingColorSpace(.sRGB))
                        XCTAssertGreaterThan(pixel.redComponent - pixel.greenComponent, 0.04,
                                             "No selection visible at the click on \(title)")
                    }
                }
                try await press("Skills", top: 155)
                try await press("Servidores MCP", top: 192)
                try await press("Uso", top: 263)
                if page == "Agentes" {
                    try await press("Memórias", top: 118)
                    try await press("MCPs instalados", top: 300)
                    try await press("Agentes", top: 337)
                }
            }
            // Sample the content area, excluding the toolbar and sidebar.
            var ink = 0
            for y in stride(from: image.pixelsHigh / 6, to: image.pixelsHigh * 5 / 6, by: 4) {
                for x in stride(from: image.pixelsWide / 3, to: image.pixelsWide * 9 / 10, by: 4) {
                    if let color = image.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB),
                       color.alphaComponent > 0.9, color.brightnessComponent < 0.65 { ink += 1 }
                }
            }
            XCTAssertGreaterThan(ink, 30, "The detail pane appears blank in \(name).png")
        }
        try await capture(DocumentView(item: item, items: [item], navigate: { _ in }, edit: {}, reveal: {}, delete: {}), "leitura", 680, 720)
        try await capture(DocumentView(item: item, items: [item], navigate: { _ in }, edit: {}, reveal: {}, delete: {}),
                          "leitura-compacta", 390, 555, dark: true)
    }
}
