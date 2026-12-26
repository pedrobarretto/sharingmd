import SwiftUI
import SharingCore

struct AgentView: View {
    let library: Library
    var catalog: [Kind: [Item]]?
    var connections: (() -> Void)?
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var review: AgentPlan?
    @State private var editing: AccessDraft?
    @State private var items: [Item] = []
    @State private var gatewayCLI = ""
    @State private var section = AccessSection.connection
    @State private var filter = ""
    @State private var records: [AgentRecord]?
    @State private var preparing = false
    @State private var message: String?
    @State private var problem: String?
    @Binding var busy: Bool
    @Binding var hasChanges: Bool
    @Binding var requestedAgent: AccessTarget?
    @State private var discard = false
    @State private var originalSettings = AgentAccess()
    @State private var originalCLI = ""

    private var helper: URL {
        Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/SharingMCP")
    }

    private var modified: Bool {
        guard let editing else { return false }
        return editing.settings != originalSettings || gatewayCLI != originalCLI
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if let review {
                HStack(spacing: 12) {
                    ProviderIcon(agent: review.agent, size: 32)
                    Text(review.agent.title).font(.title2.weight(.semibold))
                    Spacer()
                    Button(tr("Voltar", "Back")) {
                        self.review = nil
                        problem = nil
                    }
                    .buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                    if review.disconnect {
                        Button(tr("Confirmar desconexão", "Confirm disconnection"), role: .destructive) { apply(review) }
                            .buttonStyle(ActionStyle(.destructive))
                            .disabled(review.paths.isEmpty)
                    } else {
                        Button(tr("Aplicar alterações", "Apply changes")) { apply(review) }
                            .primaryActionStyle().disabled(review.paths.isEmpty)
                    }
                }
                AgentReview(plan: review, library: library)
            } else if let draft = Binding($editing) {
                HStack(spacing: 12) {
                    Button(tr("Agentes", "Agents"), systemImage: "chevron.left") {
                        if modified { discard = true } else { closeSettings() }
                    }
                    .buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                    ProviderIcon(agent: draft.wrappedValue.agent, size: 30)
                    Text(draft.wrappedValue.agent.title).font(.title2.weight(.semibold))
                    Spacer()
                    if section != .activity {
                        Button(tr("Revisar alterações", "Review changes")) { preview(draft.wrappedValue.agent, disconnect: false) }
                            .primaryActionStyle()
                    }
                }
                AgentSettings(library: library, items: items, draft: draft,
                              gatewayCLI: $gatewayCLI, section: $section, filter: $filter)
            } else {
                agents
            }
            if busy {
                HStack(spacing: 8) {
                    BusyMark()
                    Text(preparing ? tr("Preparando a CLI e o Node.js…", "Preparing the CLI and Node.js…") :
                        tr("Lendo e conferindo as configurações…", "Checking the configuration…")).foregroundStyle(Color.muted)
                }
            }
            if let message { Notice(text: message, success: true, close: { self.message = nil }) }
            if let problem { Notice(text: problem, close: { self.problem = nil }) }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.18), value: review?.id)
        .animation(reduced ? nil : .easeOut(duration: 0.18), value: editing?.agent)
        .disabled(busy)
        .onChange(of: modified) { hasChanges = modified }
        .onAppear {
            if let requestedAgent {
                configure(requestedAgent.agent, item: requestedAgent.item)
                self.requestedAgent = nil
            }
        }
        .sheet(isPresented: $discard) {
            ConfirmAction(title: tr("Descartar alterações de acesso?", "Discard changes to access?"),
                          message: tr("As permissões aplicadas vão continuar como estão.", "Your applied permissions will stay as they are."),
                          button: tr("Descartar", "Discard"), cancel: tr("Continuar editando", "Keep editing"),
                          onCancel: { discard = false }, onConfirm: { discard = false; closeSettings() })
        }
    }

    private func closeSettings() {
        editing = nil
        problem = nil
    }

    private var agents: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text(tr("Acesso neste Mac", "Access on this Mac")).font(.system(size: 23, weight: .semibold)).tracking(-0.6)
                    Spacer()
                    if let connections {
                        Button(tr("Ver conexões", "View connections"), systemImage: "waveform.path.ecg", action: connections)
                            .buttonStyle(ActionStyle())
                    }
                }
                Text(tr("Escolha as skills e os servidores de cada agente. Você confere os arquivos antes de aplicar.",
                        "Choose skills and servers for each agent. Review the files before applying changes."))
                    .lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                if let records {
                    ForEach(Agent.allCases) { agent in
                        let record = records.first { $0.agent == agent }
                        Divider()
                        HStack(spacing: 14) {
                            ProviderIcon(agent: agent, size: 44)
                            VStack(alignment: .leading, spacing: 6) {
                                Text(agent.title).font(.system(size: 16, weight: .semibold))
                                if let record {
                                    Text(record.gateway ? tr("Gateway local", "Local gateway") : tr("Conexão direta", "Direct connection"))
                                        .foregroundStyle(Color.muted)
                                } else {
                                    Text(tr("Acesso não configurado", "Access not configured")).foregroundStyle(Color.muted)
                                }
                            }
                            Spacer(minLength: 4)
                            if record != nil {
                                Button(tr("Atividade", "Activity"), systemImage: "clock.arrow.circlepath") {
                                    configure(agent, section: .activity)
                                }.buttonStyle(ActionStyle(.quiet))
                                Button(tr("Acesso", "Access"), systemImage: "slider.horizontal.3") { configure(agent) }
                                    .buttonStyle(ActionStyle())
                                PillMenu(title: tr("Mais ações para ", "More actions for ") + agent.title,
                                         symbol: "ellipsis", iconOnly: true) {
                                    Button(tr("Revisar desconexão…", "Review disconnection…"), systemImage: "person.crop.circle.badge.minus", role: .destructive) {
                                        preview(agent, disconnect: true)
                                    }
                                }
                            } else {
                                Button(tr("Configurar acesso", "Set up access")) { configure(agent) }.primaryActionStyle()
                            }
                        }.padding(.top, 7)
                        if let record {
                            VStack(spacing: 2) {
                                applied(record, kind: .mcps)
                                applied(record, kind: .skills)
                            }.padding(.leading, 47)
                        }
                    }
                    Divider()
                    HStack(alignment: .top, spacing: 9) {
                        Image(systemName: "info.circle")
                        Text(tr("Estes são os acessos aplicados pelo SharingMD. Abra Conexões para verificar os serviços.",
                                "These are the permissions SharingMD applied. Open Connections to check the services."))
                            .fixedSize(horizontal: false, vertical: true)
                    }.font(.callout).foregroundStyle(Color.muted)
                } else if problem == nil {
                    LoadingRows(label: tr("Lendo permissões…", "Reading permissions…"), count: 2)
                }
            }.padding(.horizontal, 2)
        }.task {
            do { records = try await library.perform { try $0.agentRecords() } }
            catch is CancellationError { }
            catch { problem = error.localizedDescription }
        }
    }

    private func applied(_ record: AgentRecord, kind: Kind) -> some View {
        let skills = kind == .skills
        let names = skills ? record.skills.keys.sorted() : record.servers.sorted()
        let available = catalog?[kind] ?? []
        let pending = skills ? available.filter { !record.disabledSkills.contains($0.name) && record.skills[$0.name] != $0.version } : []
        let label = skills ? (names.count == 1 ? "1 skill" : "\(names.count) skills") : (names.count == 1 ? "1 MCP" : "\(names.count) MCPs")
        return Button { configure(record.agent, section: skills ? .skills : .mcps) } label: {
            HStack(spacing: 12) {
                Text(label).fontWeight(.medium).monospacedDigit().frame(width: 78, alignment: .leading)
                if !names.isEmpty {
                    HStack(spacing: -5) {
                        ForEach(Array(names.prefix(5)), id: \.self) { name in
                            if let item = available.first(where: { $0.name == name }) {
                                ProviderIcon(item: item, size: 23)
                            } else {
                                ProviderIcon(skills ? Provider.skill(name) : nil, size: 23, fallback: name)
                            }
                        }
                    }
                    Text(verbatim: names.joined(separator: ", ")).foregroundStyle(Color.muted)
                        .lineLimit(1).truncationMode(.tail)
                } else {
                    Text(tr("Nenhum acesso aplicado", "No access applied")).foregroundStyle(Color.muted)
                }
                Spacer(minLength: 0)
                if !pending.isEmpty {
                    Badge(pending.count == 1 ? tr("1 pendente", "1 pending") : tr("\(pending.count) pendentes", "\(pending.count) pending"), .warning)
                        .fixedSize()
                        .help(pending.map(\.name).joined(separator: ", "))
                }
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(Color.muted)
            }
            .frame(height: 38).padding(.horizontal, 11).contentShape(Rectangle())
        }.buttonStyle(SidebarStyle(selected: false))
        .help(tr("Revisar ", "Review ") + kind.title + " · " + record.agent.title)
    }

    private func configure(_ agent: Agent, item: Item? = nil, section requested: AccessSection = .connection) {
        busy = true
        message = nil
        problem = nil
        let store = library
        Task {
            defer { busy = false }
            do {
                let (settings, catalog) = try await store.perform { store in
                    try (store.access(agent, suggestGateway: true), store.items([.skills, .mcps]))
                }
                items = catalog.sorted { $0.name < $1.name }
                gatewayCLI = library.suggestedGatewayPath(agent)
                originalSettings = settings.settings
                originalCLI = gatewayCLI
                section = item?.kind == .skills ? .skills : item?.kind == .mcps ? .mcps : requested
                filter = item?.name ?? ""
                editing = settings
            } catch { problem = error.localizedDescription }
        }
    }

    private func apply(_ plan: AgentPlan) {
        busy = true
        problem = nil
        let store = library
        Task {
            defer { busy = false }
            do {
                try await store.perform { try $0.apply(plan) }
                if !plan.disconnect && plan.access.gateway {
                    UserDefaults.standard.set(plan.command, forKey: "gatewayCLI." + plan.agent.id)
                }
                records = nil
                editing = nil
                review = nil
                message = tr("Integração atualizada. Reinicie ", "Integration updated. Restart ") + plan.agent.title + "."
            } catch { problem = error.localizedDescription }
        }
    }

    private func preview(_ agent: Agent, disconnect: Bool) {
        busy = true
        message = nil
        problem = nil
        let store = library
        let executable = helper, draft = editing, cli = gatewayCLI
        Task {
            defer { busy = false }
            do {
                if !disconnect && (Bundle.main.bundlePath.hasPrefix("/Volumes/") || Bundle.main.bundlePath.contains("/AppTranslocation/")) {
                    throw Failure(tr("Mova o SharingMD para Aplicativos e abra-o de lá antes de conectar os agentes.", "Move SharingMD to Applications and open it from there before connecting agents."))
                }
                if !disconnect, draft?.settings.gateway == true,
                   let managed = ManagedGateway.bundled, managed.path == cli {
                    preparing = true
                    defer { preparing = false }
                    try await Task.detached { try managed.prepare() }.value
                }
                review = try await store.perform { store in
                    try store.plan(agent, helper: executable, disconnect: disconnect, draft: draft, gatewayCLI: cli)
                }
            } catch { problem = error.localizedDescription }
        }
    }
}
