import AppKit
import SwiftUI
import SharingCore

struct AccessTarget {
    let agent: Agent
    var item: Item?
}

enum AccessSection: CaseIterable {
    case connection, mcps, skills, activity

    var title: String {
        switch self {
        case .connection: tr("Conexão", "Connection")
        case .mcps: "MCPs"
        case .skills: "Skills"
        case .activity: tr("Atividade", "Activity")
        }
    }
}

struct AgentSettings: View {
    let library: Library
    let items: [Item]
    @Binding var draft: AccessDraft
    @Binding var gatewayCLI: String
    @Binding var section: AccessSection
    @Binding var filter: String
    @FocusState private var focused: Bool

    var body: some View {
        ChoiceBar(values: AccessSection.allCases, selection: $section) { tab in
            HStack(spacing: 6) {
                Text(tab.title)
                if tab == .skills || tab == .mcps {
                    let skills = tab == .skills
                    let available = items.filter { $0.kind == (skills ? .skills : .mcps) }
                    let disabled = Set(skills ? draft.settings.disabledSkills : draft.settings.disabledServers)
                    let count = available.filter { !disabled.contains($0.name) }.count
                    Text("\(count)/\(available.count)").monospacedDigit().font(.callout).foregroundStyle(Color.muted)
                }
            }
        }
        .onChange(of: section) { filter = "" }

        switch section {
        case .activity:
            ActivityView(library: library, agent: draft.agent, servers: items.filter { $0.kind == .mcps })
        case .connection:
            ScrollView { connection.padding(.horizontal, 2).padding(.bottom, 12) }
        case .skills:
            resources(.skills, disabled: $draft.settings.disabledSkills)
        case .mcps:
            resources(.mcps, disabled: $draft.settings.disabledServers)
        }
    }

    private var connection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Toggle(isOn: $draft.settings.gateway) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(tr("Gateway local", "Local gateway")).font(.system(size: 16, weight: .semibold))
                    Text(draft.settings.gateway
                         ? tr("Um único MCP serve a biblioteca, compartilha logins e carrega as skills sob demanda.",
                              "One MCP serves the library, shares sign-ins and loads skills on demand.")
                         : tr("Conexão direta. O agente recebe cópias das skills e faz login em cada servidor.",
                              "Direct connection. The agent gets a copy of each skill and signs in to each server."))
                        .foregroundStyle(Color.muted).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                }
            }.toggleStyle(SwitchStyle())
            Divider()
            if draft.settings.gateway {
                cli
                Divider()
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(tr("Cache de leitura", "Read cache")).font(.headline)
                        Text(tr("Somente para leituras elegíveis.", "Only for eligible reads.")).foregroundStyle(Color.muted)
                    }
                    Spacer()
                    ChoiceBar(values: [0, 60, 300], selection: $draft.settings.cacheSeconds) {
                        Text($0 == 0 ? tr("Desligado", "Off") : "\($0 / 60) min")
                    }
                }
                Divider()
                ToolRules(server: "sharingmd", denied: $draft.settings.denied)
            }
            Text(tr("Use as abas MCPs e Skills para escolher o que liberar ao \(draft.agent.title) neste Mac. Recursos instalados pelo próprio agente continuam disponíveis.",
                    "Choose what \(draft.agent.title) can use on this Mac under MCPs and Skills. Resources installed by the agent remain available."))
                .font(.callout).lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var cli: some View {
        if let bundled = ManagedGateway.bundled, gatewayCLI == bundled.path {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Label(tr("CLI do app · ", "Bundled CLI · ") + bundled.cliVersion + " · Node.js " + bundled.nodeVersion,
                          systemImage: "shippingbox").font(.headline)
                    Spacer()
                    Button(tr("Escolher outra CLI", "Choose another CLI"), action: chooseCLI).buttonStyle(ActionStyle())
                }
                Text(tr("Ao revisar, o app instala uma cópia privada do Node.js se necessário. A CLI e o Node.js são atualizados com o app.",
                        "Reviewing installs a private copy of Node.js if needed. The CLI and Node.js update with the app."))
                    .foregroundStyle(Color.muted).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
            }
        } else {
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text(tr("CLI externa", "External CLI")).font(.headline)
                    Text(tr("Requer Node.js neste Mac", "Requires Node.js on this Mac")).foregroundStyle(Color.muted)
                    Spacer()
                    if let bundled = ManagedGateway.bundled {
                        Button(tr("Usar CLI do app", "Use bundled CLI")) { gatewayCLI = bundled.path }
                            .buttonStyle(ActionStyle(.quiet, compact: true))
                    }
                }
                HStack {
                    TextField("/opt/homebrew/bin/sharingmd", text: $gatewayCLI)
                        .font(.body.monospaced()).focused($focused).fieldSurface(focused: focused)
                        .autocorrectionDisabled().accessibilityLabel(tr("Caminho absoluto da CLI", "Absolute CLI path"))
                    Button(tr("Escolher", "Browse"), systemImage: "folder", action: chooseCLI).buttonStyle(ActionStyle())
                }
            }
        }
    }

    @ViewBuilder private func resources(_ kind: Kind, disabled: Binding<[String]>) -> some View {
        let options = items.filter { $0.kind == kind }
        let ids = Set(options.map(\.name))
        // Retain exclusions for resources that are temporarily absent from this Mac.
        let selection = Binding<Set<String>>(get: { ids.subtracting(disabled.wrappedValue) }, set: { allowed in
            disabled.wrappedValue = Set(disabled.wrappedValue).subtracting(ids).union(ids.subtracting(allowed)).sorted()
        })
        let matches = options.filter { filter.isEmpty || ($0.name + " " + $0.summary).localizedStandardContains(filter) }
        if options.isEmpty {
            EmptyState(symbol: kind.symbol, title: tr("Biblioteca vazia", "Nothing in the library yet"),
                       detail: tr("Adicione itens em \(kind.title) para liberar o acesso.", "Add items under \(kind.title) to grant access."))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            VStack(spacing: 8) {
                HStack(spacing: 14) {
                    SearchBox(placeholder: kind == .skills ? tr("Buscar skills", "Search skills") : tr("Buscar MCPs", "Search MCPs"),
                              text: $filter)
                    SelectVisible(ids: Set(matches.map(\.name)), selection: selection, filtered: !filter.isEmpty)
                }
                HStack {
                    Text(tr("Disponíveis para \(draft.agent.title) após aplicar", "Available to \(draft.agent.title) after applying"))
                    Spacer()
                    Text(tr("\(selection.wrappedValue.count) de \(ids.count)", "\(selection.wrappedValue.count) of \(ids.count)"))
                        .monospacedDigit()
                }.font(.callout).foregroundStyle(Color.muted).padding(.vertical, 3)
                Divider()
                if matches.isEmpty {
                    EmptyState(symbol: "magnifyingglass", title: tr("Nenhum resultado", "No results"),
                               detail: tr("Confira o nome ou limpe a busca.", "Check the name or clear the search."))
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            ForEach(matches) { item in
                                let checked = selection.wrappedValue.contains(item.name)
                                VStack(alignment: .leading, spacing: 5) {
                                    Button {
                                        if checked { selection.wrappedValue.remove(item.name) }
                                        else { selection.wrappedValue.insert(item.name) }
                                    } label: {
                                        HStack(spacing: 12) {
                                            CheckBox(checked: checked)
                                            ProviderIcon(item: item, size: 34)
                                            VStack(alignment: .leading, spacing: 4) {
                                                Text(verbatim: item.title).fontWeight(.semibold).lineLimit(1)
                                                Text(verbatim: item.summary).lineLimit(1).foregroundStyle(Color.muted)
                                            }
                                            Spacer(minLength: 2)
                                        }
                                        .padding(.horizontal, 8).padding(.vertical, 10).contentShape(Rectangle())
                                    }
                                    .buttonStyle(SidebarStyle(selected: false)).help(item.summary)
                                    .accessibilityAddTraits(checked ? .isSelected : [])
                                    if checked && kind == .mcps && draft.settings.gateway {
                                        ToolRules(server: item.name, denied: $draft.settings.denied)
                                            .padding(.leading, 78).padding(.bottom, 10)
                                    }
                                }
                                Divider().padding(.leading, 78)
                            }
                        }.padding(.trailing, 4)
                    }.id(kind)
                }
            }
        }
    }

    private func chooseCLI() {
        let picker = NSOpenPanel()
        picker.resolvesAliases = false
        picker.prompt = tr("Escolher", "Choose")
        picker.message = tr("Selecione o executável sharingmd instalado neste Mac.", "Select the sharingmd executable installed on this Mac.")
        if picker.runModal() == .OK, let path = picker.url?.path { gatewayCLI = path }
    }
}

