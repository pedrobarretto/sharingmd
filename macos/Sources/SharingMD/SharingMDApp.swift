import SwiftUI
import AppKit
import UniformTypeIdentifiers
import SharingCore

@main
struct SharingMDApp: App {
    @StateObject private var updates = AppUpdates()
    @AppStorage(AppLanguage.key) private var language = AppLanguage.preferred
    @AppStorage("appearance") private var appearance = Appearance.system

    var body: some Scene {
        Window("SharingMD", id: "library") {
            LibraryView(appearance: $appearance)
                .id(language)
                .environmentObject(updates)
                .frame(minWidth: 960, minHeight: 555)
                .tint(Color.actionInk)
                .onChange(of: appearance, initial: true) { _, mode in NSApp.appearance = mode.appAppearance }
                .environment(\.locale, Locale(identifier: language.rawValue))
        }
        .defaultSize(width: 1180, height: 750)
        .windowToolbarStyle(.unified)
        .commands {
            CommandGroup(after: .appInfo) {
                if updates.isEnabled {
                    Button(tr("Buscar atualizações…", "Check for updates…")) { updates.check() }
                        .disabled(!updates.canCheck)
                    Toggle(tr("Buscar atualizações automaticamente", "Check for updates automatically"), isOn: Binding(
                        get: { updates.automatic }, set: { updates.setAutomatic($0) }
                    ))
                }
            }
        }
    }
}

extension Kind {
    var symbol: String {
        switch self {
        case .memories: return "note.text"
        case .skills: return "square.stack.3d.up"
        case .mcps: return "powerplug"
        }
    }
    var action: String {
        switch self {
        case .memories: return tr("Nova memória", "New memory")
        case .skills: return tr("Nova skill", "New skill")
        case .mcps: return tr("Novo servidor MCP", "New MCP server")
        }
    }
    var addTitle: String {
        switch self {
        case .memories: tr("Nova memória", "New memory")
        case .skills: tr("Adicionar skills", "Add skills")
        case .mcps: tr("Adicionar MCP", "Add MCP server")
        }
    }
}

private enum Panel: Identifiable {
    case editor(Draft)
    case marketplace
    case memoryImport
    var id: String {
        switch self {
        case .editor: "editor"
        case .memoryImport: "memoryImport"
        case .marketplace: "marketplace"
        }
    }
}

private enum Page: Equatable {
    case library(Kind), graph, usage, installed, agents, sync

    var title: String {
        switch self {
        case .library(let kind): kind.title
        case .graph: tr("Grafo de memórias", "Memory graph")
        case .usage: tr("Uso", "Usage")
        case .installed: tr("MCPs instalados", "Installed MCPs")
        case .agents: tr("Agentes", "Agents")
        case .sync: tr("Sincronização", "Sync")
        }
    }
}

struct LibraryView: View {
    @EnvironmentObject private var updates: AppUpdates
    @Binding var appearance: Appearance
    @AppStorage(AppLanguage.key) private var language = AppLanguage.preferred
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduced
    private let library: Library
    @Environment(\.scenePhase) private var phase
    @State private var kind: Kind
    @State private var page: Page
    @State private var pending: Page?
    @State private var hasChanges = false
    @State private var working = false
    @State private var requestedAgent: Agent?
    @FocusState private var searchFocused: Bool
    @State private var items: [Item] = []
    @State private var selection: String?
    @State private var filter = ""
    @State private var panel: Panel?
    @State private var deletion: Item?
    @State private var problem: String?
    @State private var loading = false
    @State private var initialized = false
    @State private var importing = false
    @AppStorage("automaticSync") private var automaticSync = false
    @State private var nextSync = Date()
    @State private var syncing = false
    @State private var syncIssue: String?
    @State private var lastChecked: Date?

    init(appearance: Binding<Appearance>, library: Library = Library(), initialKind: Kind? = nil,
         initialSelection: String? = nil) {
        _appearance = appearance
        self.library = library
        _kind = State(initialValue: initialKind ?? .memories)
        _selection = State(initialValue: initialSelection)
        _page = State(initialValue: initialKind.map(Page.library) ?? .usage)
    }

