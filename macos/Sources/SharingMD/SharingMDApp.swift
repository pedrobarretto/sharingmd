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

private struct Query: Equatable {
    let kind: Kind
    let text: String
    let revision: Int
}

private struct Target {
    let page: Page
    let id: String?
}

struct LibraryView: View {
    @Binding var appearance: Appearance
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduced
    private let library: Library
    @Environment(\.scenePhase) private var phase
    @State private var kind: Kind
    @State private var page: Page
    @State private var pending: Target?
    @AppStorage("sidebarVisible") private var sidebarVisible = true
    @AppStorage("browserWidth") private var browserWidth = 324.0
    @State private var hasChanges = false
    @State private var working = false
    @State private var requestedAgent: AccessTarget?
    @State private var requestedDevice = ""
    @State private var checks = ConnectionChecks()
    @State private var usageCache = UsageCache()
    @State private var index = LibrarySearch([])
    @State private var revision = 0
    @State private var hits: [Item] = []
    @State private var searching = false
    @State private var selecting = false
    @State private var marked: Set<String> = []
    @State private var refreshPending = false
    @State private var focusAfterRefresh: String?
    @State private var loadError: String?
    private var showsLoadErrorInline: Bool {
        if page == .status { return true }
        if case .library = page { return items.isEmpty }
        return false
    }
    @State private var warning: String?
    @State private var selection: String?
    @State private var filter = ""
    @State private var lastQuery = ""
    @State private var panel: Panel?
    @State private var deletion: [Item] = []
    @State private var problem: String?
    @State private var receipt: String?
    @State private var loading = false
    @State private var initialized = false
    @State private var importing = false
    @AppStorage("automaticSync") private var automaticSync = false
    @State private var nextSync = Date()
    @State private var syncing = false
    @State private var syncIssue: String?
    @State private var lastChecked: Date?

    init(appearance: Binding<Appearance>, library: Library = Library(), initialKind: Kind? = nil,
         initialSelection: String? = nil, initialPage: Page? = nil) {
        _appearance = appearance
        self.library = library
        _kind = State(initialValue: initialKind ?? .memories)
        _selection = State(initialValue: initialSelection)
        _page = State(initialValue: initialPage ?? initialKind.map(Page.library) ?? .usage)
    }

