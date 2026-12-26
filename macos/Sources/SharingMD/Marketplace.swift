import SwiftUI
import SharingCore

private struct Listing: Identifiable {
    let id: String
    let title: String
    let description: String
    let source: String
    let symbol: String
    var tokenEnv: String = ""

    init(_ id: String, _ title: String, _ description: String, _ source: String, _ symbol: String) {
        self.id = id
        self.title = title
        self.description = description
        self.source = source
        self.symbol = symbol
    }

    static var skills: [Listing] { [
        Listing("frontend-design", "Frontend Design", tr("Crie interfaces web com direção visual própria.", "Create web interfaces with a distinctive visual style."), "anthropics/skills", "rectangle.3.group"),
        Listing("figma", "Figma", tr("Leve componentes e estilos do Figma para o código.", "Turn Figma components and styles into code."), "openai/skills", "paintpalette"),
        Listing("vercel-react-best-practices", tr("React e Next.js", "React and Next.js"), tr("Revise a performance de componentes e páginas.", "Review component and page performance."), "vercel-labs/agent-skills", "bolt"),
        Listing("pdf", "PDF", tr("Extraia texto e tabelas, combine arquivos e preencha formulários.", "Extract text and tables, merge files, and fill out forms."), "anthropics/skills", "doc.richtext"),
        Listing("gh-fix-ci", "GitHub Actions", tr("Investigue falhas nos testes de um pull request.", "Investigate failing tests on a pull request."), "openai/skills", "checkmark.circle"),
        Listing("web-design-guidelines", "Web Design Guidelines", tr("Revise a acessibilidade e a usabilidade da interface.", "Review interface accessibility and usability."), "vercel-labs/agent-skills", "accessibility"),
        Listing("docx", "Word", tr("Crie e edite documentos do Word.", "Create and edit Word documents."), "anthropics/skills", "doc.text")
    ] }

    private struct Connector: Decodable {
        let id, title, pt, en, url: String
        let tokenEnv: String?
    }

    private static let connectors: [Connector] = {
        #if SHARINGMD_APP
        guard let file = Bundle.main.resourceURL?.appendingPathComponent("Gateway/official-connectors.json") else { return [] }
        #else
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../../src/official-connectors.json").standardizedFileURL
        #endif
        guard let data = try? Data(contentsOf: file) else { return [] }
        return (try? JSONDecoder().decode([Connector].self, from: data)) ?? []
    }()

    static var servers: [Listing] {
        connectors.map { entry in
            var listing = Listing(entry.id, entry.title, tr(entry.pt, entry.en), entry.url, "powerplug")
            listing.tokenEnv = entry.tokenEnv ?? ""
            return listing
        } + [Listing("playwright", "Playwright", tr("Automatize o navegador com Node.js.", "Automate the browser with Node.js."), "npx -y @playwright/mcp@latest", "globe")]
    }
}

struct Marketplace: View {
    let library: Library
    let kind: Kind
    let installed: Set<String>
    let added: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    enum Tab { case catalog, github, command, url }
    @State var tab: Tab = .catalog
    @State private var filter = ""
    @State var input = ""
    @State var command = ""
    @State private var identifier = ""
    @State private var variables = ""
    @State var result: RepositoryImport? = nil
    @State var selected: Set<Int> = []
    @State private var problem: String?
    @State private var download: Task<Void, Never>?
    @State private var saving = false

    private var skills: Bool { kind == .skills }
    private var entries: [Listing] {
        (skills ? Listing.skills : Listing.servers).filter {
            filter.isEmpty || [$0.title, $0.id, $0.description, $0.source].joined(separator: " ").localizedCaseInsensitiveContains(filter)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            SheetHeading(title: skills ? tr("Adicionar skills", "Add skills") : tr("Adicionar servidor MCP", "Add MCP server"), symbol: kind.symbol)
            Picker(tr("Origem", "Source"), selection: $tab) {
                Text(tr("Catálogo", "Catalog")).tag(Tab.catalog)
                Text("GitHub").tag(Tab.github)
                if skills { Text("URL").tag(Tab.url) }
                if !skills { Text(tr("Comando ou URL", "Command or URL")).tag(Tab.command) }
            }
            .labelsHidden().pickerStyle(.segmented).controlSize(.large).disabled(download != nil)
            .onChange(of: tab) { problem = nil; filter = "" }
            switch tab {
            case .catalog: catalog
            case .github: github
            case .command: serverForm
            case .url: RemoteSkill(library: library, installed: installed, added: added, saving: $saving)
            }
            if let problem { Notice(text: problem).fixedSize(horizontal: false, vertical: true) }
            HStack(spacing: 12) {
                if download != nil || saving {
                    ProgressView().controlSize(.small)
                    Text(saving ? tr("Processando…", "Working…") : tr("Buscando no GitHub…", "Searching GitHub…"))
                } else {
                    Text(skills ? tr("Importe apenas de fontes confiáveis.", "Only import from trusted sources.") : tr("Revise e ative em Agentes após adicionar.", "Review and enable under Agents after adding."))
                        .font(.callout).foregroundStyle(Color.muted)
                }
                Spacer()
                Button(tr("Fechar", "Close")) { dismiss() }.buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                    .disabled(saving)
                if tab == .github, let result {
                    Button(selected.isEmpty ? tr("Adicionar", "Add") : tr("Adicionar (\(selected.count))", "Add (\(selected.count))")) {
                        save(selected.sorted().map { result.choices[$0] })
                    }
                    .buttonStyle(ActionStyle(prominent: true)).disabled(selected.isEmpty)
                } else if tab == .command {
                    Button(tr("Adicionar", "Add")) {
                        do { save([.server(try definition())]) } catch { problem = error.localizedDescription }
                    }
                    .buttonStyle(ActionStyle(prominent: true)).disabled(command.isEmpty)
                }
            }
        }
        .padding(24).frame(width: 650, height: 540)
        .background(Color.paper).foregroundStyle(Color.ink)
        .disabled(saving).interactiveDismissDisabled(saving)
        .onDisappear { download?.cancel() }
    }

