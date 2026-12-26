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
                    Button(tr("Voltar", "Back")) {
                        self.review = nil
                        problem = nil
                    }
                    .controlSize(.large).keyboardShortcut(.cancelAction)
                    if review.disconnect {
                        Button(tr("Confirmar desconexão", "Confirm disconnection"), role: .destructive) { apply(review) }
                            .buttonStyle(.borderedProminent).tint(.red).controlSize(.large)
                            .disabled(review.paths.isEmpty)
                    } else {
                        Button(tr("Aplicar alterações", "Apply changes")) { apply(review) }
                            .primaryActionStyle().disabled(review.paths.isEmpty)
                    }
                }
                changes(review)
            } else if let draft = Binding($editing) {
                HStack(spacing: 12) {
                    Button(tr("Agentes", "Agents"), systemImage: "chevron.left") {
                        if modified { discard = true } else { closeSettings() }
                    }
                    .controlSize(.large).keyboardShortcut(.cancelAction)
                    ProviderIcon(agent: draft.wrappedValue.agent, size: 30)
                    Text(draft.wrappedValue.agent.title).font(.title2.weight(.semibold))
                    Spacer()
                    if !activity {
                        Button(tr("Revisar alterações…", "Review changes…")) { preview(draft.wrappedValue.agent, disconnect: false) }
                            .primaryActionStyle()
                    }
                }
                AgentSettings(library: library, items: items, draft: draft,
                              gatewayCLI: $gatewayCLI, activity: $activity)
            } else {
                agents
            }
            if busy {
                ProgressView(preparing ? tr("Preparando a CLI e o Node.js…", "Preparing the CLI and Node.js…") : tr("Atualizando integração…", "Updating integration…")).controlSize(.small)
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
        .confirmationDialog(tr("Descartar alterações de acesso?", "Discard access changes?"), isPresented: $discard, titleVisibility: .visible) {
            Button(tr("Descartar e voltar", "Discard and go back"), role: .destructive, action: closeSettings)
            Button(tr("Continuar editando", "Keep editing"), role: .cancel) {}
        }
    }

    private func closeSettings() {
        editing = nil
        problem = nil
    }

    private var agents: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(tr("Escolha o que cada agente pode usar neste Mac. Você revisa as alterações antes de aplicá-las.", "Choose what each agent can use on this Mac. Review changes before applying them."))
                .lineSpacing(3).foregroundStyle(Color.muted).padding(.bottom, 4)
            ForEach(Agent.allCases) { agent in
                let active = library.connected(agent)
                HStack(spacing: 14) {
                    ProviderIcon(agent: agent, size: 44)
                    VStack(alignment: .leading, spacing: 5) {
                        Text(agent.title).font(.headline)
                        Label(active ? tr("Conectado", "Connected") : tr("Não conectado", "Not connected"),
                              systemImage: active ? "checkmark.circle.fill" : "circle")
                            .font(.callout).foregroundStyle(active ? Color.connected : Color.muted)
                    }
                    Spacer()
                    if active {
                        Button(tr("Atividade", "Activity"), systemImage: "waveform.path.ecg") { configure(agent, activity: true) }
                            .help(tr("Ver chamadas do gateway de ", "View gateway calls for ") + agent.title)
                        Button(tr("Acesso", "Access"), systemImage: "slider.horizontal.3") { configure(agent) }
                        Menu {
                            Button(tr("Revisar desconexão…", "Review disconnection…"), systemImage: "person.crop.circle.badge.minus", role: .destructive) {
                                preview(agent, disconnect: true)
                            }
                        } label: { Label(tr("Mais ações", "More actions"), systemImage: "ellipsis.circle") }
                        .labelStyle(.iconOnly).menuIndicator(.hidden).menuStyle(.borderlessButton).fixedSize()
                        .help(tr("Mais ações de ", "More actions for ") + agent.title + tr(", incluindo desconectar", ", including disconnect"))
                    } else {
                        Button(tr("Configurar acesso…", "Set up access…")) { configure(agent) }.primaryActionStyle()
                    }
                }
                .controlSize(.large).padding(20).raisedSurface()
            }
        }
    }

    private func changes(_ plan: AgentPlan) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(plan.disconnect
                 ? tr("Desconectar este agente? Ao confirmar, o SharingMD remove apenas as integrações que gerencia. Sua biblioteca local será preservada.", "Disconnect this agent? SharingMD will remove only the integrations it manages. Your local library will be preserved.")
                 : reviewTitle(plan))
                .lineSpacing(3)
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    if !plan.disconnect {
                        Label(plan.access.gateway ? tr("Gateway local", "Local gateway") : tr("Conexão direta", "Direct connection"), systemImage: "terminal").font(.headline)
                        Text(verbatim: plan.command).font(.body.monospaced())
                        if plan.access.gateway {
                            Text(plan.access.cacheSeconds == 0 ? tr("Cache desativado", "Cache off") : tr("Cache de leitura · \(plan.access.cacheSeconds) s", "Read cache · \(plan.access.cacheSeconds) s"))
                            ForEach(plan.access.denied.keys.sorted(), id: \.self) { server in
                                Text(tr("Bloqueios em \(server) · ", "Blocked on \(server) · ") + (plan.access.denied[server] ?? []).joined(separator: ", "))
                            }
                        }
                        if !plan.preserved.isEmpty {
                            Text(tr("Mantidos pelo agente, fora das regras do gateway · ", "Managed by the agent, outside gateway rules · ") + plan.preserved.joined(separator: ", "))
                                .foregroundStyle(Color.muted)
                        }
                        Divider()
                    }
                    Label(tr("Arquivos a alterar", "Files to change"), systemImage: "doc.on.doc").font(.headline)
                    Text(plan.paths.isEmpty ? tr("Nenhuma alteração.", "No changes.") : plan.paths.joined(separator: "\n"))
                        .font(.system(.callout, design: .monospaced)).lineSpacing(4)
                    if !plan.skills.isEmpty {
                        Divider()
                        Label(plan.access.gateway ? tr("Skills sob demanda", "On-demand skills") : tr("Skills copiadas", "Copied skills"),
                              systemImage: "square.stack.3d.up").font(.headline)
                        Text(verbatim: plan.skills.joined(separator: ", "))
                    }
                    if !plan.servers.isEmpty {
                        Divider()
                        Label(tr("Servidores adicionais", "Additional servers"), systemImage: "powerplug").font(.headline)
                        Text(plan.servers.joined(separator: "\n"))
                            .font(.system(.callout, design: .monospaced)).lineSpacing(4)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(16).textSelection(.enabled)
            }
            .raisedSurface()
            Text(tr("O app cria backups antes de substituir arquivos. Reinicie o agente depois de aplicar.", "The app backs up files before replacing them. Restart the agent after applying changes."))
                .foregroundStyle(Color.muted).font(.callout)
        }
    }

    private func reviewTitle(_ plan: AgentPlan) -> String {
        if let prior = plan.previousGateway, prior != plan.access.gateway {
            return prior
                ? tr("Trocar o gateway pela conexão direta? Os bloqueios de ferramentas, o cache e o registro de chamadas deixarão de valer.", "Switch from the gateway to a direct connection? Tool blocks, caching, and call logging will stop.")
                : tr("Trocar a conexão direta pelo gateway? Os logins diretos ficam no agente. Autorize cada serviço uma vez em Servidores MCP para compartilhar o acesso.", "Switch from a direct connection to the gateway? Direct sign-ins stay with the agent. Authorize each service once under MCP servers to share access.")
        }
        return tr("Confira o executável, as skills e os servidores antes de autorizar o acesso.", "Check the executable, skills, and servers before granting access.")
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
                Text(tr("Repositório Git", "Git repository")).font(.title2.weight(.semibold))
                Text(tr("Use um repositório privado exclusivo da biblioteca. Configure o mesmo endereço no Mac e no servidor.", "Use a private repository dedicated to your library. Set the same address on your Mac and server."))
                    .lineSpacing(3)
                VStack(alignment: .leading, spacing: 10) {
                    Text(tr("Repositório remoto", "Remote repository")).font(.headline)
                    TextField(tr("usuario@servidor:sharingmd.git", "user@host:sharingmd.git"), text: $remote)
                        .font(.system(.body, design: .monospaced))
                        .accessibilityLabel(tr("Repositório remoto", "Remote repository"))
                        .autocorrectionDisabled().textFieldStyle(.roundedBorder).controlSize(.large)
                        .onChange(of: remote) { message = nil }
                    Text(tr("Requer Git e acesso já autorizado. Não inclua credenciais na URL.", "Requires Git and authorized access. Keep credentials out of the URL."))
                        .foregroundStyle(Color.muted).font(.callout)
                }
                .padding(16).raisedSurface()
                VStack(alignment: .leading, spacing: 8) {
                    Toggle(tr("Sincronizar automaticamente", "Sync automatically"), isOn: $automaticSync)
                        .toggleStyle(.switch).font(.headline)
                    Text(automaticSync
                         ? tr("Após a primeira sincronização, o app aberto envia mudanças e verifica o remoto a cada minuto. Inclui exclusões.", "After the first sync, the open app sends changes and checks the remote every minute. This includes deletions.")
                         : tr("Revise e confirme cada sincronização para enviar e receber mudanças, inclusive exclusões.", "Review and confirm each sync to send and receive changes, including deletions."))
                        .foregroundStyle(Color.muted).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                    if let lastChecked {
                        Text(tr("Última verificação às ", "Last checked at ") + lastChecked.formatted(.dateTime.hour().minute().second().locale(Locale(identifier: AppLanguage.preferred.rawValue))))
                            .font(.callout).foregroundStyle(Color.connected)
                    }
                    Text(tr("Revise novos servidores e skills em Agentes. Logins pareados são criptografados. Conexões diretas sem login são mescladas após verificar o gateway, com backup local.", "Review new servers and skills under Agents. Paired sign-ins are encrypted. Direct connections without sign-in are merged after a gateway check and local backup.")).font(.callout)
                }
                .padding(16).frame(maxWidth: .infinity, alignment: .leading).raisedSurface()
                if let message { Notice(text: message, success: success) }
                HStack(spacing: 10) {
                    if busy {
                        ProgressView().controlSize(.small)
                        Text(tr("Sincronizando…", "Syncing…")).foregroundStyle(Color.muted)
                    }
                    Spacer()
                    Button(tr("Revisar sincronização…", "Review sync…")) { confirmation = true }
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
        .confirmationDialog(tr("Enviar e receber memórias, skills e MCPs, incluindo exclusões?", "Send and receive memories, skills, and MCP servers, including deletions?"),
                            isPresented: $confirmation, titleVisibility: .visible) {
            Button(tr("Sincronizar agora", "Sync now"), action: sync)
            Button(tr("Cancelar", "Cancel"), role: .cancel) {}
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
                message = merged.isEmpty ? tr("Biblioteca sincronizada.", "Library synced.")
                    : tr("Conexões mescladas · ", "Merged connections · ") + merged.joined(separator: ", ") + tr(". Reinicie os agentes.", ". Restart your agents.")
            } catch { message = error.localizedDescription }
        }
    }
}
