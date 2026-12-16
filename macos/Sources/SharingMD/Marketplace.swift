import SwiftUI
import SharingCore

private struct Listing: Identifiable {
    let id: String
    let title: String
    let description: String
    let source: String
    let symbol: String

    init(_ id: String, _ title: String, _ description: String, _ source: String, _ symbol: String) {
        self.id = id
        self.title = title
        self.description = description
        self.source = source
        self.symbol = symbol
    }

    static let skills = [
        Listing("frontend-design", "Frontend Design", "Crie interfaces web com direção visual própria.", "anthropics/skills", "rectangle.3.group"),
        Listing("figma", "Figma", "Leve componentes e estilos do Figma para o código.", "openai/skills", "paintpalette"),
        Listing("vercel-react-best-practices", "React e Next.js", "Revise a performance de componentes e páginas.", "vercel-labs/agent-skills", "bolt"),
        Listing("pdf", "PDF", "Extraia texto e tabelas, combine arquivos e preencha formulários.", "anthropics/skills", "doc.richtext"),
        Listing("gh-fix-ci", "GitHub Actions", "Investigue falhas nos testes de um pull request.", "openai/skills", "checkmark.circle"),
        Listing("web-design-guidelines", "Web Design Guidelines", "Revise a acessibilidade e a usabilidade da interface.", "vercel-labs/agent-skills", "accessibility"),
        Listing("docx", "Word", "Crie e edite documentos do Word.", "anthropics/skills", "doc.text")
    ]

    static let servers = [
        Listing("figma", "Figma", "Consulte designs, componentes e variáveis.", "https://mcp.figma.com/mcp", "paintpalette"),
        Listing("linear", "Linear", "Acompanhe tarefas, projetos e ciclos da equipe.", "https://mcp.linear.app/mcp", "circle.righthalf.filled"),
        Listing("notion", "Notion", "Pesquise e edite páginas do seu workspace.", "https://mcp.notion.com/mcp", "book.closed"),
        Listing("openai-docs", "OpenAI Docs", "Consulte a documentação para desenvolvedores.", "https://developers.openai.com/mcp", "text.book.closed"),
        Listing("mcp-docs", "MCP Docs", "Pesquise a documentação do protocolo MCP.", "https://modelcontextprotocol.io/mcp", "powerplug"),
        Listing("playwright", "Playwright", "Automatize o navegador com Node.js.", "npx -y @playwright/mcp@latest", "globe")
    ]
}