    private var search: some View {
        HStack {
            Image(systemName: "magnifyingglass").foregroundStyle(Color.muted)
            TextField(skills ? tr("Buscar skills", "Search skills") : tr("Buscar servidores", "Search servers"), text: $filter).textFieldStyle(.plain)
            if !filter.isEmpty {
                Button(tr("Limpar", "Clear"), systemImage: "xmark.circle.fill") { filter = "" }
                    .labelStyle(.iconOnly).buttonStyle(.plain)
            }
        }
        .padding(10).raisedSurface(radius: 9)
    }

    @ViewBuilder private var catalog: some View {
        search
        ScrollView {
            LazyVStack(spacing: 9) {
                ForEach(entries) { listing in
                    HStack(spacing: 14) {
                        if !skills, Provider.server(listing.source) != nil {
                            ProviderIcon(endpoint: listing.source)
                        } else {
                            Image(systemName: listing.symbol).font(.title2).foregroundStyle(Color.actionInk)
                                .frame(width: 40, height: 40)
                                .background(Color.vermilion.opacity(0.09), in: RoundedRectangle(cornerRadius: 10))
                        }
                        VStack(alignment: .leading, spacing: 4) {
                            Text(listing.title).font(.headline)
                            Text(listing.description).foregroundStyle(Color.muted)
                            if skills {
                                Button(listing.source) { tab = .github; input = listing.source; fetch(listing.source) }
                                    .buttonStyle(.link).foregroundStyle(Color.actionInk).font(.callout).help(tr("Ver todas as skills deste repositório", "View all skills in this repository"))
                            } else {
                                if !listing.tokenEnv.isEmpty { Text(listing.tokenEnv).font(.caption.monospaced()) }
                                Text(listing.source).font(.system(.caption, design: .monospaced)).foregroundStyle(Color.muted)
                            }
                        }
                        Spacer()
                        if installed.contains(listing.id) {
                            Label(tr("Na biblioteca", "In library"), systemImage: "checkmark.circle").foregroundStyle(Color.connected)
                        } else {
                            Button(tr("Adicionar", "Add")) {
                                if skills { fetch(listing.source, wanted: listing.id) }
                                else {
                                    do { save([.server(try ServerDefinition(input: listing.source, identifier: listing.id, variables: listing.tokenEnv))]) }
                                    catch { problem = error.localizedDescription }
                                }
                            }
                            .buttonStyle(ActionStyle()).accessibilityLabel(tr("Adicionar ", "Add ") + listing.title)
                        }
                    }
                    .padding(14).raisedSurface()
                }
                if entries.isEmpty { Text(tr("Nenhum resultado", "No results")).foregroundStyle(Color.muted).padding() }
            }
        }
        .disabled(download != nil)
    }

