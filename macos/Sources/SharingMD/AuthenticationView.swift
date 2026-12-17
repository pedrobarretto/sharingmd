import AppKit
import SwiftUI
import SharingCore

struct AuthenticationView: View {
    let library: Library
    let servers: [Item]
    @Binding var working: Bool
    let configure: (Agent) -> Void
    @State private var routes = LoginRoutes()
    @State private var statuses: [String: GatewayLoginStatus] = [:]
    @State private var failures: [String: String] = [:]
    @State private var checking = false
    @State private var signingIn: String?
    @State private var problem: String?
    @State private var message: String?
    @State private var revision = UUID()
    private struct Duplicate { let item: Item; let agent: Agent }
    @State private var duplicate: Duplicate?
    @State private var sharing: Item?
    @State private var verifyRemote = false
    @State private var saved: [String: GatewayLoginStatus] = [:]

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Label("Gateway local", systemImage: "point.3.connected.trianglepath.dotted").font(.headline)
                Spacer()
                if working || checking {
                    ProgressView().controlSize(.small)
                    Text(signingIn != nil ? "Conclua o login no navegador…" : "Verificando…").foregroundStyle(Color.muted)
                } else {
                    Button("Verificar logins", systemImage: "arrow.clockwise") { verifyRemote = true; revision = UUID() }
                        .controlSize(.large).disabled(servers.isEmpty)
                }
            }
            Text("Verifique os logins para testar o acesso às ferramentas. No menu de cada serviço, você pode parear outro dispositivo com uma chave privada.")
                .lineSpacing(3).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
            if let problem { Notice(text: problem) }
            if let message { Notice(text: message, success: true) }
            if servers.isEmpty {
                ContentUnavailableView("Nenhum servidor HTTP sem token", systemImage: "powerplug",
                    description: Text("Servidores locais ou com token usam as variáveis de ambiente do agente."))
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        VStack(spacing: 0) {
                            ForEach(servers) { item in
                                if item.id != servers.first?.id { Divider().padding(.leading, 72) }
                                sharedRow(item)
                            }
                        }.raisedSurface()
                        ForEach(Agent.allCases) { agent in
                            if let items = routes.direct[agent] {
                                DirectLogins(library: library, servers: items, agent: agent, working: $working,
                                             configure: configure).id(revision.uuidString + agent.id)
                            }
                        }
                    }.padding(3)
                }.disabled(working || checking)
            }
        }
        .onChange(of: servers.map(\.version)) { revision = UUID() }
        .task(id: revision) { await refresh() }
        .alert("É a mesma conta?", isPresented: Binding(
            get: { duplicate != nil }, set: { if !$0 { duplicate = nil } }
        ), presenting: duplicate) { match in
            Button("Sim, mesclar") { pairing(match.item, action: .merge(match.agent)) }
            Button("Manter separadas", role: .cancel) {}
        } message: { match in
            Text("Confirme que " + match.agent.title + " e o gateway usam a mesma conta em " + match.item.name + ". Após testar o acesso, o app salva um backup e remove a configuração direta desse agente.")
        }
        .alert("Compartilhar este login?", isPresented: Binding(
            get: { sharing != nil }, set: { if !$0 { sharing = nil } }
        ), presenting: sharing) { item in
            Button("Compartilhar") { pairing(item, action: .share) }
            Button("Cancelar", role: .cancel) {}
        } message: { item in
            Text("O Git guardará o acesso criptografado de " + item.name + " no histórico. Envie apenas o arquivo .key por um canal privado ao outro dispositivo. Quem tiver a chave e a biblioteca poderá usar esta conta.")
        }
    }

    private func sharedRow(_ item: Item) -> some View {
        let agents = routes.shared[item.name] ?? []
        let status = statuses[item.name]
        let verified = status == .verified || status == .merged
        let local = saved[item.name] ?? status
        let active = verified || status == .connected || status == .unverified || local == .sharing || local == .paired
        let duplicates = agents.filter { agent in routes.direct[agent]?.contains { $0.name == item.name } == true }
        return HStack(spacing: 14) {
            ProviderIcon(endpoint: item.summary)
            VStack(alignment: .leading, spacing: 5) {
                Text(verbatim: item.name).font(.headline)
                Text(verbatim: item.summary).font(.system(.caption, design: .monospaced))
                    .foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle).help(item.summary)
                if !agents.isEmpty {
                    Text(agents.map(\.title).joined(separator: " · ")).font(.callout)
                }
                Text(failures[item.name] ?? status?.label ?? (checking ? "Verificando…" : "Ative e aplique o gateway em Agentes"))
                    .font(.callout).foregroundStyle(verified && failures[item.name] == nil ? Color.connected : Color.muted)
                    .fixedSize(horizontal: false, vertical: true)
                if !duplicates.isEmpty {
                    Text("Também direto em " + duplicates.map(\.title).joined(separator: ", ") + ". A sincronização mescla apenas conexões sem login após testar o gateway. Outras contas ficam separadas.")
                        .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                    Button("Mesclar conexões sem login") { pairing(item, action: .merge(nil)) }
                        .disabled(!active)
                }
            }
            Spacer()
            if signingIn == item.name {
                ProgressView().controlSize(.small)
            } else if let client = routes.clients[item.name], status != nil {
                Button(active || status == .expired ? "Renovar login" : "Entrar", systemImage: "arrow.up.right") {
                    login(item, client: client)
                }.buttonStyle(ActionStyle(prominent: !active))
            }
            Menu {
                if routes.clients[item.name] != nil {
                    ForEach(duplicates) { agent in
                        Button("Confirmar mesma conta em " + agent.title + "…") {
                            duplicate = Duplicate(item: item, agent: agent)
                        }.disabled(!active)
                    }
                    if local == .sharing {
                        Button("Mostrar chave no Finder") {
                            NSWorkspace.shared.activateFileViewerSelecting([library.home.appendingPathComponent("oauth/" + item.name + ".key")])
                        }
                        Button("Parar de compartilhar") { pairing(item, action: .stop) }
                    } else if local == .connected {
                        Button("Compartilhar login…") { sharing = item }
                    } else if local == .disconnected {
                        Button("Usar chave de outro dispositivo…") {
                            let panel = NSOpenPanel()
                            panel.allowsMultipleSelection = false
                            if panel.runModal() == .OK, let url = panel.url { pairing(item, action: .pair(url)) }
                        }
                    }
                    Divider()
                }
                ForEach(Agent.allCases) { agent in
                    Button(agent.title) { configure(agent) }
                }
            } label: { Label("Ajustar acesso", systemImage: "slider.horizontal.3") }
            .labelStyle(.iconOnly).menuStyle(.borderlessButton).fixedSize().help("Ajustar acesso por agente")
        }.padding(18)
    }

    private enum PairingAction { case share, stop, pair(URL), merge(Agent?) }

    private func pairing(_ item: Item, action: PairingAction) {
        guard let client = routes.clients[item.name] else { return }
        working = true
        problem = nil
        message = nil
        Task {
            defer { working = false }
            do {
                switch action {
                case .share:
                    let key = try await Task.detached { try client.share(item) }.value
                    await refresh()
                    NSWorkspace.shared.activateFileViewerSelecting([key])
                    message = "Sincronize nos dois dispositivos e transfira somente a chave selecionada no Finder, fora do Git."
                case .stop:
                    try await Task.detached { try client.unshare(item) }.value
                    await refresh()
                    message = "Sincronize para remover a cópia atual. Para invalidar acessos anteriores, revogue o login no provedor."
                case .pair(let key):
                    try await Task.detached { try client.pair(item, key: key) }.value
                    await refresh()
                    message = "Login pareado. Reinicie os agentes."
                case .merge(let confirmed):
                    let result = try await Task.detached { try client.reconcile(item, confirmed: confirmed) }.value
                    await refresh()
                    statuses[item.name] = result
                    if result != .merged { message = "Conexões mantidas. Confira o gateway e o login direto do agente." }
                }
            } catch { problem = error.localizedDescription }
        }
    }

    private func refresh() async {
        let verify = verifyRemote
        verifyRemote = false
        problem = nil
        message = nil
        checking = true
        statuses = [:]
        saved = [:]
        failures = [:]
        routes = LoginRoutes()
        defer { if !Task.isCancelled { checking = false } }
        do {
            let paths = Dictionary(uniqueKeysWithValues: Agent.allCases.compactMap { agent in
                UserDefaults.standard.string(forKey: "gatewayCLI." + agent.id).map { (agent, $0) }
            })
            let store = library, items = servers
            let updated = try await Task.detached { try store.loginRoutes(items, paths: paths) }.value
            guard !Task.isCancelled else { return }
            routes = updated
            for item in items where updated.shared[item.name] != nil {
                guard let client = updated.clients[item.name] else {
                    failures[item.name] = "Revise e reaplique o acesso para confirmar a CLI."
                    continue
                }
                do {
                    let local = try await Task.detached { try client.status(item) }.value
                    guard !Task.isCancelled else { return }
                    saved[item.name] = local
                    statuses[item.name] = local
                    if verify {
                        let checked = try await Task.detached { try client.verify(item) }.value
                        guard !Task.isCancelled else { return }
                        statuses[item.name] = checked
                    }
                } catch { failures[item.name] = error.localizedDescription }
            }
        } catch { problem = error.localizedDescription }
    }

    private func login(_ item: Item, client: GatewayAuthentication) {
        working = true
        signingIn = item.name
        message = nil
        problem = nil
        Task {
            defer { signingIn = nil; working = false }
            do {
                let status = try await Task.detached {
                    try client.login(item) { url in
                        DispatchQueue.main.sync { NSWorkspace.shared.open(url) }
                    }
                }.value
                saved[item.name] = status
                statuses[item.name] = status
                if status == .connected {
                    message = "Login compartilhado em " + item.name + ". Reinicie os agentes já abertos."
                } else { problem = "O gateway não confirmou o login. Verifique a configuração do servidor." }
            } catch { problem = error.localizedDescription }
        }
    }
}