    private var visible: [Item] {
        items.filter {
            $0.kind == kind && (filter.isEmpty || [$0.name, $0.title, $0.body].contains { $0.localizedCaseInsensitiveContains(filter) })
        }
    }
    private var selected: Item? { visible.first { $0.id == selection } }

    var body: some View {
        columns
        .task {
            // Sparkle replaces the bundled CLI and runtime pins together. Only
            // prepare Node on launch for agents already using the managed path.
            if let managed = ManagedGateway.bundled, Agent.allCases.contains(where: {
                library.connected($0) && UserDefaults.standard.string(forKey: "gatewayCLI." + $0.id) == managed.path
                    && (try? library.access($0).settings.gateway) == true
            }) {
                do { try await Task.detached { try managed.prepare() }.value }
                catch { problem = error.localizedDescription }
            }
        }
        .task {
            while !Task.isCancelled {
                if automaticSync && page != .sync && page != .agents && !working &&
                    !loading && !importing && panel == nil && deletion == nil && Date() >= nextSync {
                    await checkForChanges()
                }
                do { try await Task.sleep(for: .seconds(2)) } catch { return }
            }
        }
        .onChange(of: automaticSync) { nextSync = Date(); syncIssue = nil }
        .sheet(item: $panel, onDismiss: { refresh() }) { destination in
            switch destination {
            case .editor(let draft):
                Editor(library: library, draft: draft) { item in
                    items.removeAll { $0.id == item.id }
                    items.insert(item, at: 0)
                    navigate(to: .library(item.kind))
                    filter = ""
                    selection = item.id
                    scheduleSync()
                }
            case .memoryImport:
                MemoryImportView(library: library) { id in
                    filter = ""
                    selection = id
                    scheduleSync()
                }
            case .marketplace:
                Marketplace(library: library, kind: kind, installed: Set(items.filter { $0.kind == kind }.map(\.name))) { id in
                    filter = ""
                    selection = id
                    scheduleSync()
                }
            }
        }
        .confirmationDialog(tr("Mover para a lixeira local?", "Move to local trash?"), isPresented: Binding(
            get: { deletion != nil }, set: { if !$0 { deletion = nil } }
        ), titleVisibility: .visible, presenting: deletion) { item in
            Button(tr("Mover para a lixeira", "Move to trash"), role: .destructive) {
                do { try library.remove(item); scheduleSync(); refresh() }
                catch { problem = error.localizedDescription }
            }
        } message: { item in
            Text(tr("A exclusão de “\(item.title)” será enviada na próxima sincronização Git.", "The next Git sync will propagate the deletion of “\(item.title)”."))
        }
        .alert(tr("Não foi possível concluir", "Couldn’t complete the operation"), isPresented: Binding(
            get: { problem != nil }, set: { if !$0 { problem = nil } }
        )) {
            Button("OK") { problem = nil }
        } message: { Text(problem ?? "") }
        .onChange(of: kind) { _, value in
            filter = ""
            if !items.contains(where: { $0.id == selection && $0.kind == value }) {
                selection = items.first { $0.kind == value }?.id
            }
        }
        .onChange(of: filter) {
            if selected == nil { selection = visible.first?.id }
        }
        .onChange(of: scheme, initial: true) { _, value in Artwork.updateDock(value) }
        .onChange(of: phase) { _, newPhase in
            if newPhase == .active && panel == nil { refresh() }
        }
        .onAppear { refresh() }
    }

    private func add() {
        panel = kind == .memories ? .editor(Draft(kind)) : .marketplace
    }

    private func navigate(to destination: Page) {
        guard destination != page, !working else { return }
        if hasChanges {
            pending = destination
            return
        }
        page = destination
        if case .library(let category) = destination { kind = category }
    }