private struct ToolRules: View {
    let server: String
    @Binding var denied: [String: [String]]
    @State private var name = ""
    @State private var expanded = false
    @FocusState private var focused: Bool

    var body: some View {
        let rules = denied[server] ?? []
        let valid = AgentAccess.validTool(name) && !rules.contains(name)
        VStack(alignment: .leading, spacing: 7) {
            Button { expanded.toggle() } label: {
                HStack(spacing: 8) {
                    Image(systemName: "chevron.right").font(.caption.bold()).rotationEffect(.degrees(expanded ? 90 : 0))
                    Text(tr("Ferramentas bloqueadas", "Blocked tools"))
                    Badge("\(rules.count)", rules.isEmpty ? .neutral : .warning)
                }.foregroundStyle(Color.muted).frame(minHeight: 26).contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityValue(expanded ? tr("Aberto", "Expanded") : tr("Fechado", "Collapsed"))
            if expanded {
                ForEach(Set(rules).sorted(), id: \.self) { tool in
                    HStack {
                        Text(verbatim: tool).font(.body.monospaced())
                        Spacer()
                        Button(tr("Permitir", "Allow")) {
                            denied[server]?.removeAll { $0 == tool }
                            if denied[server]?.isEmpty == true { denied.removeValue(forKey: server) }
                        }.buttonStyle(ActionStyle(.secondary, compact: true))
                    }
                }
                HStack {
                    TextField(tr("Nome exato da ferramenta", "Exact tool name"), text: $name)
                        .autocorrectionDisabled().focused($focused).fieldSurface(focused: focused)
                        .onSubmit { if valid { block() } }
                    Button(tr("Bloquear", "Block"), action: block).buttonStyle(ActionStyle(.remove)).disabled(!valid)
                }
                Text(server == "sharingmd" ? "search_memories, search_skills, read_skill, read_memory, save_memory" : tr("Use o nome original exibido em Atividade.", "Use the original name shown in Activity."))
                    .font(.callout).foregroundStyle(Color.muted)
            }
        }
    }

    private func block() {
        denied[server, default: []].append(name)
        name = ""
    }
}
