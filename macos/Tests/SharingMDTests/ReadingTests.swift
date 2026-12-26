import XCTest
import SwiftUI
import ScreenCaptureKit
import SharingCore
@testable import SharingMD

final class ReadingTests: XCTestCase {
    @MainActor
    func testProviderResources() async {
        let all = Set(Provider.allCases.map(\.rawValue))
        let path = Provider.directory.appendingPathComponent("registry.json")
        let registered = try? JSONSerialization.jsonObject(with: Data(contentsOf: path)) as? [String: Any]
        XCTAssertEqual(all, Set(registered?["names"] as? [String] ?? []))
        for brand in Provider.allCases { XCTAssertNotNil(Provider.image(brand), brand.rawValue) }
        XCTAssertTrue((Listing.skills + Listing.servers).allSatisfy { $0.brand != nil })
        XCTAssertEqual(Provider.skill("vercel-react-best-practices"), .react)
        XCTAssertEqual(Provider.skill("figma-design-to-code"), .figma)
        XCTAssertEqual(Provider.localServer("npx -y @playwright/mcp@latest"), .playwright)
        XCTAssertNil(Provider.localServer("npx -y @playwright/mcp-fork"))
        XCTAssertNil(Provider.localServer("npx --registry=other @playwright/mcp"))
        XCTAssertNil(Provider.server("https://mcp.figma.com@another.example"))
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

    func testReadingLinksUseKnownTitlesAndLeaveCodeAlone() {
        let source = #"See [[guide]], `[[guide]]`, \[[guide]] or [[missing]]."#
        let formatted = linkedMarkdown(source, titles: ["guide": "Café [v2] & **test**"])
        let links = MarkdownReader.parse(formatted).flatMap { $0.text.runs.compactMap(\.link) }
        XCTAssertEqual(links.map(\.absoluteString), ["sharingmd://memory/guide"])
        XCTAssertEqual(MarkdownReader.parse(formatted).first.map { String($0.text.characters) },
                       "See Café [v2] & **test**, [[guide]], [[guide]] or [[missing]].")
    }

    private func graphFixture(_ library: Library) throws -> [Item] {
        let notes: [(String, String, String)] = [
            ("onboarding", "Onboarding da equipe", "Comece pelo [[guia-de-estilo]] e pelo [[plano-do-projeto]]. Configure o [[ambiente-local]], leia [[seguranca-de-dados]] e o processo de [[deploy]]. Depois veja [[rituais-da-equipe]], [[revisao-de-codigo]], [[glossario]], [[contatos]], [[ferramentas-internas]], [[politica-de-ferias]] e [[mentoria]]."),
            ("guia-de-estilo", "Guia de estilo", "Tom direto e frases curtas. Exemplos em [[glossario]]. Revisões seguem [[revisao-de-codigo]]."),
            ("plano-do-projeto", "Plano do projeto", "Marcos do trimestre: [[roadmap-2027]], [[migracao-de-banco]] e [[servico-de-pagamentos]]."),
            ("ambiente-local", "Ambiente local", "Use [[ferramentas-internas]] e as variáveis descritas em [[seguranca-de-dados]]."),
            ("seguranca-de-dados", "Segurança de dados", "Chaves ficam no cofre. Incidentes seguem [[resposta-a-incidentes]]."),
            ("deploy", "Deploy", "Pipeline em [[ci-cd]]. Antes de publicar, confira [[checklist-de-release]] e [[observabilidade]]."),
            ("rituais-da-equipe", "Rituais da equipe", "Daily às 10h, [[retrospectiva]] quinzenal e [[planejamento]] mensal."),
            ("revisao-de-codigo", "Revisão de código", "Dois aprovadores. Veja [[guia-de-estilo]] e [[testes]]."),
            ("glossario", "Glossário", "Termos do domínio e siglas usadas no [[plano-do-projeto]]."),
            ("contatos", "Contatos importantes", "Plantão em [[resposta-a-incidentes]]."),
            ("ferramentas-internas", "Ferramentas internas", "CLI, painel e [[observabilidade]]."),
            ("politica-de-ferias", "Política de férias", "Avise com 30 dias. Combine cobertura no [[planejamento]]."),
            ("mentoria", "Mentoria", "Pares por trimestre. Material em [[onboarding]]."),
            ("roadmap-2027", "Roadmap 2027", "Prioridades de produto e [[api-legada]]."),
            ("migracao-de-banco", "Migração de banco", "Plano em fases com [[testes]] e [[observabilidade]]."),
            ("resposta-a-incidentes", "Resposta a incidentes", "Severidades, comunicação e [[retrospectiva]] sem culpados."),
            ("ci-cd", "CI/CD", "Builds paralelos e [[testes]] obrigatórios."),
            ("checklist-de-release", "Checklist de release", "Notas, versão e [[deploy]] gradual."),
            ("observabilidade", "Observabilidade", "Métricas, logs e alertas."),
            ("retrospectiva", "Retrospectiva", "Formato e modelos."),
            ("planejamento", "Planejamento", "Capacidade e prioridades do [[roadmap-2027]]."),
            ("testes", "Testes", "Pirâmide de testes e cobertura mínima."),
            ("orcamento", "Orçamento 2027", "Previsão de custos de infraestrutura."),
            ("ideias", "Ideias soltas", "Anotações para explorar depois."),
            ("leituras", "Leituras recomendadas", "Livros e artigos da equipe."),
        ]
        return try notes.map { try library.save(.memories, name: $0.0, title: $0.1, body: $0.2) }
    }

    @MainActor
    func testScreenshots() async throws {
        guard let output = ProcessInfo.processInfo.environment["SHARINGMD_SCREENSHOTS"] else {
            throw XCTSkip("Set SHARINGMD_SCREENSHOTS to export previews")
        }
        let settings = UserDefaults.standard
        let keys = [AppLanguage.key, "automaticSync", "sidebarVisible", "browserWidth"]
        let original = keys.map { ($0, settings.object(forKey: $0)) }
        defer { for (key, value) in original { settings.set(value, forKey: key) } }
        settings.set(false, forKey: "automaticSync")
        settings.set(true, forKey: "sidebarVisible")
        settings.set(324.0, forKey: "browserWidth")
        if let language = ProcessInfo.processInfo.environment["SHARINGMD_TEST_LANGUAGE"] {
            UserDefaults.standard.set(language, forKey: AppLanguage.key)
        }
        let app = NSApplication.shared
        let assets = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../assets").standardizedFileURL
        app.applicationIconImage = try XCTUnwrap(NSImage(contentsOf: assets.appendingPathComponent("sharingmd-avatar.png")))
        defer { app.applicationIconImage = nil }
        let home = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: home) }
        let library = Library(home: home, user: home)
        try writeUsageFixture(home)
        // A view bitmap omits composited layers such as the sidebar and glass buttons.
        // Restrict the capture to this test process and the exact fixture window.
        var useCompositor = ProcessInfo.processInfo.environment["SHARINGMD_BITMAP_ONLY"] != "1"
        func snapshot(_ window: NSWindow, host: NSView) async throws -> NSBitmapImageRep {
            if #available(macOS 14.4, *), useCompositor,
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
            // Stick with AppKit when the capture service is unavailable. Sheets have their own windows.
            useCompositor = false
            let visible = window.attachedSheet?.contentView ?? host
            let image = try XCTUnwrap(visible.bitmapImageRepForCachingDisplay(in: visible.bounds))
            visible.cacheDisplay(in: visible.bounds, to: image)
            return image
        }