    private var columns: some View {
        NavigationSplitView {
            sidebar
                .navigationSplitViewColumnWidth(min: 216, ideal: 224, max: 276)
        } detail: {
            // Keep the detail host stable while AppKit removes the library split view.
            GeometryReader { available in
                workspace(width: available.size.width)
                    .frame(width: available.size.width, height: available.size.height)
                    // Fade the new page without keeping a departing HSplitView alive.
                    .keyframeAnimator(initialValue: 1.0, trigger: page) { content, opacity in
                        content.opacity(opacity)
                    } keyframes: { _ in
                        MoveKeyframe(reduced ? 1.0 : 0.65)
                        CubicKeyframe(1.0, duration: 0.16)
                    }
            }
            .background(Color.paper)
            .navigationTitle(page.title)
        }
        .navigationSplitViewStyle(.balanced)
        .disabled(importing)
        .overlay {
            if importing {
                HStack(spacing: 12) {
                    ProgressView().controlSize(.small)
                    Text(tr("Importando…", "Importing…")).font(.headline)
                }
                .padding(18).raisedSurface()
            }
        }
        .confirmationDialog(tr("Descartar alterações de acesso?", "Discard access changes?"), isPresented: Binding(
            get: { pending != nil }, set: { if !$0 { pending = nil } }
        ), titleVisibility: .visible, presenting: pending) { destination in
            Button(tr("Descartar e sair", "Discard and leave"), role: .destructive) {
                hasChanges = false
                navigate(to: destination)
            }
            Button(tr("Continuar editando", "Keep editing"), role: .cancel) {}
        } message: { _ in
            Text(tr("As alterações ainda não foram aplicadas ao agente.", "Changes haven’t been applied to the agent yet."))
        }
    }

    @ViewBuilder private func workspace(width: CGFloat) -> some View {
        if case .library = page {
            let minList: CGFloat = 262
            let minPreview: CGFloat = 390
            let panes = width - 1 // Split divider
            let maxList = min(410, max(minList, panes - minPreview))
            HSplitView {
                list.frame(minWidth: minList, idealWidth: min(302, maxList), maxWidth: maxList)
                    .disabled(working)
                // The document's ideal width must not push its controls past the window.
                GeometryReader { pane in
                    detail.frame(width: pane.size.width, height: pane.size.height)
                }
                .frame(minWidth: minPreview, maxWidth: max(minPreview, panes - minList))
            }
        } else if page == .graph {
            MemoryGraphView(items: items, loading: loading, open: { id in
                navigate(to: .library(.memories))
                filter = ""
                selection = Kind.memories.rawValue + "/" + id
            }, create: { panel = .editor(Draft(.memories)) }, refresh: { refresh() })
        } else {
            integration
                .frame(maxWidth: 924, maxHeight: .infinity, alignment: .topLeading)
                .padding(.horizontal, 32).padding(.vertical, 24)
                .foregroundStyle(Color.ink)
        }
    }

    @ViewBuilder private var integration: some View {
        switch page {
        case .library, .graph: EmptyView()
        case .usage: UsageView(library: library, items: items, setup: { navigate(to: .agents) })
        case .installed:
            InstalledView(library: library, working: $working) { agent in
                requestedAgent = agent
                navigate(to: .agents)
            }
        case .agents:
            AgentView(library: library, busy: $working, hasChanges: $hasChanges, requestedAgent: $requestedAgent)
        case .sync:
            SyncView(library: library, lastChecked: lastChecked, issue: syncIssue, busy: $working) {
                syncIssue = nil
                lastChecked = Date()
                nextSync = Date().addingTimeInterval(60)
                refresh()
            }
        }
    }

