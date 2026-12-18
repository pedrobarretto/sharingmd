import SwiftUI
import SharingCore

struct AgentView: View {
    let library: Library
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var review: AgentPlan?
    @State private var editing: AccessDraft?
    @State private var items: [Item] = []
    @State private var gatewayCLI = ""
    @State private var activity = false
    @State private var preparing = false
    @State private var message: String?
    @State private var problem: String?
    @Binding var busy: Bool
    @Binding var hasChanges: Bool
    @Binding var requestedAgent: Agent?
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
                    Button("Voltar") {
                        self.review = nil
                        problem = nil
                    }
                    .controlSize(.large).keyboardShortcut(.cancelAction)
                    if review.disconnect {
                        Button("Confirmar desconexão", role: .destructive) { apply(review) }
                            .buttonStyle(.borderedProminent).tint(.red).controlSize(.large)
                            .disabled(review.paths.isEmpty)
                    } else {
                        Button("Aplicar alterações") { apply(review) }
                            .primaryActionStyle().disabled(review.paths.isEmpty)
                    }
                }
                changes(review)
            } else if let draft = Binding($editing) {
                HStack(spacing: 12) {
                    Button("Agentes", systemImage: "chevron.left") {
                        if modified { discard = true } else { closeSettings() }
                    }
                    .controlSize(.large).keyboardShortcut(.cancelAction)
                    ProviderIcon(agent: draft.wrappedValue.agent, size: 30)
                    Text(draft.wrappedValue.agent.title).font(.title2.weight(.semibold))
                    Spacer()
                    if !activity {
                        Button("Revisar alterações…") { preview(draft.wrappedValue.agent, disconnect: false) }
                            .primaryActionStyle()
                    }
                }
                AgentSettings(library: library, items: items, draft: draft,
                              gatewayCLI: $gatewayCLI, activity: $activity)
            } else {
                agents
            }
            if busy {
                ProgressView(preparing ? "Preparando a CLI e o Node.js…" : "Atualizando integração…").controlSize(.small)
            }
            if let message { Notice(text: message, success: true) }
            if let problem { Notice(text: problem) }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.18), value: review?.id)
        .animation(reduced ? nil : .easeOut(duration: 0.18), value: editing?.agent)
        .disabled(busy)
        .onChange(of: modified) { hasChanges = modified }
        .onAppear {
            if let requestedAgent {
                configure(requestedAgent)
                self.requestedAgent = nil
            }
        }
        .confirmationDialog("Descartar alterações de acesso?", isPresented: $discard, titleVisibility: .visible) {
            Button("Descartar e voltar", role: .destructive, action: closeSettings)
            Button("Continuar editando", role: .cancel) {}
        }
    }

    private func closeSettings() {
        editing = nil
        problem = nil
    }

    private var agents: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Escolha o que cada agente pode usar neste Mac. Você revisa as alterações antes de aplicá-las.")
                .lineSpacing(3).foregroundStyle(Color.muted).padding(.bottom, 4)
            ForEach(Agent.allCases) { agent in
                let active = library.connected(agent)
                HStack(spacing: 14) {
                    ProviderIcon(agent: agent, size: 44)
                    VStack(alignment: .leading, spacing: 5) {
                        Text(agent.title).font(.headline)
                        Label(active ? "Conectado" : "Não conectado",
                              systemImage: active ? "checkmark.circle.fill" : "circle")
                            .font(.callout).foregroundStyle(active ? Color.connected : Color.muted)
                    }
                    Spacer()
                    if active {
                        Button("Atividade", systemImage: "waveform.path.ecg") { configure(agent, activity: true) }
                            .help("Ver chamadas do gateway de " + agent.title)
                        Button("Acesso", systemImage: "slider.horizontal.3") { configure(agent) }
                        Menu {
                            Button("Revisar desconexão…", systemImage: "person.crop.circle.badge.minus", role: .destructive) {
                                preview(agent, disconnect: true)
                            }
                        } label: { Label("Mais ações", systemImage: "ellipsis.circle") }
                        .labelStyle(.iconOnly).menuIndicator(.hidden).menuStyle(.borderlessButton).fixedSize()
                        .help("Mais ações de " + agent.title + ", incluindo desconectar")
                    } else {
                        Button("Configurar acesso…") { configure(agent) }.primaryActionStyle()
                    }
                }
                .controlSize(.large).padding(20).raisedSurface()
            }
        }
    }

    private func changes(_ plan: AgentPlan) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(plan.disconnect
                 ? "Desconectar este agente? Ao confirmar, o SharingMD remove apenas as integrações que gerencia. Sua biblioteca local será preservada."
                 : reviewTitle(plan))
                .lineSpacing(3)
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if !plan.disconnect {
                        Label(plan.access.gateway ? "Gateway local" : "Conexão direta", systemImage: "terminal").font(.headline)
                        Text(verbatim: plan.command).font(.body.monospaced())
                        if plan.access.gateway {
                            Text(plan.access.cacheSeconds == 0 ? "Cache desativado" : "Cache de leitura · \(plan.access.cacheSeconds) s")
                            ForEach(plan.access.denied.keys.sorted(), id: \.self) { server in
                                Text("Bloqueios em \(server) · " + (plan.access.denied[server] ?? []).joined(separator: ", "))
                            }
                        }
                        if !plan.preserved.isEmpty {
                            Text("Mantidos pelo agente, fora das regras do gateway · " + plan.preserved.joined(separator: ", "))
                                .foregroundStyle(Color.muted)
                        }
                        Divider()
                    }
                    Label("Arquivos a alterar", systemImage: "doc.on.doc").font(.headline)
                    Text(plan.paths.isEmpty ? "Nenhuma alteração." : plan.paths.joined(separator: "\n"))
                        .font(.system(.callout, design: .monospaced)).lineSpacing(4)
                    if !plan.servers.isEmpty {
                        Divider()
                        Label("Servidores adicionais", systemImage: "powerplug").font(.headline)
                        Text(plan.servers.joined(separator: "\n"))
                            .font(.system(.callout, design: .monospaced)).lineSpacing(4)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(16).textSelection(.enabled)
            }
            .raisedSurface()
            Text("O app cria backups antes de substituir arquivos. Reinicie o agente depois de aplicar.")
                .foregroundStyle(Color.muted).font(.callout)
        }
    }

    private func reviewTitle(_ plan: AgentPlan) -> String {
        if let prior = plan.previousGateway, prior != plan.access.gateway {
            return prior
                ? "Trocar o gateway pela conexão direta? Os bloqueios de ferramentas, o cache e o registro de chamadas deixarão de valer."
                : "Trocar a conexão direta pelo gateway? Os logins diretos ficam no agente. Autorize cada serviço uma vez em Servidores MCP para compartilhar o acesso."
        }
        return "Confira o executável, as skills e os servidores antes de autorizar o acesso."
    }

    private func configure(_ agent: Agent, activity showActivity: Bool = false) {
        busy = true
        message = nil
        problem = nil
        let store = library
        Task {
            defer { busy = false }
            do {
                let (settings, catalog) = try await Task.detached {
                    try (store.access(agent, suggestGateway: true), store.items([.skills, .mcps]))
                }.value
                items = catalog.sorted { $0.name < $1.name }
                gatewayCLI = library.suggestedGatewayPath(agent)
                originalSettings = settings.settings
                originalCLI = gatewayCLI
                activity = showActivity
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
                try await Task.detached { try store.apply(plan) }.value
                if !plan.disconnect && plan.access.gateway {
                    UserDefaults.standard.set(plan.command, forKey: "gatewayCLI." + plan.agent.id)
                }
                editing = nil
                review = nil
                message = "Integração atualizada. Reinicie " + plan.agent.title + "."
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
                    throw Failure("Mova o SharingMD para Aplicativos e abra-o de lá antes de conectar os agentes.")
                }
                if !disconnect, draft?.settings.gateway == true,
                   let managed = ManagedGateway.bundled, managed.path == cli {
                    preparing = true
                    defer { preparing = false }
                    try await Task.detached { try managed.prepare() }.value
                }
                review = try await Task.detached {
                    try store.plan(agent, helper: executable, disconnect: disconnect, draft: draft, gatewayCLI: cli)
                }.value
            } catch { problem = error.localizedDescription }
        }
    }
}

