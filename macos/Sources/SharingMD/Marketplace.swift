import SharingCore
import SwiftUI

struct Marketplace: View {
    enum Tab { case catalog, github, command }
    let library: Library
    let kind: Kind
    let installed: Set<String>
    let added: (String, Int) -> Void
    let openExisting: ((String) -> Void)?
    @Environment(\.dismiss) private var dismiss
    @State private var tab: Tab
    @State private var input: String
    @State private var command: String
    @State private var identifier = ""
    @State private var variables = ""
    @State private var result: RepositoryImport?
    @State private var options: ImportOptions?
    @State private var remote: RemoteSkill?
    @State private var selected: Set<Int>
    @State private var catalogSelection = Set<String>()
    @State private var problem: String?
    @State private var download: Task<Void, Never>?
    @State private var saving = false
    @FocusState private var field: Field?
    private enum Field { case address, command, name, environment }

    init(library: Library, kind: Kind, installed: Set<String>, openExisting: ((String) -> Void)? = nil,
         added: @escaping (String, Int) -> Void, tab: Tab = .catalog, input: String = "", command: String = "",
         result: RepositoryImport? = nil, selected: Set<Int> = []) {
        self.library = library
        self.kind = kind
        self.installed = installed
        self.added = added
        self.openExisting = openExisting
        _tab = State(initialValue: tab)
        _input = State(initialValue: input)
        _command = State(initialValue: command)
        _result = State(initialValue: result)
        _options = State(initialValue: result.map { ImportOptions($0.choices, installed: installed) })
        _selected = State(initialValue: selected)
    }