private struct DirectLogins: View {
    let library: Library
    let servers: [Item]
    let agent: Agent
    @Binding var working: Bool
    let configure: (Agent) -> Void
    @State private var expanded = false
    @State private var states: [String: AuthenticationStatus] = [:]
    @State private var signingIn: String?
    @State private var problem: String?
    @State private var message: String?

    var body: some View {
        DisclosureGroup("Conexões diretas · " + agent.title, isExpanded: $expanded) {
            VStack(alignment: .leading) {
                Text("Estes logins pertencem ao agente. Para compartilhar, ative o gateway e aplique. Servidores próprios do agente continuam diretos.")
                    .foregroundStyle(Color.muted)
                Button("Configurar gateway…") { configure(agent) }
                if let problem { Notice(text: problem) }
                if let message { Notice(text: message, success: true) }
                ForEach(servers) { item in row(item) }
            }.padding(.top, 12)
        }
        .padding(16).raisedSurface()
        .task(id: expanded) {
            guard expanded else { return }
            let client = AgentAuthentication(agent: agent, library: library)
            let items = servers
            states = [:]
            let results = await Task.detached { client.statuses(items) }.value
            if !Task.isCancelled { states = results }
        }
    }

    private func row(_ item: Item) -> some View {
        let status = states[item.name]
        let active = status?.isAuthenticated == true
        return HStack(spacing: 14) {
            ProviderIcon(endpoint: item.summary)
            VStack(alignment: .leading, spacing: 5) {
                Text(item.name).font(.headline)
                Text(item.summary).font(.system(.caption, design: .monospaced))
                    .foregroundStyle(Color.muted).lineLimit(1).truncationMode(.middle).help(item.summary)
                Text(status?.label ?? "Verificando…").font(.callout).foregroundStyle(active ? Color.connected : Color.muted)
            }
            Spacer()
            if signingIn == item.name {
                ProgressView().controlSize(.small)
            } else if status == .pending {
                Button("Ajustar acesso…") { configure(agent) }.controlSize(.large)
            } else if status?.canLogin == true {
                Button(active ? "Renovar login" : "Entrar", systemImage: "arrow.up.right") { login(item) }
                    .help("Abrir o navegador para autorizar " + agent.title)
                    .buttonStyle(ActionStyle(prominent: !active))
            }
        }
        .padding(18).disabled(working)
    }

    private func login(_ item: Item) {
        working = true
        signingIn = item.name
        message = nil
        problem = nil
        let client = AgentAuthentication(agent: agent, library: library)
        Task {
            defer { signingIn = nil; working = false }
            do {
                let updated = try await Task.detached {
                    try client.login(item)
                    return client.statuses([item])
                }.value
                states[item.name] = updated[item.name]
                if updated[item.name]?.isAuthenticated == true {
                    message = "Login concluído no " + agent.title + "."
                } else {
                    problem = "O " + agent.title + " não confirmou o login em " + item.name + ". Clique em Verificar logins."
                }
            } catch { problem = error.localizedDescription }
        }
    }
}
