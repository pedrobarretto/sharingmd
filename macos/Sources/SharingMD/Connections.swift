import SwiftUI
import SharingCore

struct AgentView: View {
    let library: Library
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var review: AgentPlan?
    @State private var editing: AccessDraft?
    @State private var items: [Item] = []
    @State private var gatewayCLI = ""
    @State private var activity = false
    @State private var message: String?
    @State private var problem: String?
    @State private var busy = false

    private var helper: URL {
        Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/SharingMCP")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            SheetHeading(title: review?.agent.title ?? editing?.agent.title ?? "Agentes", symbol: "person.2")
            if let review {
                changes(review)
                    .transition(reduced ? .opacity : .opacity.combined(with: .offset(x: 10)))
            } else if let draft = Binding($editing) {
                AgentSettings(library: library, items: items, draft: draft,
                              gatewayCLI: $gatewayCLI, activity: $activity)
            } else {
                agents.transition(.opacity)
            }
            if let message { Notice(text: message, success: true) }
            if let problem { Notice(text: problem) }
            HStack(spacing: 10) {
                if busy { ProgressView().controlSize(.small).accessibilityLabel("Atualizando integração") }
                Spacer()
                if let review {
                    Button("Voltar") {
                        self.review = nil
                        problem = nil
                    }
                    .buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                    Button(review.disconnect ? "Desconectar" : "Aplicar alterações") { apply(review) }
                        .buttonStyle(ActionStyle(prominent: true)).disabled(review.paths.isEmpty)
                } else if let editing {
                    Button("Cancelar") { self.editing = nil; problem = nil }
                        .buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                    if !activity {
                        Button("Revisar alterações…") { preview(editing.agent, disconnect: false) }
                            .buttonStyle(ActionStyle(prominent: true))
                    }
                } else {
                    Button("Concluído") { dismiss() }
                        .buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                }
            }
        }
        .animation(.timingCurve(0.23, 1, 0.32, 1, duration: reduced ? 0.12 : 0.22), value: review?.id)
        .disabled(busy).interactiveDismissDisabled(busy)
        .padding(26).frame(width: 660, height: 555)
        .background(Color.paper).foregroundStyle(Color.ink)
    }

    private var agents: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Escolha o que cada agente pode usar neste Mac. O modo direto usa o app. O gateway opcional permite bloquear ferramentas e acompanhar chamadas.")
                .lineSpacing(3).foregroundStyle(Color.muted).padding(.bottom, 6)
            ForEach(Agent.allCases) { agent in
                let active = library.connected(agent)
                HStack(spacing: 12) {
                    Image(systemName: agent == .claude ? "terminal" : "chevron.left.forwardslash.chevron.right")
                        .font(.title2).frame(width: 30).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(agent.title).font(.headline)
                        Label(active ? "Conectado" : "Não conectado",
                              systemImage: active ? "checkmark.circle.fill" : "circle")
                            .font(.callout).foregroundStyle(active ? Color.connected : Color.muted)
                    }
                    Spacer()
                    if active {
                        Button("Desconectar…") { preview(agent, disconnect: true) }.buttonStyle(ActionStyle())
                    }
                    Button(active ? "Ajustes e atividade…" : "Conectar…") { configure(agent) }
                        .buttonStyle(ActionStyle(prominent: !active))
                }
                .padding(16).raisedSurface()
            }
            Spacer(minLength: 0)
        }
    }

    private func changes(_ plan: AgentPlan) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(plan.disconnect
                 ? "Vamos remover as integrações gerenciadas pelo SharingMD. A biblioteca local será preservada."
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
                : "Trocar a conexão direta pelo gateway? O agente usará a CLI abaixo para as memórias e os servidores gerenciados."
        }
        return "Confira o executável, as skills e os servidores antes de autorizar o acesso."
    }

    private func configure(_ agent: Agent) {
        busy = true
        message = nil
        problem = nil
        let store = library
        Task {
            defer { busy = false }
            do {
                let (settings, catalog) = try await Task.detached {
                    try (store.access(agent), store.items([.skills, .mcps]))
                }.value
                items = catalog.sorted { $0.name < $1.name }
                gatewayCLI = UserDefaults.standard.string(forKey: "gatewayCLI." + agent.id) ?? ""
                activity = false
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
    let didSync: () -> Void
    @AppStorage("automaticSync") private var automaticSync = false
    @Environment(\.dismiss) private var dismiss
    @State private var remote = ""
    @State private var busy = false
    @State private var confirmation = false
    @State private var message: String?

    @State private var success = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            SheetHeading(title: "Sincronização por Git", symbol: "arrow.triangle.2.circlepath")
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
                     : "Use Sincronizar para enviar e receber mudanças, inclusive exclusões.")
                    .foregroundStyle(Color.muted).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                if let lastChecked {
                    Text("Última verificação às \(lastChecked, format: .dateTime.hour().minute().second())")
                        .font(.callout).foregroundStyle(Color.connected)
                }
                Text("Revise novas skills e servidores em Agentes antes de ativá-los.").font(.callout)
            }
            .padding(16).frame(maxWidth: .infinity, alignment: .leading).raisedSurface()
            if let message { Notice(text: message, success: success) }
            HStack(spacing: 10) {
                if busy {
                    ProgressView().controlSize(.small)
                    Text("Sincronizando…").foregroundStyle(Color.muted)
                }
                Spacer()
                Button("Fechar") { dismiss() }.keyboardShortcut(.cancelAction).buttonStyle(ActionStyle())
                Button("Sincronizar…") { confirmation = true }
                    .disabled(remote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .buttonStyle(ActionStyle(prominent: true))
            }
        }
        .padding(26).frame(width: 540)
        .background(Color.paper).foregroundStyle(Color.ink)
        .disabled(busy).interactiveDismissDisabled(busy)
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
                try await Task.detached { try store.sync(target) }.value
                success = true
                message = "Biblioteca sincronizada."
                didSync()
            } catch { message = error.localizedDescription }
        }
    }
}
