import AppKit
import SwiftUI
import SharingCore

struct ServerLogin: View {
    let library: Library
    let item: Item
    @Binding var working: Bool
    let configure: (Agent) -> Void
    let checks: ConnectionChecks
    let libraryRevision: Int
    @State private var routes = LoginRoutes()
    @State private var loaded = false
    @State private var signingIn = false
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = 0
    @State private var duplicate: Agent?
    @State private var sharing = false
    @State private var endingSharing = false
    @State private var confirmProbe = false

    private var client: GatewayAuthentication? { routes.clients[item.name] }
    private var agents: [Agent] { routes.shared[item.name] ?? [] }
    private var direct: [Agent] {
        Agent.allCases.filter { agent in routes.direct[agent]?.contains { $0.name == item.name } == true }
    }
    private var manual: GatewayAuthentication? { routes.manual[item.name] }
    private var result: GatewayCheck? { checks.previous(item, client: client ?? manual) }
    private var local: GatewayLoginStatus? { result?.report?.local }
    private var checking: Bool { checks.checking(item) }
    private var active: Bool { [.connected, .sharing, .paired].contains(local) }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                Text(tr("Conexão", "Connection")).font(.system(size: 15, weight: .semibold))
                Spacer(minLength: 0)
                if signingIn || !loaded || checking { BusyMark() }
                if client != nil { menu.disabled(working || checking) }
            }
            if !loaded {
                Text(tr("Lendo o acesso dos agentes…", "Reading agent access…")).foregroundStyle(Color.muted)
            } else if agents.isEmpty {
                outsideGateway
            } else if let manual {
                inspect(manual)
            } else if let client {
                gateway(client)
            } else {
                Notice(text: tr("Reaplique o acesso em Agentes para confirmar a CLI do gateway.",
                                "Apply access again under Agents to confirm the gateway CLI."), tone: .warning)
                agentLinks
            }
            if let problem { Notice(text: problem, close: { self.problem = nil }) }
            if let message { Notice(text: message, success: true, close: { self.message = nil }) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .textSelection(.disabled)
        .task(id: [libraryRevision, revision]) { await refresh() }
        .sheet(isPresented: Binding(get: { duplicate != nil }, set: { if !$0 { duplicate = nil } })) {
            if let agent = duplicate {
                ConfirmAction(title: tr("É a mesma conta?", "Is this the same account?"),
                              message: tr("Confirme que \(agent.title) e o gateway usam a mesma conta em \(item.name). Após verificar o acesso, o app salva uma cópia e remove a configuração direta do agente.",
                                          "Confirm that \(agent.title) and the gateway use the same \(item.name) account. After checking access, SharingMD backs up and removes the direct configuration."),
                              button: tr("Mesclar", "Merge"), cancel: tr("Manter separadas", "Keep separate"),
                              onCancel: { duplicate = nil }, onConfirm: { duplicate = nil; pairing(.merge(agent)) })
            }
        }
        .sheet(isPresented: $confirmProbe) {
            if let route = manual ?? client {
                VStack(alignment: .leading, spacing: 14) {
                    Text(tr("Testar ", "Test ") + item.title + "?")
                        .font(.system(size: 18, weight: .semibold)).tracking(-0.3)
                    Text(item.startsProcess
                         ? tr("O teste inicia este comando local. Ele pode baixar e executar código. Continue apenas se confiar na origem.", "Testing starts this local command. It may download and run code. Continue only if you trust the source.")
                         : tr("O teste conecta ao servidor pelo gateway aprovado.", "This test connects to the server using the approved gateway."))
                        .foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                    ScrollView {
                        Text(verbatim: item.body).font(.callout.monospaced()).textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }.frame(height: 142).padding(12).background(Color.well, in: RoundedRectangle(cornerRadius: 10))
                    Text(tr("O SharingMD só solicita a lista de ferramentas permitidas para ", "SharingMD only requests the tools available to ") + route.agent.title + ".")
                        .foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                    HStack(spacing: 8) {
                        Spacer()
                        Button(tr("Cancelar", "Cancel")) { confirmProbe = false }.buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                        Button(item.startsProcess ? tr("Iniciar e testar", "Start and test") : tr("Testar conexão", "Test connection")) {
                            confirmProbe = false
                            Task { await checks.check(item, client: route, force: true, probe: true) }
                        }.primaryActionStyle()
                    }
                }.padding(24).frame(width: 470).background(Color.surface).foregroundStyle(Color.ink)
            }
        }
        .sheet(isPresented: $sharing) {
            ConfirmAction(title: tr("Compartilhar este login?", "Share this sign-in?"),
                          message: tr("O Git manterá o acesso criptografado de \(item.name) no histórico. Envie apenas o arquivo .key por um canal privado. Quem tiver a chave e a biblioteca poderá usar esta conta.",
                                      "Git history will contain the encrypted sign-in for \(item.name). Send only the .key file over a private channel. Anyone with the key and the library can use this account."),
                          button: tr("Compartilhar", "Share"), destructive: false, onCancel: { sharing = false },
                          onConfirm: { sharing = false; pairing(.share) })
        }
        .sheet(isPresented: $endingSharing) {
            ConfirmAction(title: tr("Parar de compartilhar?", "Stop sharing?"),
                          message: tr("Sincronize os dispositivos para remover a cópia atual. Para invalidar acessos anteriores, revogue o login no provedor.",
                                      "Sync your devices to remove the current copy. To invalidate past access, revoke the sign-in with the provider."),
                          button: tr("Parar de compartilhar", "Stop sharing"), onCancel: { endingSharing = false },
                          onConfirm: { endingSharing = false; pairing(.stop) })
        }
    }

    @ViewBuilder private func inspect(_ route: GatewayAuthentication) -> some View {
        if let result {
            if let issue = result.issue { Notice(text: issue) }
            else {
                Badge(result.title, result.verified ? .success : .warning, dot: true)
            }
            HStack(spacing: 6) {
                Text(route.agent.title)
                Text(result.date, format: .dateTime.hour().minute().second())
                Text("· " + result.duration.latency)
            }.font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
        } else {
            Text(tr("Configuração aplicada ao gateway. Teste o servidor para conferir as ferramentas disponíveis.",
                    "Gateway settings applied. Test this server to check which tools are available."))
                .foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
        }
        HStack {
            Button(tr("Testar servidor", "Test server"), systemImage: "waveform.path.ecg") { confirmProbe = true }
                .buttonStyle(ActionStyle())
            Button(tr("Acesso", "Access")) { configure(route.agent) }.buttonStyle(ActionStyle(.quiet))
        }.disabled(working || checking)
        Divider()
    }

    @ViewBuilder private func gateway(_ client: GatewayAuthentication) -> some View {
        if let result {
            if let issue = result.issue {
                Notice(text: issue)
            } else {
                let tone: Severity = result.verified ? .success : local == .disconnected ? .neutral : .warning
                Label(result.title, systemImage: tone.symbol)
                    .foregroundStyle(tone.color).fontWeight(.medium)
                    .fixedSize(horizontal: false, vertical: true)
                if local == .sharing || local == .paired {
                    Text(local?.label ?? "").foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                }
            }
            HStack(spacing: 6) {
                Text(tr("Verificado", "Checked"))
                Text(result.date, format: .dateTime.hour().minute().second())
                Text("·")
                Text(result.duration.latency).monospacedDigit()
            }
            .font(.callout).foregroundStyle(Color.muted)
            .help(result.date.formatted(.dateTime.day().month(.abbreviated).year().hour().minute().second().locale(AppLanguage.preferred.locale)))
        } else if checking {
            Text(tr("Conferindo o login e a lista de ferramentas…", "Checking sign-in and tool availability…")).foregroundStyle(Color.muted)
        }
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 12) { agentCounts }.fixedSize()
            VStack(alignment: .leading, spacing: 6) { agentCounts }
        }.font(.callout).foregroundStyle(Color.muted)
        if signingIn {
            Text(tr("Conclua o login no navegador.", "Complete sign-in in your browser.")).foregroundStyle(Color.muted)
        } else {
            HStack(spacing: 8) {
                if result?.report != nil {
                    Button(action: { login(client) }) {
                        Label(active || local == .expired ? tr("Renovar login", "Sign in again") : tr("Entrar", "Sign in"),
                              systemImage: "arrow.up.right")
                    }
                    .buttonStyle(ActionStyle(active ? .secondary : .primary))
                }
                Button { revision += 1 } label: {
                    Label(tr("Verificar", "Check now"), systemImage: "arrow.clockwise")
                }.buttonStyle(ActionStyle(.secondary))
            }.disabled(working || checking)
        }
        if local == .disconnected {
            Button(tr("Testar sem login", "Test without signing in"), systemImage: "waveform.path.ecg") { confirmProbe = true }
                .buttonStyle(ActionStyle(.quiet, compact: true)).disabled(working || checking)
        }
        if !direct.isEmpty {
            let names = direct.map(\.title).joined(separator: ", ")
            Text(tr("Também há uma conexão direta em \(names). O app só mescla conexões sem login após testar o gateway. Outras contas ficam separadas.",
                    "There’s also a direct connection in \(names). SharingMD only merges signed-out connections after testing the gateway. Other accounts stay separate."))
                .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            Button(tr("Mesclar conexões sem login", "Merge signed-out connections")) { pairing(.merge(nil)) }
                .buttonStyle(ActionStyle(.secondary, compact: true)).disabled(!active || working || checking)
        }
        Divider()
    }

    private var outsideGateway: some View {
        VStack(alignment: .leading, spacing: 10) {
            if direct.isEmpty {
                Text(tr("Para testar este servidor pelo gateway, revise o acesso de um agente e aplique as mudanças.",
                        "To test this server via the gateway, review an agent’s access and apply changes."))
            } else {
                let names = direct.map(\.title).joined(separator: ", ")
                Text(tr("Conexão direta em \(names). Cada agente gerencia seu login. Ative o gateway para compartilhar um login.",
                        "Direct connection in \(names). Each agent manages its own sign-in. Enable the gateway to share one sign-in."))
            }
            agentLinks
            Divider()
        }.foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
    }

    private var agentLinks: some View {
        HStack(spacing: 8) {
            ForEach(Agent.allCases) { agent in
                Button { configure(agent) } label: {
                    HStack(spacing: 6) {
                        ProviderIcon(agent: agent, size: 21)
                        Text(agent.title)
                        Image(systemName: "chevron.right").font(.caption2)
                    }
                }.buttonStyle(ActionStyle(.secondary, compact: true))
            }
        }.disabled(working)
    }

    @ViewBuilder private var agentCounts: some View {
        ForEach(agents) { agent in
            Button { configure(agent) } label: {
                HStack(spacing: 5) {
                    ProviderIcon(agent: agent, size: 18)
                    Text(agent.title)
                    if let count = result?.report?.allowed[agent] {
                        Text(count == 1 ? tr("1 permitida", "1 allowed") : tr("\(count) permitidas", "\(count) allowed"))
                            .foregroundStyle(count == 0 ? Color.caution : Color.muted)
                    }
                    Image(systemName: "chevron.right").font(.caption2)
                }
            }
            .buttonStyle(ActionStyle(.quiet, compact: true))
            .help(tr("Revisar ferramentas no gateway de ", "Review gateway tools for ") + agent.title)
            .disabled(working)
        }
    }

    private var menu: some View {
        PillMenu(title: tr("Login e acesso", "Sign-in and access"), symbol: "ellipsis", iconOnly: true) {
            ForEach(direct) { agent in
                Button(tr("Confirmar mesma conta em ", "Confirm same account in ") + agent.title + "…") {
                    duplicate = agent
                }.disabled(!active)
            }
            if local == .sharing {
                Button(tr("Mostrar chave no Finder", "Show key in Finder")) {
                    NSWorkspace.shared.activateFileViewerSelecting([library.home.appendingPathComponent("oauth/" + item.name + ".key")])
                }
                Button(tr("Parar de compartilhar…", "Stop sharing…")) { endingSharing = true }
            } else if local == .connected {
                Button(tr("Compartilhar login…", "Share sign-in…")) { sharing = true }
            } else if local == .disconnected {
                Button(tr("Usar chave de outro dispositivo…", "Use a key from another device…")) {
                    let panel = NSOpenPanel()
                    panel.allowsMultipleSelection = false
                    if panel.runModal() == .OK, let url = panel.url { pairing(.pair(url)) }
                }
            }
            Divider()
            ForEach(Agent.allCases) { agent in
                Button(tr("Ajustar acesso em ", "Review access in ") + agent.title + "…") { configure(agent) }
            }
        }
    }

    private func refresh() async {
        problem = nil
        let paths = ConnectionChecks.paths, server = item
        do {
            let updated = try await library.perform { try $0.loginRoutes([server], paths: paths) }
            guard !Task.isCancelled else { return }
            routes = updated
            loaded = true
            if let client = updated.clients[item.name] {
                await checks.check(item, client: client, force: revision > 0)
            }
        } catch {
            guard !Task.isCancelled else { return }
            routes = LoginRoutes()
            problem = error.localizedDescription
            loaded = true
        }
    }

    private enum PairingAction { case share, stop, pair(URL), merge(Agent?) }

    private func pairing(_ action: PairingAction) {
        guard let client else { return }
        working = true
        problem = nil
        message = nil
        let server = item
        Task {
            defer { working = false }
            do {
                switch action {
                case .share:
                    let key = try await Task.detached { try client.share(server) }.value
                    NSWorkspace.shared.activateFileViewerSelecting([key])
                    message = tr("Sincronize nos dois dispositivos. Transfira somente a chave selecionada no Finder, fora do Git.",
                                 "Sync both devices. Transfer only the key selected in Finder, outside Git.")
                case .stop:
                    try await Task.detached { try client.unshare(server) }.value
                    message = tr("Sincronize para remover a cópia atual. Revogue o login no provedor para invalidar acessos anteriores.",
                                 "Sync to remove the current copy. Revoke the sign-in with the provider to invalidate past access.")
                case .pair(let key):
                    try await Task.detached { try client.pair(server, key: key) }.value
                    message = tr("Login pareado. Reinicie os agentes.", "Sign-in paired. Restart your agents.")
                case .merge(let confirmed):
                    let result = try await Task.detached { try client.reconcile(server, confirmed: confirmed) }.value
                    message = result == .merged ? result.label :
                        tr("Conexões mantidas. Confira o gateway e o login direto do agente.",
                           "Connections kept separate. Check the gateway and the agent’s direct sign-in.")
                }
                revision += 1
            } catch { problem = error.localizedDescription }
        }
    }

    private func login(_ client: GatewayAuthentication) {
        working = true
        signingIn = true
        message = nil
        problem = nil
        let server = item
        Task {
            defer { signingIn = false; working = false }
            do {
                let result = try await Task.detached {
                    try client.login(server) { url in
                        DispatchQueue.main.sync { NSWorkspace.shared.open(url) }
                    }
                }.value
                if result == .connected {
                    message = tr("Login salvo em \(server.name). Reinicie os agentes já abertos.",
                                 "Signed in to \(server.name). Restart any agents that are already open.")
                } else {
                    problem = tr("O gateway não confirmou o login. Confira a configuração do servidor.",
                                 "The gateway couldn’t confirm sign-in. Check the server settings.")
                }
                revision += 1
            } catch { problem = error.localizedDescription }
        }
    }
}