struct Marketplace: View {
    let library: Library
    let kind: Kind
    let installed: Set<String>
    let added: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    enum Tab { case catalog, github, command }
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
            SheetHeading(title: skills ? "Adicionar skills" : "Adicionar servidor MCP", symbol: kind.symbol)
            Picker("Origem", selection: $tab) {
                Text("Catálogo").tag(Tab.catalog)
                Text("GitHub").tag(Tab.github)
                if !skills { Text("Comando ou URL").tag(Tab.command) }
            }
            .labelsHidden().pickerStyle(.segmented).controlSize(.large).disabled(download != nil)
            .onChange(of: tab) { problem = nil; filter = "" }
            switch tab {
            case .catalog: catalog
            case .github: github
            case .command: serverForm
            }
            if let problem { Notice(text: problem).fixedSize(horizontal: false, vertical: true) }
            HStack(spacing: 12) {
                if download != nil || saving {
                    ProgressView().controlSize(.small)
                    Text(saving ? "Adicionando…" : "Buscando no GitHub…")
                } else {
                    Text(skills ? "Importe apenas de fontes confiáveis." : "Revise e ative em Agentes após adicionar.")
                        .font(.callout).foregroundStyle(Color.muted)
                }
                Spacer()
                Button("Fechar") { dismiss() }.buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                    .disabled(saving)
                if tab == .github, let result {
                    Button(selected.isEmpty ? "Adicionar" : "Adicionar (\(selected.count))") {
                        save(selected.sorted().map { result.choices[$0] })
                    }
                    .buttonStyle(ActionStyle(prominent: true)).disabled(selected.isEmpty)
                } else if tab == .command {
                    Button("Adicionar") {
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
            TextField(skills ? "Buscar skills" : "Buscar servidores", text: $filter).textFieldStyle(.plain)
            if !filter.isEmpty {
                Button("Limpar", systemImage: "xmark.circle.fill") { filter = "" }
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
                                    .buttonStyle(.link).foregroundStyle(Color.actionInk).font(.callout).help("Ver todas as skills deste repositório")
                            } else {
                                Text(listing.source).font(.system(.caption, design: .monospaced)).foregroundStyle(Color.muted)
                            }
                        }
                        Spacer()
                        if installed.contains(listing.id) {
                            Label("Na biblioteca", systemImage: "checkmark.circle").foregroundStyle(Color.connected)
                        } else {
                            Button("Adicionar") {
                                if skills { fetch(listing.source, wanted: listing.id) }
                                else {
                                    do { save([.server(try ServerDefinition(input: listing.source, identifier: listing.id))]) }
                                    catch { problem = error.localizedDescription }
                                }
                            }
                            .buttonStyle(ActionStyle()).accessibilityLabel("Adicionar " + listing.title)
                        }
                    }
                    .padding(14).raisedSurface()
                }
                if entries.isEmpty { Text("Nenhum resultado").foregroundStyle(Color.muted).padding() }
            }
        }
        .disabled(download != nil)
    }

    @ViewBuilder private var github: some View {
        HStack {
            TextField(skills ? "autor/repositório, link ou npx skills add…" : "autor/repositório ou link do GitHub", text: $input)
                .textFieldStyle(.roundedBorder).controlSize(.large).autocorrectionDisabled()
                .onSubmit { fetch(input) }
                .onChange(of: input) { result = nil; selected = []; problem = nil; filter = "" }
            Button("Buscar") { fetch(input) }.buttonStyle(ActionStyle(prominent: result == nil)).disabled(input.isEmpty)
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
                                        if exists { Text("Na biblioteca").font(.caption).foregroundStyle(Color.connected) }
                                    }
                                    Text(choice.detail).foregroundStyle(Color.muted).lineLimit(skills ? 2 : nil).help(choice.detail)
                                    if case .server(let server) = choice {
                                        DisclosureGroup("Ver configuração") {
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
                Text(skills ? "Encontre as skills do repositório" : "Encontre os servidores do repositório").font(.title3.bold())
                Text(skills ? "Buscamos arquivos SKILL.md na branch padrão de repositórios públicos. Escolha quais pastas importar com seus arquivos de apoio." :
                         "Buscamos configurações compatíveis em .mcp.json, mcp.json e server.json de repositórios públicos.")
                    .multilineTextAlignment(.center).lineSpacing(3).foregroundStyle(Color.muted).frame(maxWidth: 420)
                let example = skills ? "anthropics/skills" : "modelcontextprotocol/servers"
                Button("Explorar " + example) { input = example; fetch(example) }.buttonStyle(.link)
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
            TextField("npx -y @playwright/mcp@latest ou https://…", text: $command)
                .onChange(of: command) { problem = nil }
                .onChange(of: variables) { problem = nil }
                .onChange(of: identifier) { problem = nil }
            HStack {
                VStack(alignment: .leading) {
                    Text("Identificador").font(.headline)
                    TextField(server?.name ?? "Automático", text: $identifier).accessibilityLabel("Identificador")
                }
                VStack(alignment: .leading) {
                    Text("Variáveis de ambiente").font(.headline)
                    TextField("Opcional, só os nomes", text: $variables)
                }
            }
            Text("Não cole senhas ou tokens. O comando só será executado pelo agente após a ativação.")
                .font(.callout).foregroundStyle(Color.muted)
            ScrollView {
                Text(verbatim: server?.json ?? "A configuração aparecerá aqui.")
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
                    guard matches.count == 1 else { throw Failure("Skill indisponível. Explore o repositório pelo GitHub.") }
                    save(matches, retaining: repo)
                } else {
                    result = repo
                    let requested = source.requested
                    selected = Set(repo.choices.indices.filter {
                        let name = repo.choices[$0].name
                        return !installed.contains(name) && (requested.isEmpty ? repo.choices.count == 1 : requested.contains(name))
                    })
                    if !requested.isSubset(of: Set(repo.choices.map(\.name))) {
                        problem = "Algumas skills do comando não foram encontradas. Confira a seleção."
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