    @ViewBuilder private var github: some View {
        HStack {
            TextField(skills ? tr("autor/repositório, link ou npx skills add…", "owner/repository, link, or npx skills add…") : tr("autor/repositório ou link do GitHub", "owner/repository or GitHub link"), text: $input)
                .textFieldStyle(.roundedBorder).controlSize(.large).autocorrectionDisabled()
                .onSubmit { fetch(input) }
                .onChange(of: input) { result = nil; selected = []; problem = nil; filter = "" }
            Button(tr("Buscar", "Search")) { fetch(input) }.buttonStyle(ActionStyle(prominent: result == nil)).disabled(input.isEmpty)
        }
        .disabled(download != nil)
        if let result {
            search
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(result.choices.indices, id: \.self) { index in
                        let choice = result.choices[index]
                        let exists = installed.contains(choice.name)
                        if filter.isEmpty || (choice.name + " " + choice.detail).localizedCaseInsensitiveContains(filter) {
                            Toggle(isOn: Binding(get: { selected.contains(index) }, set: { enabled in
                                selected = selected.filter { result.choices[$0].name != choice.name }
                                if enabled { selected.insert(index) }
                            })) {
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(choice.name).font(.headline)
                                        if exists { Text(tr("Na biblioteca", "In library")).font(.caption).foregroundStyle(Color.connected) }
                                    }
                                    Text(choice.detail).foregroundStyle(Color.muted).lineLimit(skills ? 2 : nil).help(choice.detail)
                                    if case .server(let server) = choice {
                                        DisclosureGroup(tr("Ver configuração", "View configuration")) {
                                            Text(verbatim: server.json).font(.system(.caption, design: .monospaced))
                                        }
                                    }
                                }.frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .toggleStyle(.checkbox).disabled(exists).padding(12)
                            Divider()
                        }
                    }
                }
            }.raisedSurface()
        } else {
            VStack(spacing: 14) {
                Image(systemName: "folder.badge.magnifyingglass").font(.system(size: 36)).foregroundStyle(Color.actionInk)
                Text(skills ? tr("Encontre as skills do repositório", "Find skills in this repository") : tr("Encontre os servidores do repositório", "Find servers in this repository")).font(.title3.bold())
                Text(skills ? tr("Buscamos arquivos SKILL.md na branch padrão de repositórios públicos. Escolha quais pastas importar com seus arquivos de apoio.", "We look for SKILL.md files on the default branch of public repositories. Choose folders to import with their supporting files.") :
                         tr("Buscamos configurações compatíveis em .mcp.json, mcp.json e server.json de repositórios públicos.", "We look for compatible configurations in .mcp.json, mcp.json, and server.json in public repositories."))
                    .multilineTextAlignment(.center).lineSpacing(3).foregroundStyle(Color.muted).frame(maxWidth: 420)
                let example = skills ? "anthropics/skills" : "modelcontextprotocol/servers"
                Button(tr("Explorar ", "Explore ") + example) { input = example; fetch(example) }.buttonStyle(.link)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity).disabled(download != nil)
        }
    }

    private func definition() throws -> ServerDefinition {
        try ServerDefinition(input: command, identifier: identifier, variables: variables)
    }

    private var serverForm: some View {
        let server = try? definition()
        return VStack(alignment: .leading, spacing: 12) {
            TextField(tr("npx -y @playwright/mcp@latest ou https://…", "npx -y @playwright/mcp@latest or https://…"), text: $command)
                .onChange(of: command) { problem = nil }
                .onChange(of: variables) { problem = nil }
                .onChange(of: identifier) { problem = nil }
            HStack {
                VStack(alignment: .leading) {
                    Text(tr("Identificador", "Identifier")).font(.headline)
                    TextField(server?.name ?? tr("Automático", "Automatic"), text: $identifier).accessibilityLabel(tr("Identificador", "Identifier"))
                }
                VStack(alignment: .leading) {
                    Text(tr("Variáveis de ambiente", "Environment variables")).font(.headline)
                    TextField(tr("Opcional, só os nomes", "Optional, names only"), text: $variables)
                }
            }
            Text(tr("Não cole senhas ou tokens. O comando só será executado pelo agente após a ativação.", "Never paste passwords or tokens. The agent runs the command only after activation."))
                .font(.callout).foregroundStyle(Color.muted)
            ScrollView {
                Text(verbatim: server?.json ?? tr("A configuração aparecerá aqui.", "Your configuration will appear here."))
                    .font(.system(.body, design: .monospaced)).textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(14)
            }.raisedSurface()
        }
        .controlSize(.large).textFieldStyle(.roundedBorder).autocorrectionDisabled()
    }

    private func fetch(_ text: String, wanted: String? = nil) {
        guard download == nil else { return }
        result = nil
        problem = nil
        selected = []
        filter = ""
        download = Task {
            defer { download = nil }
            do {
                let source = try GitHubSource(text)
                let repo = try await RepositoryImport(source, kind: kind)
                try Task.checkCancellation()
                if let wanted {
                    let matches = repo.choices.filter { $0.name == wanted }
                    guard matches.count == 1 else { throw Failure(tr("Skill indisponível. Explore o repositório pelo GitHub.", "Skill unavailable. Browse the repository on GitHub.")) }
                    save(matches, retaining: repo)
                } else {
                    result = repo
                    let requested = source.requested
                    selected = Set(repo.choices.indices.filter {
                        let name = repo.choices[$0].name
                        return !installed.contains(name) && (requested.isEmpty ? repo.choices.count == 1 : requested.contains(name))
                    })
                    if !requested.isSubset(of: Set(repo.choices.map(\.name))) {
                        problem = tr("Algumas skills do comando não foram encontradas. Confira a seleção.", "Some skills from the command weren’t found. Check your selection.")
                    }
                }
            } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        }
    }

    private func save(_ choices: [ImportChoice], retaining repo: RepositoryImport? = nil) {
        guard let first = choices.first, !saving else { return }
        saving = true
        problem = nil
        let store = library
        Task {
            defer { saving = false }
            do {
                try await Task.detached { try withExtendedLifetime(repo) { try store.install(choices) } }.value
                added(first.id)
                dismiss()
            } catch { problem = error.localizedDescription }
        }
    }
}