    private var items: [Item] { index.items }
    private var category: [Item] { index.grouped[kind] ?? [] }
    private var visible: [Item] { filter.isEmpty ? category : hits }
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
                    !loading && !importing && panel == nil && deletion.isEmpty && !selecting && !searching && Date() >= nextSync {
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
                    navigate(to: .library(item.kind), id: item.id)
                    didSave(item.id)
                }
            case .memoryImport:
                MemoryImportView(library: library, imported: didSave)
            case .marketplace:
                Marketplace(library: library, kind: kind, installed: Set(category.map(\.name)),
                            openExisting: { navigate(to: .library(kind), id: $0) }, added: { id, count in
                    didSave(id)
                    receipt = count == 1 ? tr("Item adicionado à biblioteca", "Added to library")
                        : tr("\(count) itens adicionados à biblioteca", "Added \(count) items to library")
                })
            }
        }
        .sheet(isPresented: $searching) {
            QuickSearch(index: index, navigate: { navigate(to: $0) }) { item in
                navigate(to: .library(item.kind), id: item.id)
            }
        }
        .sheet(isPresented: Binding(get: { !deletion.isEmpty }, set: { if !$0 { deletion = [] } })) {
            if let first = deletion.first {
                let subject = deletion.count == 1 ? "“\(first.title)”" : tr("\(deletion.count) itens", "\(deletion.count) items")
                ConfirmAction(title: tr("Excluir \(subject)?", "Delete \(subject)?"),
                              message: tr("Os arquivos vão para a lixeira local do SharingMD. A próxima sincronização pelo Git também os removerá dos outros dispositivos.",
                                          "Files move to the local SharingMD trash. The next Git sync will also remove them from other devices."),
                              button: tr("Mover para a lixeira", "Move to trash"),
                              items: deletion.count > 1 ? deletion : [],
                              onCancel: { deletion = [] }, onConfirm: { remove(deletion) })
            }
        }
        .task(id: Query(kind: kind, text: filter, revision: revision)) {
            guard initialized else { return }
            let matches = filter.isEmpty ? category : await index.search(filter, kind: kind)
            guard !Task.isCancelled else { return }
            hits = matches
            if (!filter.isEmpty && filter != lastQuery) || !matches.contains(where: { $0.id == selection }) {
                selection = matches.first?.id
            }
            lastQuery = filter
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

    private func navigate(to destination: Page, id: String? = nil) {
        guard (destination != page || id != nil) && !working else { return }
        if hasChanges {
            pending = Target(page: destination, id: id)
            return
        }
        marked.removeAll()
        warning = nil
        selecting = false
        if page == .installed { requestedDevice = "" }
        page = destination
        if case .library(let category) = destination {
            if category != kind || id != nil {
                kind = category
                filter = ""
                selection = id ?? index.grouped[category]?.first?.id
            }
        }
    }

    private func remove(_ targets: [Item]) {
        deletion = []
        importing = true
        Task {
            do {
                try await library.perform { try $0.remove(targets) }
                marked.removeAll()
                selecting = false
                receipt = tr("Arquivos movidos para a lixeira local", "Moved to local trash")
                scheduleSync()
            } catch { problem = error.localizedDescription }
            importing = false
            refresh()
        }
    }

    private func didSave(_ id: String) {
        filter = ""
        focusAfterRefresh = id
        scheduleSync()
    }

    private var columns: some View {
        HStack(spacing: 0) {
            if sidebarVisible {
                Sidebar(library: library, page: page, grouped: index.grouped, syncing: syncing, syncIssue: syncIssue,
                        editing: hasChanges || importing || panel != nil, appearance: $appearance,
                        navigate: { navigate(to: $0) }, search: { searching = true })
                    .frame(width: 216)
                    .background(Color.well)
                    .disabled(working)
                Divider()
            }
            GeometryReader { available in
                workspace(width: available.size.width)
                    .frame(width: available.size.width, height: available.size.height)
                    .keyframeAnimator(initialValue: 1.0, trigger: page) { content, opacity in
                        content.opacity(opacity)
                    } keyframes: { _ in
                        MoveKeyframe(reduced ? 1.0 : 0.75)
                        CubicKeyframe(1.0, duration: 0.16)
                    }
            }
            .background(Color.surface)
        }
        .navigationTitle(page.title)
        .toolbar {
            ToolbarItem(placement: .navigation) {
                Button(tr("Barra lateral", "Sidebar"), systemImage: "sidebar.left") {
                    sidebarVisible.toggle()
                }.keyboardShortcut("s", modifiers: [.command, .control])
                    .help(tr("Mostrar ou ocultar a barra lateral", "Show or hide sidebar"))
            }
        }
        .background {
            if !sidebarVisible {
                Button(tr("Buscar", "Search")) { searching = true }.keyboardShortcut("k").hidden()
            }
        }
        .disabled(importing)
        .overlay(alignment: .bottom) {
            if importing {
                HStack(spacing: 12) {
                    BusyMark()
                    Text(tr("Atualizando a biblioteca…", "Updating library…")).fontWeight(.medium)
                }.padding(16).raisedSurface().padding(.bottom, 18)
            } else if let problem, problem != loadError || !showsLoadErrorInline {
                Notice(text: problem, retry: problem == loadError ? { self.problem = nil; refresh() } : nil,
                       close: { self.problem = nil })
                    .background(Color.surface, in: RoundedRectangle(cornerRadius: 11))
                    .shadow(color: .black.opacity(0.09), radius: 12, y: 4)
                    .frame(maxWidth: 536, maxHeight: 120, alignment: .bottom).padding(18)
            } else if let warning {
                Notice(text: warning, tone: .warning, close: { self.warning = nil })
                    .background(Color.surface, in: RoundedRectangle(cornerRadius: 11))
                    .frame(maxWidth: 536, maxHeight: 110, alignment: .bottom).padding(18)
            } else if let receipt, panel == nil {
                HStack(spacing: 9) {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.connected)
                    Text(receipt).fontWeight(.medium)
                    Button { self.receipt = nil } label: {
                        Image(systemName: "xmark").font(.caption).frame(width: 22, height: 22)
                    }.buttonStyle(.plain).accessibilityLabel(tr("Fechar", "Dismiss"))
                }
                .padding(.horizontal, 14).padding(.vertical, 10)
                .foregroundStyle(Color.ink).raisedSurface(radius: 22)
                .shadow(color: .black.opacity(0.1), radius: 10, y: 4).padding(.bottom, 18)
                .task(id: receipt) {
                    do { try await Task.sleep(for: .seconds(3)) } catch { return }
                    self.receipt = nil
                }
            }
        }
        .sheet(isPresented: Binding(get: { pending != nil }, set: { if !$0 { pending = nil } })) {
            ConfirmAction(title: tr("Descartar alterações de acesso?", "Discard access changes?"),
                          message: tr("As alterações ainda não foram aplicadas ao agente.", "Changes haven’t been applied to the agent yet."),
                          button: tr("Descartar e sair", "Discard and leave"), cancel: tr("Continuar editando", "Keep editing"),
                          onCancel: { pending = nil }, onConfirm: {
                guard let target = pending else { return }
                pending = nil
                hasChanges = false
                navigate(to: target.page, id: target.id)
            })
        }
    }

    @ViewBuilder private func workspace(width: CGFloat) -> some View {
        if case .library = page {
            let range: ClosedRange<CGFloat> = 272...max(272, min(410, width - 391))
            HStack(spacing: 0) {
                list.frame(width: min(range.upperBound, max(range.lowerBound, browserWidth)))
                    .disabled(working)
                ColumnDivider(width: $browserWidth, range: range)
                detail.frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else if page == .graph {
            MemoryGraphView(items: items, loading: loading, open: { id in
                navigate(to: .library(.memories))
                filter = ""
                selection = Kind.memories.rawValue + "/" + id
            }, create: { panel = .editor(Draft(.memories)) }, refresh: { refresh() })
        } else {
            integration
                .frame(maxWidth: 1040, maxHeight: .infinity, alignment: .topLeading)
                .padding(.horizontal, width < 810 ? 20 : 30).padding(.vertical, 22)
                .foregroundStyle(Color.ink)
        }
    }

    @ViewBuilder private var integration: some View {
        switch page {
        case .library, .graph: EmptyView()
        case .usage:
            UsageView(library: library, items: items, cache: usageCache, setup: { navigate(to: .agents) },
                      open: { navigate(to: .library($0.kind), id: $0.id) })
        case .status:
            StatusView(library: library, items: index.grouped[.mcps] ?? [], checks: checks,
                       libraryIssue: loadError, syncIssue: syncIssue, revision: revision,
                       refreshing: loading, refresh: { refresh() }, open: { target in
                navigate(to: .library(.mcps), id: target.id)
            }, configure: { agent in
                requestedAgent = AccessTarget(agent: agent)
                navigate(to: .agents)
            }, devices: { id in
                requestedDevice = id
                navigate(to: .installed)
            }, sync: { navigate(to: .sync) })
        case .installed:
            InstalledView(library: library, working: $working, checks: checks, selected: $requestedDevice) { agent in
                requestedAgent = AccessTarget(agent: agent)
                navigate(to: .agents)
            }
        case .agents:
            AgentView(library: library, catalog: index.grouped, connections: { navigate(to: .status) },
                      busy: $working, hasChanges: $hasChanges, requestedAgent: $requestedAgent)
        case .sync:
            SyncView(library: library, lastChecked: lastChecked, issue: syncIssue, checks: checks, busy: $working) {
                syncIssue = nil
                lastChecked = Date()
                nextSync = Date().addingTimeInterval(60)
                refresh()
            }
        }
    }

    private var list: some View {
        LibraryBrowser(kind: kind, items: visible, loading: loading, initialized: initialized,
                       unavailable: loadError != nil && self.items.isEmpty,
                       selection: $selection, filter: $filter, selecting: $selecting, marked: $marked,
                       add: add, edit: { panel = .editor(Draft($0)) }, create: { panel = .editor(Draft($0)) },
                       importFile: importFile, importMemories: { panel = .memoryImport }, refresh: { refresh() },
                       reveal: reveal, trash: { deletion = [$0] }, trashMarked: {
            deletion = category.filter { marked.contains($0.id) }
        })
    }

    @ViewBuilder private var detail: some View {
        if let item = selected {
            DocumentView(item: item, items: items, navigate: { target in
                filter = ""
                selection = target.id
            }, edit: { panel = .editor(Draft(item)) },
                         reveal: { reveal(item) }, delete: { deletion = [item] },
                         library: library, revision: revision, checks: checks, working: $working, configure: { agent in
                requestedAgent = AccessTarget(agent: agent, item: item)
                navigate(to: .agents)
            })
                .id(item.id + item.version)
        } else if !initialized || (loading && items.isEmpty) {
            LoadingRows(label: tr("Abrindo a biblioteca…", "Opening library…")).padding(26)
        } else if let loadError, items.isEmpty {
            VStack(spacing: 18) {
                EmptyState(symbol: "folder.badge.questionmark", title: tr("Biblioteca indisponível", "Library unavailable"),
                           detail: loadError)
                Button(tr("Tentar de novo", "Try again")) { refresh() }.primaryActionStyle()
            }.padding(22)
        } else if visible.isEmpty && filter.isEmpty {
            VStack(spacing: 16) {
                EmptyState(symbol: kind.symbol, title: kind.title, detail: emptyMessage)
                HStack(spacing: 10) {
                    Button(action: add) { Label(kind.addTitle, systemImage: "plus") }.primaryActionStyle()
                    Button(tr("Importar", "Import"), systemImage: "square.and.arrow.down") {
                        if kind == .memories { panel = .memoryImport } else { importFile() }
                    }.buttonStyle(ActionStyle()).disabled(loading)
                }
                if kind != .memories {
                    Button(tr("Criar manualmente", "Create manually")) { panel = .editor(Draft(kind)) }
                        .buttonStyle(ActionStyle(.quiet))
                }
                Button(tr("Configurar Claude Code e Codex", "Set up Claude Code and Codex")) { navigate(to: .agents) }
                    .buttonStyle(ActionStyle(.quiet))
            }.padding(24).foregroundStyle(Color.ink)
        } else if visible.isEmpty {
            VStack(spacing: 12) {
                EmptyState(symbol: "magnifyingglass", title: tr("Nenhum resultado", "No matches"),
                           detail: tr("Tente outro nome ou trecho do texto.", "Try another name or phrase from the file."))
                Button(tr("Limpar busca", "Clear search")) { filter = "" }.buttonStyle(ActionStyle())
            }.padding(24)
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
        if let importedID { focusAfterRefresh = importedID }
        guard !loading && !importing else { refreshPending = true; return }
        loading = true
        Task {
            repeat {
                refreshPending = false
                do {
                    let snapshot = try await library.perform { LibrarySearch(try $0.items()) }
                    if !marked.isEmpty {
                        let versions = Dictionary(uniqueKeysWithValues: category.filter { marked.contains($0.id) }.map { ($0.id, $0.version) })
                        let unchanged = (snapshot.grouped[kind] ?? []).filter { versions[$0.id] == $0.version }
                        if unchanged.count != marked.count {
                            marked = Set(unchanged.map(\.id))
                            warning = tr("Alguns itens mudaram em outra sessão. Revise a seleção antes de excluir.",
                                         "Some items changed in another session. Review your selection before deleting.")
                        }
                    }
                    index = snapshot
                    if problem == loadError { problem = nil }
                    loadError = nil
                    if let id = focusAfterRefresh, id.hasPrefix(kind.rawValue + "/") {
                        filter = ""
                        selection = id
                    }
                    focusAfterRefresh = nil
                    if filter.isEmpty, selected == nil { selection = category.first?.id }
                } catch {
                    loadError = error.localizedDescription
                    problem = loadError
                }
                initialized = true
            } while refreshPending
            loading = false
            revision += 1
        }
    }

    private func importFile() {
        guard !importing && !loading else { return }
        let picker = NSOpenPanel()
        picker.canChooseDirectories = kind == .skills
        picker.canChooseFiles = kind != .skills
        picker.allowsMultipleSelection = kind == .skills
        picker.prompt = tr("Importar", "Import")
        picker.message = kind == .skills ? tr("Selecione uma ou mais pastas com SKILL.md. Verifique scripts e segredos antes de copiar.", "Select one or more folders containing SKILL.md. Check for scripts and secrets before copying.") : tr("Confira o conteúdo antes de salvar.", "Review the contents before saving.")
        if kind != .skills { picker.allowedContentTypes = kind == .mcps ? [.json] : [UTType(filenameExtension: "md") ?? .plainText, .plainText] }
        guard picker.runModal() == .OK, let url = picker.url else { return }
        let destination = kind, store = library, sources = picker.urls
        importing = true
        Task {
            do {
                if destination == .skills {
                    let names = try await store.perform { try $0.importSkills(sources) }
                    receipt = names.count == 1 ? tr("Skill importada", "Skill imported")
                        : tr("\(names.count) skills importadas", "Imported \(names.count) skills")
                    importing = false
                    scheduleSync()
                    refresh(selecting: names.first.map { "skills/" + $0 })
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