    private var skills: Bool { kind == .skills }
    private var listings: [Listing] { skills ? Listing.skills : Listing.servers }
    private var allInstalled: Bool {
        guard tab == .github, let result else { return false }
        return result.choices.allSatisfy { installed.contains($0.name) }
    }
    private var count: Int {
        switch tab {
        case .catalog: catalogSelection.count
        case .github:
            if let remote { installed.contains(remote.id) ? 0 : 1 }
            else { selected.count }
        case .command: command.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0 : 1
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 14) {
                SheetHeading(title: kind.addTitle, symbol: kind.symbol)
                Spacer()
                ChoiceBar(values: skills ? [.catalog, .github] : [.catalog, .github, .command], selection: $tab) { origin in
                    switch origin {
                    case .catalog: Text(tr("Catálogo", "Catalog"))
                    case .github:
                        HStack(spacing: 6) {
                            ProviderIcon(.github, size: 18)
                            Text(skills ? tr("GitHub ou URL", "GitHub or URL") : "GitHub")
                        }
                    case .command: Text(tr("Comando ou URL", "Command or URL"))
                    }
                }.disabled(download != nil)
            }
            .padding(.horizontal, 24).padding(.vertical, 20)
            .onChange(of: tab) { problem = nil }
            Group {
                switch tab {
                case .catalog:
                    if download == nil {
                        Catalog(entries: listings, installed: installed, selection: $catalogSelection, browse: browse, open: open)
                    } else {
                        LoadingRows(label: tr("Baixando as pastas selecionadas…", "Downloading selected folders…"), count: 6)
                    }
                case .github: github
                case .command: serverForm
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding(.horizontal, 24)
            if let problem {
                Notice(text: problem, close: { self.problem = nil }).padding(.horizontal, 24).padding(.vertical, 8)
            }
            Divider()
            footer.padding(.horizontal, 24).padding(.vertical, 15)
        }
        .frame(width: 780, height: 558)
        .background(Color.surface).foregroundStyle(Color.ink)
        .disabled(saving).interactiveDismissDisabled(saving)
        .onDisappear { download?.cancel() }
    }

    private var footer: some View {
        HStack(spacing: 10) {
            if saving || download != nil {
                BusyMark()
                Text(saving ? tr("Salvando na biblioteca…", "Saving to library…") :
                        tr("Conferindo arquivos…", "Checking files…")).foregroundStyle(Color.muted)
            } else if allInstalled {
                Label(tr("Clique em um item para abri-lo na biblioteca.", "Click an item to open it in your library."), systemImage: "checkmark.circle")
                    .font(.callout).foregroundStyle(Color.connected)
            } else {
                Image(systemName: "shield.lefthalf.filled").foregroundStyle(Color.muted)
                Text(skills ? tr("Confira a origem e os scripts antes de usar.", "Check the source and scripts before use.") :
                        tr("Revise o acesso em Agentes após adicionar.", "Review access under Agents after adding."))
                    .font(.callout).foregroundStyle(Color.muted)
            }
            Spacer(minLength: 0)
            Button(download == nil ? tr("Fechar", "Close") : tr("Cancelar", "Cancel")) {
                if let download { download.cancel() } else { dismiss() }
            }.buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
            if !allInstalled && download == nil && (tab != .github || result != nil || remote != nil) {
                if let remote, tab == .github, installed.contains(remote.id) {
                    Button(tr("Abrir na biblioteca", "Open in library")) { open(remote.id) }.primaryActionStyle()
                } else {
                    Button(action: install) {
                        Label(count == 0 ? tr("Adicionar", "Add") : tr("Adicionar \(count)", "Add \(count)"), systemImage: "plus")
                    }.primaryActionStyle().disabled(count == 0)
                }
            }
        }
    }

    private var github: some View {
        VStack(alignment: .leading, spacing: 13) {
            HStack(spacing: 10) {
                HStack(spacing: 8) {
                    ProviderIcon(.github, size: 23)
                    TextField(skills ? tr("autor/repositório, link de SKILL.md ou npx skills add…",
                                          "owner/repository, SKILL.md link or npx skills add…")
                              : tr("autor/repositório ou URL do GitHub", "owner/repository or GitHub URL"),
                              text: Binding(get: { input }, set: { input = $0; resetSource() }))
                        .textFieldStyle(.plain).font(.system(size: 14)).autocorrectionDisabled()
                        .focused($field, equals: .address).onSubmit { fetch() }
                    if !input.isEmpty {
                        Button { input = ""; resetSource(); field = .address } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(Color.muted)
                        }.buttonStyle(.plain).accessibilityLabel(tr("Limpar", "Clear"))
                    }
                }.fieldSurface(focused: field == .address)
                Button(action: fetch) {
                    Label(tr("Buscar", "Search"), systemImage: "magnifyingglass")
                }.buttonStyle(ActionStyle(result == nil && remote == nil ? .primary : .secondary))
                    .disabled(input.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }.disabled(download != nil)
            if download != nil {
                LoadingRows(label: tr("Procurando arquivos compatíveis…", "Looking for compatible files…"), count: 5)
            } else if let result, let options {
                ImportList(repository: result, options: options, selection: $selected, open: open)
            } else if let remote {
                SkillPreviewContents(preview: remote, installed: installed.contains(remote.id))
            } else {
                VStack(spacing: 18) {
                    EmptyState(symbol: "folder", title: skills ? tr("Importar skills", "Import skills") : tr("Importar servidores", "Import servers"),
                               detail: skills ?
                               tr("Cole um repositório ou pasta pública para escolher skills e seus arquivos de apoio. Um link HTTPS direto importa só o arquivo.",
                                  "Paste a public repository or folder to choose skills and their supporting files. A direct HTTPS link imports just one file.") :
                               tr("Buscamos configurações em .mcp.json, mcp.json e server.json de repositórios públicos.",
                                  "Search public repositories for .mcp.json, mcp.json and server.json configurations."))
                    HStack {
                        ForEach(skills ? ["anthropics/skills", "openai/skills", "vercel-labs/agent-skills"] : ["modelcontextprotocol/servers"], id: \.self) { repo in
                            Button { browse(repo) } label: {
                                HStack(spacing: 6) {
                                    ProviderIcon(.github, size: 18)
                                    Text(repo)
                                }
                            }.buttonStyle(ActionStyle(.secondary, compact: true))
                        }
                    }
                }.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .onAppear { if result == nil && remote == nil { field = .address } }
    }

    private func definition() throws -> ServerDefinition {
        try ServerDefinition(input: command, identifier: identifier, variables: variables)
    }

    private var serverForm: some View {
        let server = try? definition()
        return VStack(alignment: .leading, spacing: 14) {
            TextField(tr("npx -y @playwright/mcp@latest ou https://…", "npx -y @playwright/mcp@latest or https://…"), text: $command)
                .font(.system(size: 14)).focused($field, equals: .command).fieldSurface(focused: field == .command)
                .onChange(of: command) { problem = nil }
                .onChange(of: variables) { problem = nil }
                .onChange(of: identifier) { problem = nil }
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 7) {
                    Text(tr("Identificador", "Identifier")).fontWeight(.medium)
                    TextField(server?.name ?? tr("Automático", "Automatic"), text: $identifier)
                        .focused($field, equals: .name).fieldSurface(focused: field == .name)
                }
                VStack(alignment: .leading, spacing: 7) {
                    Text(tr("Variáveis de ambiente", "Environment variables")).fontWeight(.medium)
                    TextField(tr("Opcional, só os nomes", "Optional, names only"), text: $variables)
                        .focused($field, equals: .environment).fieldSurface(focused: field == .environment)
                }
            }
            Text(tr("Use nomes de variáveis. Nunca cole senhas ou tokens. O comando só roda após a ativação.",
                    "Use variable names. Never paste passwords or tokens. Commands only run after activation."))
                .font(.callout).foregroundStyle(Color.muted)
            if let server {
                HStack {
                    ProviderIcon(endpoint: server.summary, size: 30, name: server.name)
                    Text(verbatim: server.name).font(.headline)
                    if installed.contains(server.name) { Badge(tr("Nome em uso", "Name in use"), .warning) }
                    Spacer()
                    Badge("JSON")
                }
                ScrollView {
                    Text(verbatim: server.json).font(.body.monospaced()).lineSpacing(3).textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(13)
                }.background(Color.well, in: RoundedRectangle(cornerRadius: 12))
            } else {
                EmptyState(symbol: "curlybraces", title: tr("Prévia da configuração", "Configuration preview"),
                           detail: tr("Cole um comando ou endereço para conferir o JSON.", "Paste a command or address to review the JSON."))
                    .frame(maxHeight: .infinity)
            }
        }.autocorrectionDisabled().onAppear { field = .command }
    }

    private func open(_ name: String) {
        let id = kind.rawValue + "/" + name
        if let openExisting { openExisting(id) } else { added(id, 0) }
        dismiss()
    }

    private func resetSource() {
        result = nil
        options = nil
        selected = []
        problem = nil
        remote = nil
    }

    private func browse(_ address: String) {
        input = address
        tab = .github
        fetch()
    }

    private func fetch() {
        let address = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard download == nil, !saving, !address.isEmpty else { return }
        resetSource()
        download = Task {
            defer { download = nil }
            do {
                let source: GitHubSource
                if let root = try? GitHubSource(address) { source = root }
                else if skills && address.lowercased().hasPrefix("https://") {
                    switch try await SkillPreview.fetch(address, home: library.home) {
                    case .file(let file): remote = file; return
                    case .folder(let folder): source = folder
                    }
                } else {
                    throw Failure(tr("Use autor/repositório ou um link público válido.", "Use owner/repository or a valid public link."))
                }
                let repo = try await RepositoryImport(source, kind: kind)
                let options = ImportOptions(repo.choices, installed: installed)
                try Task.checkCancellation()
                result = repo
                self.options = options
                selected = options.initial(source.requested)
                if !source.requested.isSubset(of: Set(repo.choices.map(\.name))) {
                    problem = tr("Algumas skills do comando não foram encontradas. Confira a seleção.", "Some skills in the command weren’t found. Check your selection.")
                }
            } catch { if !Task.isCancelled { problem = error.localizedDescription } }
        }
    }

    private func install() {
        guard !saving, download == nil, count > 0 else { return }
        problem = nil
        if tab == .catalog {
            let entries = listings.filter { catalogSelection.contains($0.id) }
            download = Task {
                defer { download = nil }
                do {
                    let batch = try await Listing.resolve(entries)
                    try Task.checkCancellation()
                    await save(batch.choices, retaining: batch.sources)
                } catch { if !Task.isCancelled { problem = error.localizedDescription } }
            }
        } else if tab == .github, let result {
            let choices = selected.sorted().compactMap { result.choices.indices.contains($0) ? result.choices[$0] : nil }
            saving = true
            Task { await save(choices, retaining: [result]) }
        } else if tab == .github, let remote {
            saving = true
            Task {
                defer { saving = false }
                do {
                    try await remote.install(input.trimmingCharacters(in: .whitespacesAndNewlines), home: library.home)
                    added("skills/" + remote.id, 1)
                    dismiss()
                } catch { problem = error.localizedDescription }
            }
        } else if tab == .command {
            do {
                let server = try definition()
                saving = true
                Task { await save([.server(server)]) }
            } catch { problem = error.localizedDescription }
        }
    }

    private func save(_ choices: [ImportChoice], retaining repos: [RepositoryImport] = []) async {
        saving = true
        defer { saving = false }
        guard let first = choices.first else { return }
        do {
            try await library.perform { store in try withExtendedLifetime(repos) { try store.install(choices) } }
            added(first.id, choices.count)
            dismiss()
        } catch { problem = error.localizedDescription }
    }
}
