import SwiftUI
import AppKit
import UniformTypeIdentifiers
import SharingCore

@main
struct SharingMDApp: App {
    @StateObject private var updates = AppUpdates()
    @AppStorage("appearance") private var appearance = Appearance.light

    var body: some Scene {
        Window("SharingMD", id: "library") {
            LibraryView(appearance: $appearance)
                .environmentObject(updates)
                .frame(minWidth: 960, minHeight: 555)
                .tint(Color.actionInk)
                .preferredColorScheme(appearance.scheme)
                .environment(\.locale, Locale(identifier: "pt_BR"))
        }
        .defaultSize(width: 1180, height: 750)
        .windowToolbarStyle(.unified)
        .commands {
            CommandGroup(after: .appInfo) {
                if updates.isEnabled {
                    Button("Buscar atualizações…") { updates.check() }
                        .disabled(!updates.canCheck)
                    Toggle("Buscar atualizações automaticamente", isOn: Binding(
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
        case .memories: return "Nova memória"
        case .skills: return "Nova skill"
        case .mcps: return "Novo servidor MCP"
        }
    }
}

private enum Panel: Identifiable {
    case editor(Draft)
    case authentication
    case marketplace
    case agents
    case sync
    case usage
    var id: String {
        switch self {
        case .editor: return "editor"
        case .authentication: return "authentication"
        case .marketplace: return "marketplace"
        case .agents: return "agents"
        case .usage: return "usage"
        case .sync: return "sync"
        }
    }
}

struct LibraryView: View {
    @EnvironmentObject private var updates: AppUpdates
    @Binding var appearance: Appearance
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduced
    private let library = Library()
    @Environment(\.scenePhase) private var phase
    @State private var category: Kind? = .memories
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

    private var kind: Kind { category ?? .memories }
    private var visible: [Item] {
        items.filter {
            $0.kind == kind && (filter.isEmpty || [$0.name, $0.title, $0.body].contains { $0.localizedCaseInsensitiveContains(filter) })
        }
    }
    private var selected: Item? { visible.first { $0.id == selection } }

    var body: some View {
        columns
        .task {
            while !Task.isCancelled {
                if automaticSync && !loading && !importing && panel == nil && deletion == nil && Date() >= nextSync {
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
                    category = item.kind
                    filter = ""
                    selection = item.id
                    scheduleSync()
                }
            case .authentication:
                AuthenticationView(library: library, servers: items.filter { $0.oauthEndpoint != nil })
            case .marketplace:
                Marketplace(library: library, kind: kind, installed: Set(items.filter { $0.kind == kind }.map(\.name))) { id in
                    filter = ""
                    selection = id
                    scheduleSync()
                }
            case .agents: AgentView(library: library)
            case .usage: UsageView(library: library, items: items)
            case .sync:
                SyncView(library: library, lastChecked: lastChecked, issue: syncIssue) {
                    syncIssue = nil
                    lastChecked = Date()
                    nextSync = Date().addingTimeInterval(60)
                }
            }
        }
        .confirmationDialog("Mover para a lixeira local?", isPresented: Binding(
            get: { deletion != nil }, set: { if !$0 { deletion = nil } }
        ), titleVisibility: .visible, presenting: deletion) { item in
            Button("Mover para a lixeira", role: .destructive) {
                do { try library.remove(item); scheduleSync(); refresh() }
                catch { problem = error.localizedDescription }
            }
        } message: { item in
            Text("A exclusão de “\(item.title)” será enviada na próxima sincronização Git.")
        }
        .alert("Não foi possível concluir", isPresented: Binding(
            get: { problem != nil }, set: { if !$0 { problem = nil } }
        )) {
            Button("OK") { problem = nil }
        } message: { Text(problem ?? "") }
        .onChange(of: category) { _, value in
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

    private var columns: some View {
        NavigationSplitView {
            sidebar
                .navigationSplitViewColumnWidth(min: 212, ideal: 224, max: 290)
        } content: {
            list
                .navigationSplitViewColumnWidth(min: 230, ideal: 288, max: 400)
        } detail: {
            detail.frame(minWidth: 405, maxWidth: .infinity, maxHeight: .infinity)
                .background(Color.paper)
                .animation(.timingCurve(0.23, 1, 0.32, 1, duration: reduced ? 0.12 : 0.26), value: initialized)
        }
        .navigationSplitViewStyle(.balanced)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    ForEach(Kind.allCases) { value in
                        Button(value.action, systemImage: value.symbol) { panel = .editor(Draft(value)) }
                    }
                } label: { Label(kind.action, systemImage: "plus") }
                primaryAction: { add() }
                .keyboardShortcut("n")
                .help(kind.action + " (⌘N)")
            }
            ToolbarItemGroup {
                Button("Importar", systemImage: "square.and.arrow.down", action: importFile)
                    .keyboardShortcut("o").help("Importar (⌘O)").disabled(loading)
                Button("Atualizar", systemImage: "arrow.clockwise") { refresh() }
                    .keyboardShortcut("r").help("Atualizar biblioteca (⌘R)")
                Button("Sincronizar", systemImage: "arrow.triangle.2.circlepath") { panel = .sync }
                    .help("Sincronização por Git").disabled(syncing)
            }
        }
        .disabled(importing)
        .overlay {
            if importing {
                HStack(spacing: 12) {
                    ProgressView().controlSize(.small)
                    Text("Importando…").font(.headline)
                }
                .padding(18).raisedSurface()
            }
        }
    }

    private var sidebar: some View {
        List(selection: $category) {
            Section("Biblioteca") {
                ForEach(Kind.allCases) { value in
                    Label(value.title, systemImage: value.symbol)
                        .badge(items.filter { $0.kind == value }.count)
                        .padding(.vertical, 4)
                        .tag(value)
                }
            }
            Section("Integrações") {
                sidebarAction("Uso", symbol: "chart.bar", destination: .usage)
                sidebarAction("Logins MCP", symbol: "key", destination: .authentication)
                sidebarAction("Agentes", symbol: "person.2", destination: .agents)
                sidebarAction(syncing ? "Sincronizando…" : syncIssue == nil ? "Sincronização" : "Falha ao sincronizar",
                              symbol: syncIssue == nil ? "arrow.triangle.2.circlepath" : "exclamationmark.triangle", destination: .sync)
                    .disabled(syncing)
            }
        }
        .listStyle(.sidebar)
        .safeAreaInset(edge: .top) {
            HStack(spacing: 8) {
                BrandMark(size: 36)
                Text("SharingMD").font(.system(size: 17, weight: .semibold)).tracking(-0.45)
                Spacer()
            }
            .padding(.horizontal, 15).padding(.vertical, 12)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(alignment: .leading, spacing: 14) {
                if let version = updates.availableVersion {
                    Button { updates.check() } label: {
                        Label("Atualizar para \(version)", systemImage: "arrow.down.circle.fill")
                            .font(.callout.weight(.semibold))
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .disabled(!updates.canCheck || panel != nil || syncing || importing)
                    .help("Revisar a atualização do SharingMD antes de instalar")
                }
                Button { NSWorkspace.shared.open(library.root) } label: {
                    HStack {
                        Image(systemName: "folder").foregroundStyle(Color.actionInk)
                        Text("Biblioteca local")
                        Spacer()
                        Image(systemName: "arrow.up.right").font(.caption).foregroundStyle(.secondary)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("Mostrar no Finder — " + library.root.path)
                Divider()
                Picker("Aparência", selection: $appearance) {
                    ForEach(Appearance.allCases, id: \.self) { mode in Text(mode.title).tag(mode) }
                }
                .labelsHidden().pickerStyle(.segmented).controlSize(.small)
                .help("Aparência do SharingMD e do ícone no Dock")
            }
            .padding(16)
        }
    }

    private func sidebarAction(_ title: String, symbol: String, destination: Panel) -> some View {
        Button { panel = destination } label: {
            HStack {
                Label(title, systemImage: symbol)
                Spacer()
                Image(systemName: "chevron.right").font(.caption2.weight(.semibold)).foregroundStyle(.secondary)
            }
            .padding(.vertical, 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var list: some View {
        List(visible, selection: $selection) { item in
            VStack(alignment: .leading, spacing: 6) {
                Text(item.title).font(.system(size: 14, weight: .semibold)).lineLimit(1)
                Text(item.summary).font(.body).foregroundStyle(.secondary).lineSpacing(2).lineLimit(2)
                Text(item.modified, format: .dateTime.day().month(.abbreviated).hour().minute())
                    .font(.caption.monospacedDigit()).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 10).padding(.horizontal, 4)
            .contentShape(Rectangle())
            .contextMenu {
                Button("Editar", systemImage: "pencil") { panel = .editor(Draft(item)) }
                Button("Mostrar no Finder", systemImage: "folder") { reveal(item) }
                Divider()
                Button("Excluir…", systemImage: "trash", role: .destructive) { deletion = item }
            }
        }
        .listStyle(.inset)
        .scrollContentBackground(.hidden)
        .background(Color.surface)
        .safeAreaInset(edge: .bottom) {
            if kind != .memories {
                Button(action: add) {
                    Label(kind == .skills ? "Adicionar skills" : "Adicionar MCP", systemImage: "plus")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(ActionStyle(prominent: true)).padding(12)
            }
        }
        .navigationTitle(kind.title)
        .searchable(text: $filter, placement: .toolbar, prompt: "Buscar em " + kind.title)
        .overlay {
            if loading && items.isEmpty {
                ProgressView().controlSize(.small)
            } else if visible.isEmpty {
                Text(filter.isEmpty ? "Nenhum item" : "Nenhum resultado").foregroundStyle(Color.muted)
            }
        }
    }

    @ViewBuilder private var detail: some View {
        if let item = selected {
            DocumentView(item: item, items: items, navigate: { target in
                filter = ""
                selection = target.id
            }, edit: { panel = .editor(Draft(item)) },
                         reveal: { reveal(item) }, delete: { deletion = item }, authenticate: { panel = .authentication })
                .id(item.id)
        } else if !initialized || (loading && items.isEmpty) {
            Color.clear
        } else if visible.isEmpty && filter.isEmpty {
            VStack(spacing: 16) {
                BrandMark(size: 96)
                Text(kind.title).font(.system(size: 29, weight: .semibold, design: .serif))
                Text(emptyMessage)
                    .font(.system(size: 14)).lineSpacing(4).foregroundStyle(Color.muted)
                    .multilineTextAlignment(.center).frame(maxWidth: 340)
                HStack(spacing: 10) {
                    Button(action: add) { Label(kind.action, systemImage: "plus") }
                        .buttonStyle(ActionStyle(prominent: true))
                    if kind != .memories {
                        Button("Criar manualmente") { panel = .editor(Draft(kind)) }.buttonStyle(ActionStyle())
                    }
                    Button("Arquivo…", action: importFile).buttonStyle(ActionStyle()).disabled(loading)
                }
                .padding(.top, 6)
                Button("Conectar Claude Code e Codex") { panel = .agents }.buttonStyle(.link)
            }
            .padding(26).foregroundStyle(Color.ink)
            .transition(reduced ? .opacity : .opacity.combined(with: .offset(y: 8)))
        } else if visible.isEmpty {
            ContentUnavailableView {
                Label("Nenhum resultado", systemImage: "magnifyingglass")
            } description: {
                Text("Tente outro título, identificador ou trecho do texto.")
            } actions: {
                Button("Limpar busca") { filter = "" }.buttonStyle(ActionStyle())
            }
        } else {
            ContentUnavailableView("Selecione um item", systemImage: "sidebar.left")
        }
    }

    private var emptyMessage: String {
        switch kind {
        case .memories: return "Registre uma decisão ou preferência em Markdown para os agentes consultarem."
        case .skills: return "Escolha uma skill no catálogo ou importe várias de um repositório do GitHub."
        case .mcps: return "Explore o catálogo ou cole um comando, uma URL ou um repositório do GitHub."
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
                try store.syncIfNeeded()
            }.value
            syncIssue = nil
            if (try? store.remote().isEmpty) == false { lastChecked = Date() }
            if changed { refresh() }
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
        picker.prompt = "Importar"
        picker.message = kind == .skills ? "Selecione a pasta que contém SKILL.md. Verifique scripts e segredos antes de copiar." : "Confira o conteúdo antes de salvar."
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