        @MainActor func click(_ window: NSWindow, x: CGFloat, top: CGFloat) async throws {
            let point = NSPoint(x: x, y: window.contentLayoutRect.maxY - top)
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
            try await Task.sleep(for: .milliseconds(250))
        }

        @MainActor func press(_ window: NSWindow, _ characters: String, code: UInt16, modifiers: NSEvent.ModifierFlags = []) throws {
            for type: NSEvent.EventType in [.keyDown, .keyUp] {
                let event = try XCTUnwrap(NSEvent.keyEvent(with: type, location: .zero, modifierFlags: modifiers,
                     timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
                     characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: code))
                window.sendEvent(event)
            }
        }

        let windowStyle: NSWindow.StyleMask = [.titled, .closable, .miniaturizable, .resizable]
        @discardableResult
        func capture<V: View>(_ view: V, _ name: String, _ width: CGFloat, _ height: CGFloat,
                              dark: Bool = false, titled: Bool = false, sheet: Bool = false,
                              prepare: (@MainActor (NSWindow) async throws -> Void)? = nil) async throws -> NSBitmapImageRep? {
            if let selection = ProcessInfo.processInfo.environment["SHARINGMD_CAPTURE_ONLY"],
               !selection.split(separator: ",").contains(Substring(name)) {
                return nil
            }
            let frame = CGRect(x: 0, y: 0, width: width, height: height)
            let style: NSWindow.StyleMask = titled ? windowStyle : [.borderless]
            let window = NSWindow(contentRect: frame, styleMask: style, backing: .buffered, defer: false)
            window.isReleasedWhenClosed = false
            defer { window.orderOut(nil) }
            if titled {
                let icon = assets.appendingPathComponent(dark ? "sharingmd-dark.png" : "sharingmd-avatar.png")
                app.applicationIconImage = try XCTUnwrap(NSImage(contentsOf: icon))
            }
            let host = NSHostingView(rootView: view.frame(width: width, height: height, alignment: .topLeading)
                .background(Color.paper).tint(Color.actionInk).environment(\.locale, Locale(identifier: AppLanguage.preferred.rawValue)))
            window.contentView = host
            window.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            window.center()
            window.makeKeyAndOrderFront(nil)
            try await Task.sleep(for: .seconds(1))
            try await prepare?(window)
            guard window.isVisible else { return nil }
            host.layoutSubtreeIfNeeded()
            let image = try await snapshot(window, host: host)
            let data = try XCTUnwrap(image.representation(using: .png, properties: [:]))
            try data.write(to: URL(fileURLWithPath: output).appendingPathComponent(name + ".png"))
            if sheet {
                let modal = try XCTUnwrap(window.attachedSheet, "Missing confirmation for " + name)
                try press(modal, "\u{1B}", code: 53)
                try await Task.sleep(for: .milliseconds(400))
                XCTAssertNil(window.attachedSheet, "Escape should dismiss " + name)
            }
            return image
        }
        try await capture(Marketplace(library: library, kind: .skills, installed: ["figma"], added: { _, _ in }), "skills", 780, 558)
        try await capture(Marketplace(library: library, kind: .skills, installed: [], added: { _, _ in }),
                          "skills-selecao", 780, 558, dark: true) { window in
            try await click(window, x: 474, top: 189)
            try await click(window, x: 125, top: 293)
        }
        try await capture(Marketplace(library: library, kind: .mcps, installed: [], added: { _, _ in }), "mcps", 780, 558)
        try await capture(Marketplace(library: library, kind: .mcps, installed: [], added: { _, _ in },
                                tab: .command, command: "npx -y @playwright/mcp@latest"), "comando", 780, 558)
        if ProcessInfo.processInfo.environment["SHARINGMD_LIVE"] == "1" {
            let source = try GitHubSource("anthropics/skills")
            let repo = try await RepositoryImport(source, kind: .skills)
            try await capture(Marketplace(library: library, kind: .skills, installed: [], added: { _, _ in },
                                    tab: .github, input: source.repository, result: repo, selected: [0, 1]), "github", 780, 558)
            let folder = home.appendingPathComponent("imports")
            let sandbox = Library(home: folder, user: folder)
            let marketing = try await RepositoryImport(GitHubSource("coreyhaines31/marketingskills"), kind: .skills)
            let choices = marketing.choices
            let available = Set(choices.map(\.name))
            XCTAssertGreaterThan(available.count, 2)
            var added: String?
            let market = Marketplace(library: sandbox, kind: .skills, installed: [], added: { id, _ in added = id },
                                     tab: .github, input: "https://github.com/coreyhaines31/marketingskills", result: marketing)
            try await capture(market, "github-previa", 780, 558, sheet: true) { window in
                try await click(window, x: 367, top: 238)
            }
            XCTAssertNil(added)
            XCTAssertTrue(try sandbox.items().isEmpty)
            try await capture(market, "github-todas", 780, 558) { window in
                try await click(window, x: 708, top: 152)
            }
            try await capture(market, "github-selecao", 780, 558, dark: true) { window in
                try await click(window, x: 708, top: 152)
                try await click(window, x: 708, top: 152)
                try await click(window, x: 46, top: 238)
                try await click(window, x: 715, top: 524)
                for _ in 0..<60 where added == nil { try await Task.sleep(for: .milliseconds(100)) }
                XCTAssertEqual(added, choices.first?.id)
                XCTAssertEqual(try sandbox.items().map(\.id), choices.prefix(1).map(\.id))
            }
            try await capture(Marketplace(library: sandbox, kind: .skills, installed: [choices[0].name], added: { id, _ in added = id },
                                          tab: .github, input: marketing.source.repository, result: marketing),
                              "github-lote", 780, 558) { window in
                added = nil
                let started = ContinuousClock.now
                try await click(window, x: 708, top: 152)
                try await click(window, x: 708, top: 524)
                for _ in 0..<140 where added == nil { try await Task.sleep(for: .milliseconds(100)) }
                XCTAssertNotNil(added)
                let imported = try sandbox.items()
                XCTAssertEqual(Set(imported.map(\.name)), available)
                print("GitHub bulk import: \(imported.count) total in \(started.duration(to: .now)) including UI waits")
            }
            try await capture(Marketplace(library: sandbox, kind: .skills, installed: available, added: { _, _ in },
                                          tab: .github, input: marketing.source.repository, result: marketing),
                              "github-existentes", 780, 558)
        }
        // Isolated agent CLIs and configurations, including one disabled direct MCP.
        let direct = """
        {"mcpServers":{"figma":{"type":"http","url":"https://mcp.figma.com/mcp"},"playwright-dev":{"command":"npx","args":["-y","@playwright/mcp@latest"]}}}
        """
        try FileManager.default.createDirectory(at: home, withIntermediateDirectories: true)
        try Data(direct.utf8).write(to: home.appendingPathComponent(".claude.json"))
        let native = """
        [mcp_servers.linear]
        url = "https://mcp.linear.app/mcp"
        [mcp_servers.stripe]
        enabled = false
        url = "https://mcp.stripe.com"
        """
        try FileManager.default.createDirectory(at: home.appendingPathComponent(".codex"), withIntermediateDirectories: true)
        try Data(native.utf8).write(to: home.appendingPathComponent(".codex/config.toml"))
        let endpoints = [
            ("cloudflare", "https://mcp.cloudflare.com/mcp"),
            ("wispr-flow", "https://api.wisprflow.ai/connect/mcp"),
            ("vercel", "https://mcp.vercel.com")
        ]
        let servers = try endpoints.map { name, url in
            try library.save(.mcps, name: name, body: ServerDefinition(input: url).json)
        }
        let local = try library.save(.mcps, name: "playwright",
                                     body: ServerDefinition(input: "npx -y @playwright/mcp@latest").json)
        let bin = home.appendingPathComponent(".local/bin")
        try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
        let agentStub = #"""
        #!/bin/sh
        case "$*" in
          "mcp get figma") echo 'Status: ✓ Connected' ;;
          "mcp list --json") echo '[{"name":"linear","auth_status":"o_auth"}]' ;;
          *) exit 2 ;;
        esac
        """#
        for agent in Agent.allCases {
            let path = bin.appendingPathComponent(agent.id)
            try Data(agentStub.utf8).write(to: path)
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: path.path)
        }
        let fixture = #"""
        #!/bin/sh
        if test "$1" = probe; then
          echo '{"id":"playwright","status":"verified","tools":"6"}'
          exit
        fi
        status=disconnected
        if test "$3" = cloudflare; then status=connected; fi
        case "$2" in
          status) ;;
          verify) if test "$3" = cloudflare; then echo '{"id":"cloudflare","status":"verified","saved":"connected","tools":"12","claude":"10","codex":"12"}'; exit; fi ;;
          *) exit 1 ;;
        esac
        printf '{"id":"%s","status":"%s"}' "$3" "$status"
        """#
        let cli = bin.appendingPathComponent("sharingmd")
        try Data(fixture.utf8).write(to: cli)
        try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: cli.path)
        let defaults = UserDefaults.standard
        let savedPaths = Agent.allCases.map { "gatewayCLI." + $0.id }.map { ($0, defaults.object(forKey: $0)) }
        defer { for (key, old) in savedPaths { defaults.set(old, forKey: key) } }
        for agent in Agent.allCases {
            defaults.set(cli.path, forKey: "gatewayCLI." + agent.id)
            var draft = try library.access(agent)
            draft.settings.gateway = true
            if agent == .claude {
                draft.settings.disabledServers = ["vercel"]
                draft.settings.denied["cloudflare"] = ["delete_zone", "delete_worker"]
            }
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
        try await capture(AgentView(library: library, catalog: Dictionary(grouping: servers + [local], by: \.kind), busy: .constant(false), hasChanges: .constant(false),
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
        try await capture(DocumentView(item: local, items: [local], navigate: { _ in }, edit: {}, reveal: {}, delete: {}),
                          "servidor-local", 520, 555)
        try await capture(DocumentView(item: local, items: servers + [local], navigate: { _ in }, edit: {},
                                       reveal: {}, delete: {}, library: library), "servidor-teste", 540, 610)
        let updates = AppUpdates()
        let device = library.root.appendingPathComponent("devices/" + String(repeating: "b", count: 32))
        try FileManager.default.createDirectory(at: device, withIntermediateDirectories: true)
        let inventory = """
        {"version":1,"name":"Studio Linux","updated":"2026-12-23T17:18:21Z","servers":[
          {"name":"github","agent":"codex","remote":true,"summary":"https://api.githubcopilot.com/mcp","fingerprint":"\(String(repeating: "a", count: 64))"}
        ]}
        """
        try Data(inventory.utf8).write(to: device.appendingPathComponent("inventory.json"))
        let remote = home.appendingPathComponent("fixtures.git")
        let git = Process()
        git.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        git.arguments = ["init", "-q", "--bare", "-b", "main", remote.path]
        try git.run()
        git.waitUntilExit()
        XCTAssertEqual(git.terminationStatus, 0)
        let sync = ["remote": remote.path, "revision": "", "lastSync": "2026-12-25T19:55:00Z"]
        try JSONEncoder().encode(sync).write(to: library.home.appendingPathComponent("sync.json"))
        let calls = home.appendingPathComponent("activity")
        try FileManager.default.createDirectory(at: calls, withIntermediateDirectories: true)
        let now = Date()
        let day = String(ISO8601DateFormatter().string(from: now).prefix(10))
        let log = (1...8).reversed().map { index in
            let call = [("cloudflare", "list_workers"), ("sharingmd", "search_memories"), ("vercel", "list_projects")][index % 3]
            return """
            {"at":\(Int(now.timeIntervalSince1970 * 1000) - 1000 * index),"agent":"codex","server":"\(call.0)","tool":"\(call.1)","durationMs":\(index * 32),"ok":\(index != 2),"cached":\(index == 4)}
            """
        }.joined(separator: "\n")
        try Data(log.utf8).write(to: calls.appendingPathComponent(day + ".jsonl"))
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialPage: .sync)
            .environmentObject(updates), "sync-teste", 1020, 650, titled: true) { window in
            try await click(window, x: 932, top: 147)
        }
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialPage: .sync)
            .environmentObject(updates), "confirmar-sync", 1020, 650, titled: true, sheet: true) { window in
            try await click(window, x: 943, top: 45)
        }
        let access = AccessTarget(agent: .claude, item: item)
        try await capture(AgentView(library: library, busy: .constant(false), hasChanges: .constant(false),
                            requestedAgent: .constant(access)).padding(24), "revisar-agente", 820, 670) { window in
            try await click(window, x: 729, top: 42)
            try await Task.sleep(for: .milliseconds(330))
        }
        XCTAssertEqual(try library.agentRecords().first { $0.agent == .claude }?.skills.count, 0)
        for (section, name) in [(AccessSection.connection, "acesso"), (.mcps, "acesso-mcps"),
                                (.skills, "acesso-skills"), (.activity, "atividade")] {
            let draft = try library.access(.codex)
            let resources = try library.items([.mcps, .skills])
            try await capture(VStack(alignment: .leading, spacing: 18) {
                AgentSettings(library: library, items: resources,
                              draft: .constant(draft), gatewayCLI: .constant("/opt/homebrew/bin/sharingmd"),
                              section: .constant(section), filter: .constant(""))
            }.padding(24), name, 740, 510, dark: section == .mcps)
        }
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialPage: .status)
            .environmentObject(updates), "conexoes", 1180, 830, titled: true) { window in
            try await click(window, x: 1080, top: 48)
            try await Task.sleep(for: .milliseconds(750))
        }
        try await capture(LibraryView(appearance: .constant(.dark), library: library, initialPage: .installed)
            .environmentObject(updates), "instalados", 1080, 760, dark: true, titled: true)
        let claudeBefore = try Data(contentsOf: home.appendingPathComponent(".claude.json"))
        try await capture(LibraryView(appearance: .constant(.dark), library: library, initialPage: .installed)
            .environmentObject(updates), "confirmar-remocao", 1080, 760, dark: true, titled: true, sheet: true) { window in
            try await click(window, x: 1001, top: 268)
        }
        XCTAssertEqual(try Data(contentsOf: home.appendingPathComponent(".claude.json")), claudeBefore)
        try await capture(InstalledView(library: library, working: .constant(false), checks: ConnectionChecks(),
                                        selected: .constant(String(repeating: "b", count: 32)), configure: { _ in }).padding(24),
                          "instalados-remoto", 800, 540)
        for (dark, name) in [(true, "uso-escuro"), (false, "uso-claro")] {
            try await capture(LibraryView(appearance: .constant(dark ? .dark : .light), library: library)
                .environmentObject(updates), name, 1180, 780, dark: dark, titled: true)
        }
        for (name, x, y) in [("uso-dia", 709, 233), ("uso-calls", 575, 125),
                             ("uso-30", 363, 42), ("uso-erros", 1026, 123)] {
            try await capture(LibraryView(appearance: .constant(.light), library: library)
                .environmentObject(updates), name, 1180, 790, titled: true) { window in
                try await click(window, x: CGFloat(x), top: CGFloat(y))
                try await Task.sleep(for: .milliseconds(250))
            }
        }
        try await capture(LibraryView(appearance: .constant(.dark), library: library)
            .environmentObject(updates), "uso-compacto", 960, 555, dark: true, titled: true) { window in
            try await click(window, x: 519, top: 226)
            try press(window, "\u{F703}", code: 124, modifiers: .function)
            try await Task.sleep(for: .milliseconds(200))
        }
        try await capture(UsagePlaceholder().padding(24), "uso-loading", 780, 515)
        let malformed = home.appendingPathComponent(".codex/sessions/bad.jsonl")
        try Data("{\"type\":\"token_count\"".utf8).write(to: malformed)
        try await capture(UsageView(library: library, items: servers).padding(22), "uso-parcial", 725, 535)
        try FileManager.default.removeItem(at: malformed)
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
        for (page, name) in [(tr("Uso", "Usage"), "uso-janela"), (tr("Agentes", "Agents"), "agentes-janela")] {
            let image = try await capture(LibraryView(appearance: .constant(.light), library: library)
                .environmentObject(updates), name, content.width, content.height, titled: true) { window in
                // The hosted SwiftUI sidebar is absent from the runner's accessibility tree.
                // Send clicks only to this fixture, measured from the top of its content.
                @MainActor func press(_ title: String, top: CGFloat) async throws {
                    // Click the empty part of the row so the highlight is visible at the click.
                    let point = NSPoint(x: 174, y: window.contentLayoutRect.maxY - top)
                    try await click(window, x: point.x, top: top)
                    XCTAssertEqual(window.title, title)
                    // The title alone can pass when the sidebar draws a toolbar-height
                    // below its hit targets. Check the composited window at the same point.
                    let host = try XCTUnwrap(window.contentView)
                    let rendered = try await snapshot(window, host: host)
                    if rendered.pixelsHigh == Int(window.frame.height) {
                        // The current page has a thin orange marker on the leading edge.
                        let pixel = try XCTUnwrap(rendered.colorAt(x: 12,
                            y: Int(window.frame.height - point.y))?.usingColorSpace(.sRGB))
                        XCTAssertGreaterThan(pixel.redComponent - pixel.greenComponent, 0.04,
                                             "No selection visible at the click on \(title)")
                    }
                }
                try await press(tr("Grafo de memórias", "Memory graph"), top: 262)
                try await press("Skills", top: 299)
                try await press(tr("Servidores MCP", "MCP servers"), top: 336)
                try await press(tr("Uso", "Usage"), top: 116)
                if page == tr("Agentes", "Agents") {
                    try await press(tr("Memórias", "Memories"), top: 225)
                    try await press(tr("MCPs instalados", "Installed MCPs"), top: 408)
                    try await press(tr("Agentes", "Agents"), top: 445)
                }
            }
            guard let image else { continue }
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
        // A synthetic team library: one hub with more than a page of links,
        // isolated notes and links to memories that do not exist yet.
        let notes = try graphFixture(library)
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialKind: .memories,
                                      initialSelection: notes[0].id).environmentObject(updates), "memorias", 1180, 750, titled: true)
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialKind: .memories)
            .environmentObject(updates), "selecao", 960, 555, titled: true) { window in
            try await click(window, x: 453, top: 31)
            try await click(window, x: 246, top: 130)
        }
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialKind: .memories)
            .environmentObject(updates), "confirmar-exclusao", 960, 555, titled: true, sheet: true) { window in
            try await click(window, x: 453, top: 31)
            try await click(window, x: 246, top: 130)
            try await click(window, x: 470, top: 525)
        }
        XCTAssertEqual(try library.items([.memories]).count, notes.count)
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialKind: .mcps, initialSelection: local.id)
            .environmentObject(updates), "confirmar-teste", 960, 555, titled: true, sheet: true) { window in
            try await click(window, x: 642, top: 272)
        }
        try await capture(LibraryView(appearance: .constant(.light), library: library, initialKind: .memories)
            .environmentObject(updates), "busca-lista", 1180, 740, titled: true) { window in
            try await click(window, x: 306, top: 83)
            let input = try XCTUnwrap(window.firstResponder as? NSTextView)
            input.insertText("equipe", replacementRange: input.selectedRange())
            try await Task.sleep(for: .milliseconds(300))
        }
        let empty = home.appendingPathComponent("other")
        try await capture(LibraryView(appearance: .constant(.light), library: Library(home: empty, user: empty), initialKind: .skills)
            .environmentObject(updates), "biblioteca-vazia", 960, 555, titled: true)
        let blocked = Library(home: home.appendingPathComponent("locked"), user: home)
        _ = try blocked.items()
        let lock = blocked.home.appendingPathComponent(".lock")
        try Data("test".utf8).write(to: lock)
        try await capture(LibraryView(appearance: .constant(.dark), library: blocked, initialKind: .skills)
            .environmentObject(updates), "biblioteca-ocupada", 960, 555, dark: true, titled: true) { _ in
            try await Task.sleep(for: .milliseconds(2650))
            XCTAssertEqual(try Data(contentsOf: lock), Data("test".utf8))
        }
        try await capture(MemoryImportView(library: library, imported: { _ in }), "importar-memorias", 740, 560)
        try await capture(Editor(library: library, draft: Draft(notes[0]), didSave: { _ in }), "editar", 680, 570)
        try await capture(Editor(library: library, draft: Draft(.skills), didSave: { _ in }), "editar-erro", 600, 516, dark: true) { window in
            try await click(window, x: 547, top: 478)
        }
        try await capture(Editor(library: library, draft: Draft(.mcps, fileName: "demo", source: "{\"type\": \"http\","),
                                 didSave: { _ in XCTFail("Invalid JSON should not be saved") }),
                          "editar-json", 600, 516, titled: true) { window in
            try await click(window, x: 547, top: 478)
        }
        let search = LibrarySearch(try library.items())
        var opened: String?
        try await capture(QuickSearch(index: search) { opened = $0.id }, "busca", 596, 430, titled: true) { window in
            try await click(window, x: 92, top: 25)
            let input = try XCTUnwrap(window.firstResponder as? NSTextView)
            input.insertText("equipe", replacementRange: input.selectedRange())
            try await Task.sleep(for: .milliseconds(300))
            try press(window, "\u{f701}", code: 125, modifiers: [.function, .numericPad])
            try await Task.sleep(for: .milliseconds(200))
        }
        try await capture(QuickSearch(index: search) { opened = $0.id }, "busca-abrir", 596, 430, titled: true) { window in
            try await click(window, x: 92, top: 25)
            let input = try XCTUnwrap(window.firstResponder as? NSTextView)
            input.insertText("equipe", replacementRange: input.selectedRange())
            try await Task.sleep(for: .milliseconds(200))
            try press(window, "\u{f701}", code: 125, modifiers: [.function, .numericPad])
            try await Task.sleep(for: .milliseconds(100))
            try press(window, "\r", code: 36)
            try await Task.sleep(for: .milliseconds(100))
            XCTAssertEqual(opened, search.results("equipe")[1].id)
        }
        for (dark, name) in [(true, "grafo-escuro"), (false, "grafo-claro")] {
            try await capture(LibraryView(appearance: .constant(dark ? .dark : .light), library: library)
                .environmentObject(updates), name, 1180, 750, dark: dark, titled: true) { window in
                try await click(window, x: 174, top: 262)
                try await Task.sleep(for: .milliseconds(300))
                XCTAssertEqual(window.title, tr("Grafo de memórias", "Memory graph"))
            }
        }
        try await capture(MemoryGraphView(items: notes, loading: false, open: { _ in }, create: {}, refresh: {},
                                          focus: "onboarding"), "grafo-conexoes", 1000, 640, dark: true)
        try await capture(MemoryGraphView(items: notes, loading: false, open: { _ in }, create: {}, refresh: {},
                                          focus: "onboarding"), "grafo-lista", 1000, 640) { window in
            try await click(window, x: 770, top: 31)
        }
        try await capture(DocumentView(item: item, items: [item], navigate: { _ in }, edit: {}, reveal: {}, delete: {}), "leitura", 680, 720)
        try await capture(DocumentView(item: item, items: [item], navigate: { _ in }, edit: {}, reveal: {}, delete: {}),
                          "leitura-compacta", 390, 555, dark: true)
    }
}