struct SyncView: View {
    let library: Library
    let lastChecked: Date?
    let issue: String?
    @AppStorage("automaticSync") private var automaticSync = false
    @State private var remote = ""
    @Binding var busy: Bool
    let didSync: () -> Void
    @State private var confirmation = false
    @State private var message: String?

    @State private var success = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text("Repositório Git").font(.title2.weight(.semibold))
                Text("Use um repositório privado exclusivo da biblioteca. Configure o mesmo endereço no Mac e no servidor.")
                    .lineSpacing(3)
                VStack(alignment: .leading, spacing: 10) {
                    Text("Repositório remoto").font(.headline)
                    TextField("usuario@servidor:sharingmd.git", text: $remote)
                        .font(.system(.body, design: .monospaced))
                        .accessibilityLabel("Repositório remoto")
                        .autocorrectionDisabled().textFieldStyle(.roundedBorder).controlSize(.large)
                        .onChange(of: remote) { message = nil }
                    Text("Requer Git e acesso já autorizado. Não inclua credenciais na URL.")
                        .foregroundStyle(Color.muted).font(.callout)
                }
                .padding(16).raisedSurface()
                VStack(alignment: .leading, spacing: 8) {
                    Toggle("Sincronizar automaticamente", isOn: $automaticSync)
                        .toggleStyle(.switch).font(.headline)
                    Text(automaticSync
                         ? "Após a primeira sincronização, o app aberto envia mudanças e verifica o remoto a cada minuto. Inclui exclusões."
                         : "Revise e confirme cada sincronização para enviar e receber mudanças, inclusive exclusões.")
                        .foregroundStyle(Color.muted).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                    if let lastChecked {
                        Text("Última verificação às \(lastChecked, format: .dateTime.hour().minute().second())")
                            .font(.callout).foregroundStyle(Color.connected)
                    }
                    Text("Revise novos servidores e skills em Agentes. Logins pareados são criptografados. Conexões diretas sem login são mescladas após verificar o gateway, com backup local.").font(.callout)
                }
                .padding(16).frame(maxWidth: .infinity, alignment: .leading).raisedSurface()
                if let message { Notice(text: message, success: success) }
                HStack(spacing: 10) {
                    if busy {
                        ProgressView().controlSize(.small)
                        Text("Sincronizando…").foregroundStyle(Color.muted)
                    }
                    Spacer()
                    Button("Revisar sincronização…") { confirmation = true }
                        .disabled(remote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        .primaryActionStyle()
                }
            }
            .padding(3)
            .disabled(busy)
        }
        .onAppear {
            do { remote = try library.remote(); message = issue } catch { message = error.localizedDescription }
        }
        .confirmationDialog("Enviar e receber memórias, skills e MCPs, incluindo exclusões?",
                            isPresented: $confirmation, titleVisibility: .visible) {
            Button("Sincronizar agora", action: sync)
            Button("Cancelar", role: .cancel) {}
        } message: { Text(remote) }
    }

    private func sync() {
        busy = true
        message = nil
        success = false
        let store = library, target = remote
        Task {
            defer { busy = false }
            do {
                try await Task.detached {
                    _ = try? store.reconcileLogins(renewOnly: true)
                    try store.sync(target)
                }.value
                didSync()
                let merged = try await Task.detached { try store.reconcileLogins() }.value
                success = true
                message = merged.isEmpty ? "Biblioteca sincronizada."
                    : "Conexões mescladas · " + merged.joined(separator: ", ") + ". Reinicie os agentes."
            } catch { message = error.localizedDescription }
        }
    }
}