    private var sidebar: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 8) {
                        BrandMark(size: 32)
                        Text("SharingMD").font(.system(size: 16, weight: .semibold)).tracking(-0.4)
                    }
                    .padding(.horizontal, 6).padding(.vertical, 12)
                    sidebarRow(.usage, symbol: "chart.xyaxis.line")
                    sectionTitle(tr("Biblioteca", "Library"))
                    ForEach(Kind.allCases) { value in
                        sidebarRow(.library(value), symbol: value.symbol,
                                   count: items.filter { $0.kind == value }.count)
                        if value == .memories {
                            sidebarRow(.graph, symbol: "point.3.connected.trianglepath.dotted")
                        }
                    }
                    sectionTitle(tr("Integrações", "Integrations"))
                    sidebarRow(.installed, symbol: "server.rack")
                    sidebarRow(.agents, symbol: "person.2")
                    sidebarRow(.sync, symbol: syncIssue == nil ? "arrow.triangle.2.circlepath" : "exclamationmark.triangle")
                        .disabled(syncing)
                }
                .disabled(working)
                .padding(.horizontal, 12)
            }
            sidebarFooter
        }
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            .padding(.leading, 10).padding(.top, 14).padding(.bottom, 4)
    }

    private func sidebarRow(_ destination: Page, symbol: String, count: Int? = nil) -> some View {
        let active = page == destination
        return Button { navigate(to: destination) } label: {
            HStack(spacing: 9) {
                Image(systemName: symbol).frame(width: 18)
                    .foregroundStyle(active || (destination == .sync && syncIssue != nil) ? Color.actionInk : Color.secondary)
                Text(destination.title).fontWeight(active ? .semibold : .regular).lineLimit(1)
                Spacer(minLength: 0)
                if let count, count > 0 {
                    Text(count, format: .number).font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                }
                if destination == .sync && syncing { ProgressView().controlSize(.mini) }
            }
            .padding(.horizontal, 10).frame(height: 34)
            .contentShape(Rectangle())
        }
        .buttonStyle(SidebarStyle(selected: active))
        .accessibilityAddTraits(active ? .isSelected : [])
        .help(destination == .sync ? syncIssue ?? destination.title : destination.title)
    }

    private var sidebarFooter: some View {
        VStack(spacing: 12) {
            if let version = updates.availableVersion {
                Button { updates.check() } label: {
                    Label(tr("Atualizar para \(version)", "Update to \(version)"), systemImage: "arrow.down.circle.fill")
                        .font(.callout.weight(.semibold))
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
                .disabled(!updates.canCheck || panel != nil || syncing || importing || working || hasChanges)
                .help(tr("Revisar a atualização do SharingMD antes de instalar", "Review the SharingMD update before installing"))
            }
            Button { NSWorkspace.shared.open(library.root) } label: {
                HStack {
                    Image(systemName: "folder").foregroundStyle(Color.actionInk)
                    Text(tr("Biblioteca local", "Local library"))
                    Spacer()
                    Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(.secondary)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(tr("Mostrar no Finder — ", "Show in Finder — ") + library.root.path)
            Divider()
            Picker(tr("Idioma", "Language"), selection: $language) {
                Text("English").tag(AppLanguage.english)
                Text("Português").tag(AppLanguage.portuguese)
            }
            .disabled(working || syncing || importing || hasChanges)
            HStack(spacing: 2) {
                Text(tr("Aparência", "Appearance")).font(.callout).foregroundStyle(.secondary)
                Spacer(minLength: 4)
                ChoiceBar(values: Appearance.allCases, selection: $appearance) { mode in
                    Image(systemName: mode.symbol).frame(width: 14)
                        .accessibilityLabel(mode.title).help(mode.title)
                }
            }
        }
        .padding(16)
    }

    @ViewBuilder private var importButton: some View {
        if kind == .memories {
            Menu {
                Button(tr("Memórias existentes de Claude Code e Codex…", "Existing Claude Code and Codex memories…")) { panel = .memoryImport }
                Button(tr("Arquivo Markdown…", "Markdown file…"), action: importFile).keyboardShortcut("o")
            } label: {
                Label(tr("Importar", "Import"), systemImage: "square.and.arrow.down")
            }.menuStyle(.button).fixedSize().help(tr("Importar memórias", "Import memories"))
        } else {
            Button(tr("Importar", "Import"), systemImage: "square.and.arrow.down", action: importFile)
                .keyboardShortcut("o").help(tr("Importar (⌘O)", "Import (⌘O)"))
        }
    }

    private var listHeader: some View {
        HStack(spacing: 6) {
            Menu {
                ForEach(Kind.allCases) { value in
                    Button(value.action, systemImage: value.symbol) { panel = .editor(Draft(value)) }
                }
            } label: {
                Label(kind == .memories ? tr("Criar", "Create") : tr("Adicionar", "Add"), systemImage: "plus")
                    .labelStyle(.titleAndIcon).fixedSize()
            } primaryAction: { add() }
            .menuStyle(.button).fixedSize().keyboardShortcut("n")
            .accessibilityLabel(kind.addTitle)
            .help(kind.addTitle + " (⌘N)")
            Spacer(minLength: 0)
            importButton
            Button(tr("Atualizar", "Refresh"), systemImage: "arrow.clockwise") { refresh() }
                .keyboardShortcut("r").help(tr("Atualizar biblioteca (⌘R)", "Refresh library (⌘R)"))
        }
        .labelStyle(.iconOnly)
        .controlSize(.regular)
        .disabled(loading)
    }

    private var searchField: some View {
        HStack(spacing: 7) {
            Button { searchFocused = true } label: {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            }
            .buttonStyle(.plain).keyboardShortcut("f")
            .accessibilityLabel(tr("Buscar", "Search")).help(tr("Buscar (⌘F)", "Search (⌘F)"))
            TextField(tr("Buscar em ", "Search ") + kind.title, text: $filter)
                .textFieldStyle(.plain).focused($searchFocused)
                .onExitCommand { filter = ""; searchFocused = false }
            if !filter.isEmpty {
                Button(tr("Limpar busca", "Clear search"), systemImage: "xmark.circle.fill") { filter = "" }
                    .labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 10).frame(height: 32)
        .background(Color.ink.opacity(0.055), in: Capsule())
        .overlay(Capsule().strokeBorder(searchFocused ? Color.actionInk : Color.clear, lineWidth: 1.5))
    }

    private var list: some View {
        VStack(spacing: 0) {
            listHeader.padding(.horizontal, 12).frame(height: 62)
            Divider()
            searchField.padding(.horizontal, 12).padding(.top, 12).padding(.bottom, 6)
            results
        }
        .background(Color.surface)
    }

    private var results: some View {
        List(visible, selection: $selection) { item in
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 7) {
                    if item.kind == .mcps { ProviderIcon(endpoint: item.summary, size: 22) }
                    Text(item.title).font(.system(size: 14, weight: .semibold)).lineLimit(1)
                }
                Text(item.summary).font(.body).foregroundStyle(.secondary).lineSpacing(2).lineLimit(2)
                Text(item.modified, format: .dateTime.day().month(.abbreviated).hour().minute())
                    .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 10).padding(.horizontal, 4)
            .contentShape(Rectangle())
            .contextMenu {
                Button(tr("Editar", "Edit"), systemImage: "pencil") { panel = .editor(Draft(item)) }
                Button(tr("Mostrar no Finder", "Show in Finder"), systemImage: "folder") { reveal(item) }
                Divider()
                Button(tr("Excluir…", "Delete…"), systemImage: "trash", role: .destructive) { deletion = item }
            }
        }
        .listStyle(.inset)
        .scrollContentBackground(.hidden)
        .background(Color.surface)
        .overlay {
            if loading && items.isEmpty {
                ProgressView().controlSize(.small)
            } else if visible.isEmpty {
                Text(filter.isEmpty ? tr("Nenhum item", "No items") : tr("Nenhum resultado", "No results")).foregroundStyle(Color.muted)
            }
        }
    }

    @ViewBuilder private var detail: some View {
        if let item = selected {
            DocumentView(item: item, items: items, navigate: { target in
                filter = ""
                selection = target.id
            }, edit: { panel = .editor(Draft(item)) },
                         reveal: { reveal(item) }, delete: { deletion = item },
                         library: library, working: $working, configure: { agent in
                requestedAgent = agent
                navigate(to: .agents)
            })
                .id(item.id)
        } else if !initialized || (loading && items.isEmpty) {
            Color.clear
        } else if visible.isEmpty && filter.isEmpty {
            VStack(spacing: 16) {
                Image(systemName: kind.symbol).font(.system(size: 36, weight: .light))
                    .foregroundStyle(Color.actionInk).accessibilityHidden(true)
                Text(kind.title).font(.title.weight(.semibold))
                Text(emptyMessage)
                    .font(.system(size: 14)).lineSpacing(4).foregroundStyle(Color.muted)
                    .multilineTextAlignment(.center).frame(maxWidth: 340)
                HStack(spacing: 10) {
                    Button(action: add) { Label(kind.addTitle, systemImage: "plus") }
                        .primaryActionStyle()
                    importButton.controlSize(.large).disabled(loading)
                }
                if kind != .memories {
                    Button(tr("Criar manualmente…", "Create manually…")) { panel = .editor(Draft(kind)) }.buttonStyle(.link)
                }
                Button(tr("Configurar Claude Code e Codex", "Set up Claude Code and Codex")) { navigate(to: .agents) }.buttonStyle(.link)
            }
            .padding(26).foregroundStyle(Color.ink)
            .transition(reduced ? .opacity : .opacity.combined(with: .offset(y: 8)))
        } else if visible.isEmpty {
            ContentUnavailableView {
                Label(tr("Nenhum resultado", "No results"), systemImage: "magnifyingglass")
            } description: {
                Text(tr("Tente outro título, identificador ou trecho do texto.", "Try another title, identifier, or phrase."))
            } actions: {
                Button(tr("Limpar busca", "Clear search")) { filter = "" }.buttonStyle(ActionStyle())
            }
        } else {
            ContentUnavailableView(tr("Selecione um item", "Select an item"), systemImage: "sidebar.left")
        }
    }

    private var emptyMessage: String {
        switch kind {
        case .memories: return tr("Registre uma decisão ou preferência em Markdown para os agentes consultarem.", "Record a decision or preference in Markdown for your agents to look up.")
        case .skills: return tr("Escolha uma skill no catálogo, importe do GitHub ou cole a URL de um SKILL.md.", "Choose a skill from the catalog, import from GitHub or paste a SKILL.md URL.")
        case .mcps: return tr("Explore o catálogo ou cole um comando, uma URL ou um repositório do GitHub.", "Browse the catalog or paste a command, URL, or GitHub repository.")
        }
    }

    private func reveal(_ item: Item) {
        do { NSWorkspace.shared.activateFileViewerSelecting([try library.file(for: item)]) }
        catch { problem = error.localizedDescription }
    }

    private func scheduleSync() {
        nextSync = Date().addingTimeInterval(3)
    }

    @MainActor private func checkForChanges() async {
        let store = library
        syncing = true
        nextSync = Date().addingTimeInterval(60)
        defer { syncing = false }
        do {
            let changed = try await Task.detached {
                if try !store.remote().isEmpty { _ = try? store.reconcileLogins(renewOnly: true) }
                return try store.syncIfNeeded()
            }.value
            syncIssue = nil
            if (try? store.remote().isEmpty) == false { lastChecked = Date() }
            if changed { refresh() }
            if (try? store.remote().isEmpty) == false {
                let merged = try await Task.detached { try store.reconcileLogins() }.value
                if !merged.isEmpty { syncIssue = tr("Conexões mescladas · ", "Merged connections · ") + merged.joined(separator: ", ") + tr(". Reinicie os agentes.", ". Restart your agents.") }
            }
        } catch {
            syncIssue = error.localizedDescription
            nextSync = Date().addingTimeInterval(120)
        }
    }

    private func refresh(selecting importedID: String? = nil) {
        guard !loading && !importing else { return }
        loading = true
        let store = library
        Task {
            defer { loading = false; initialized = true }
            do {
                items = try await Task.detached { try store.items() }.value
                if let importedID {
                    filter = ""
                    selection = importedID
                }
                if selected == nil { selection = visible.first?.id }
            } catch { problem = error.localizedDescription }
        }
    }

    private func importFile() {
        guard !importing && !loading else { return }
        let picker = NSOpenPanel()
        picker.canChooseDirectories = kind == .skills
        picker.canChooseFiles = kind != .skills
        picker.allowsMultipleSelection = false
        picker.prompt = tr("Importar", "Import")
        picker.message = kind == .skills ? tr("Selecione a pasta que contém SKILL.md. Verifique scripts e segredos antes de copiar.", "Select the folder containing SKILL.md. Check for scripts and secrets before copying.") : tr("Confira o conteúdo antes de salvar.", "Review the contents before saving.")
        if kind != .skills { picker.allowedContentTypes = kind == .mcps ? [.json] : [UTType(filenameExtension: "md") ?? .plainText, .plainText] }
        guard picker.runModal() == .OK, let url = picker.url else { return }
        let destination = kind, store = library
        importing = true
        Task {
            do {
                if destination == .skills {
                    let name = try await Task.detached { try store.importSkill(url) }.value
                    importing = false
                    scheduleSync()
                    refresh(selecting: "skills/" + name)
                } else {
                    let text = try await Task.detached { try String(contentsOf: url, encoding: .utf8) }.value
                    importing = false
                    panel = .editor(Draft(destination, fileName: url.deletingPathExtension().lastPathComponent, source: text))
                }
            } catch {
                importing = false
                problem = error.localizedDescription
            }
        }
    }
}
