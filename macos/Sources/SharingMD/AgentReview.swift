import SharingCore
import SwiftUI

extension Library {
    func displayPath(_ value: String) -> String {
        let prefix = user.path
        guard value == prefix || value.hasPrefix(prefix + "/") else { return value }
        return "~" + value.dropFirst(prefix.count)
    }
}

struct AgentReview: View {
    let plan: AgentPlan
    let library: Library

    var body: some View {
        VStack(alignment: .leading, spacing: 13) {
            if plan.disconnect {
                Text(tr("Ao desconectar, o SharingMD remove as integrações que gerencia. A biblioteca local será preservada.",
                        "Disconnecting removes the integrations SharingMD manages. Your local library will be preserved."))
            } else if plan.paths.isEmpty {
                Notice(text: tr("Acesso atualizado. Nenhum arquivo será alterado.", "Access is up to date. No files will change."), success: true)
            } else if let prior = plan.previousGateway, prior != plan.access.gateway {
                Notice(text: modeChange(leavingGateway: prior), tone: .warning)
            } else {
                Text(tr("Confira o executável, as skills e os servidores antes de autorizar o acesso.",
                        "Check the executable, skills and servers before granting access.")).foregroundStyle(Color.muted)
            }
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    if !plan.disconnect {
                        connection
                        Divider()
                    }
                    if !plan.paths.isEmpty {
                        heading(tr("Arquivos a alterar", "Files to change"), count: plan.paths.count)
                        ForEach(plan.fileChanges) { file in
                            HStack(spacing: 10) {
                                Image(systemName: "doc.text").foregroundStyle(Color.muted).frame(width: 24)
                                path(file.path)
                                Spacer(minLength: 10)
                                switch file.action {
                                case .create: Badge(tr("Criar", "Create"), .success)
                                case .update: Badge(tr("Alterar", "Update"))
                                case .remove: Badge(tr("Remover", "Remove"), .error)
                                }
                            }
                        }
                    }
                    if !plan.servers.isEmpty {
                        Divider()
                        heading(tr("Servidores autorizados", "Allowed servers"), count: plan.servers.count)
                        ForEach(plan.servers) { server in
                            ServerReview(item: server, blocked: plan.access.gateway ? plan.access.denied[server.name] ?? [] : [])
                        }
                    }
                    if !plan.skills.isEmpty {
                        Divider()
                        heading(plan.access.gateway ? tr("Skills sob demanda", "On-demand skills") : tr("Skills no agente", "Agent skills"),
                                count: plan.skills.count)
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 200), alignment: .leading)], spacing: 10) {
                            ForEach(plan.skills, id: \.self) { name in
                                HStack(spacing: 8) {
                                    ProviderIcon(skill: name, size: 24)
                                    Text(verbatim: name).lineLimit(2).truncationMode(.middle).help(name)
                                }
                            }
                        }
                    }
                    if !plan.preserved.isEmpty {
                        Divider()
                        heading(tr("Mantidos pelo agente", "Managed by the agent"), count: plan.preserved.count)
                        Text(verbatim: plan.preserved.joined(separator: " · ")).textSelection(.enabled)
                        if plan.access.gateway {
                            Text(tr("As regras do gateway não se aplicam a estes itens.", "Gateway rules don’t apply to these items."))
                                .foregroundStyle(Color.muted).font(.callout)
                        }
                    }
                }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 5).padding(.trailing, 10)
            }
            if !plan.paths.isEmpty {
                Divider()
                Label(tr("O app faz backup antes de alterar arquivos. Reinicie o agente depois de aplicar.",
                         "Files are backed up before changes. Restart the agent after applying them."), systemImage: "clock.arrow.circlepath")
                    .foregroundStyle(Color.muted).font(.callout)
            }
        }.lineSpacing(2)
    }

    private var connection: some View {
        HStack(alignment: .top, spacing: 12) {
            BrandMark(size: 36)
            VStack(alignment: .leading, spacing: 5) {
                Text(plan.access.gateway ? tr("Gateway local", "Local gateway") : tr("Conexão direta", "Direct connection"))
                    .font(.headline)
                path(plan.command)
                if plan.access.gateway, let blocked = plan.access.denied["sharingmd"], !blocked.isEmpty {
                    blockedTools(blocked)
                }
            }
            Spacer(minLength: 4)
            if plan.access.gateway {
                Badge(plan.access.cacheSeconds == 0 ? tr("Sem cache", "Cache off") :
                      tr("Cache de leitura · \(plan.access.cacheSeconds) s", "Read cache · \(plan.access.cacheSeconds) s"))
            }
        }
    }

    private func heading(_ text: String, count: Int) -> some View {
        HStack(spacing: 8) {
            Text(text).font(.headline)
            Badge("\(count)")
        }
    }

    private func path(_ value: String) -> some View {
        Text(verbatim: library.displayPath(value)).font(.callout.monospaced())
            .fixedSize(horizontal: false, vertical: true).textSelection(.enabled).help(value)
    }

    private func modeChange(leavingGateway: Bool) -> String {
        leavingGateway
            ? tr("Trocar pela conexão direta? Os bloqueios de ferramentas, o cache e o registro de chamadas deixarão de valer.",
                 "Switch to a direct connection? Tool blocks, caching and call logging will stop.")
            : tr("Trocar pelo gateway? Os logins diretos ficam no agente. Para compartilhá-los, autorize cada serviço em Servidores MCP.",
                 "Switch to the gateway? Direct sign-ins stay with the agent. Authorize each service under MCP servers to share access.")
    }
}

private func blockedTools(_ tools: [String]) -> some View {
    Text(tr("Ferramentas bloqueadas · ", "Blocked tools · ") + tools.joined(separator: ", "))
        .font(.callout).foregroundStyle(Color.caution).textSelection(.enabled)
}

private struct ServerReview: View {
    let item: Item
    let blocked: [String]
    @State private var expanded = false

    var body: some View {
        let config = try? JSONDecoder().decode(ServerSummary.Configuration.self, from: Data(item.body.utf8))
        HStack(alignment: .top, spacing: 10) {
            ProviderIcon(item: item, size: 33)
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 8) {
                    Text(verbatim: item.name).fontWeight(.semibold).textSelection(.enabled)
                    Badge(config?.command == nil ? "HTTP" : tr("Comando local", "Local command"))
                }
                if !blocked.isEmpty { blockedTools(blocked) }
                if expanded || config == nil {
                    Text(verbatim: item.body).font(.callout.monospaced()).textSelection(.enabled)
                } else if let config {
                    let details = config.command.map { command in
                        ([command] + (config.args ?? []).map { String(reflecting: $0) }).joined(separator: " ")
                    } ?? item.summary
                    Text(verbatim: details).font(.callout.monospaced()).foregroundStyle(Color.muted)
                        .fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
                    if let variables = config.env ?? config.tokenEnv.map({ [$0] }), !variables.isEmpty {
                        Text(tr("Variáveis · ", "Variables · ") + variables.joined(separator: ", ")).font(.callout).textSelection(.enabled)
                    }
                }
            }
            Spacer(minLength: 4)
            if config != nil {
                Button(expanded ? tr("Resumo", "Summary") : "JSON", systemImage: expanded ? "list.bullet" : "curlybraces") {
                    expanded.toggle()
                }.buttonStyle(ActionStyle(.quiet, compact: true))
            }
        }
    }
}
