import AppKit
import SwiftUI
import SharingCore

struct AgentSettings: View {
    let library: Library
    let items: [Item]
    @Binding var draft: AccessDraft
    @Binding var gatewayCLI: String
    @Binding var activity: Bool

    var body: some View {
        ChoiceBar(values: [false, true], selection: $activity) { showActivity in
            Label(showActivity ? tr("Atividade do gateway", "Gateway activity") : tr("Acesso", "Access"),
                  systemImage: showActivity ? "waveform.path.ecg" : "slider.horizontal.3")
        }

        if activity {
            ActivityView(library: library, agent: draft.agent)
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    connection
                    resources(.mcps, disabled: $draft.settings.disabledServers)
                    resources(.skills, disabled: $draft.settings.disabledSkills)
                    Text(tr("Alterações valem só para este agente neste Mac. Cópias e servidores próprios do agente continuam disponíveis.", "Changes apply only to this agent on this Mac. The agent’s own copies and servers remain available."))
                        .font(.callout).foregroundStyle(Color.muted)
                }
                .padding(3)
            }
        }
    }

    private var connection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Toggle(isOn: $draft.settings.gateway) {
                Label(tr("Gateway local", "Local gateway"), systemImage: "point.3.connected.trianglepath.dotted").font(.headline)
            }.toggleStyle(.switch)
            if draft.settings.gateway {
                Text(tr("Uma conexão para todos os MCPs. As skills ficam na biblioteca e o agente lê as instruções quando precisa.", "One connection for all MCP servers. Skills stay in the library and the agent reads instructions on demand."))
                    .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                if let bundled = ManagedGateway.bundled, gatewayCLI == bundled.path {
                    HStack {
                        Label(tr("CLI do app ", "Bundled CLI ") + bundled.cliVersion + " · Node.js " + bundled.nodeVersion,
                              systemImage: "shippingbox")
                        Spacer()
                        Button(tr("Escolher CLI externa…", "Choose external CLI…"), action: chooseCLI).buttonStyle(ActionStyle())
                    }
                    Text(tr("Ao revisar, o SharingMD instala o Node.js privado se necessário. A CLI e o Node.js acompanham as atualizações do app.", "During review, SharingMD installs a private copy of Node.js if necessary. The CLI and Node.js update with the app."))
                        .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                } else {
                    if let bundled = ManagedGateway.bundled {
                        HStack {
                            Text(tr("CLI externa · requer Node.js instalado", "External CLI · requires Node.js")).foregroundStyle(Color.muted)
                            Spacer()
                            Button(tr("Usar CLI do app", "Use bundled CLI")) { gatewayCLI = bundled.path }.buttonStyle(ActionStyle())
                        }
                    }
                    HStack {
                        TextField("/opt/homebrew/bin/sharingmd", text: $gatewayCLI)
                            .font(.body.monospaced()).textFieldStyle(.roundedBorder)
                            .autocorrectionDisabled().accessibilityLabel(tr("Caminho absoluto da CLI", "Absolute CLI path"))
                        Button(tr("Escolher…", "Choose…"), action: chooseCLI).buttonStyle(ActionStyle())
                    }
                }
                Divider()
                Picker(tr("Cache de leituras elegíveis", "Cache eligible reads"), selection: $draft.settings.cacheSeconds) {
                    Text(tr("Desativado", "Off")).tag(0)
                    Text("1 min").tag(60)
                    Text("5 min").tag(300)
                }
                .pickerStyle(.segmented)
                ToolRules(server: "sharingmd", denied: $draft.settings.denied)
            } else {
                Text(tr("O app copia as skills e configura os servidores em cada agente, sem Node.js. Cada agente faz seu próprio login.", "The app copies skills and configures servers in each agent without Node.js. Each agent signs in separately."))
                    .foregroundStyle(Color.muted)
            }
        }.padding(16).raisedSurface()
    }

    @ViewBuilder private func resources(_ kind: Kind, disabled: Binding<[String]>) -> some View {
        let options = items.filter { $0.kind == kind }
        if !options.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Label(kind.title, systemImage: kind.symbol).font(.headline)
                    Spacer()
                    Text(tr("\(options.filter { !disabled.wrappedValue.contains($0.name) }.count) de \(options.count)", "\(options.filter { !disabled.wrappedValue.contains($0.name) }.count) of \(options.count)"))
                        .monospacedDigit().foregroundStyle(Color.muted)
                }
                ForEach(options) { item in
                    Divider()
                    Toggle(isOn: Binding(get: { !disabled.wrappedValue.contains(item.name) }, set: { enabled in
                        disabled.wrappedValue.removeAll { $0 == item.name }
                        if !enabled { disabled.wrappedValue.append(item.name) }
                    })) {
                        HStack(spacing: 10) {
                            if kind == .mcps { ProviderIcon(endpoint: item.summary, size: 30) }
                            VStack(alignment: .leading, spacing: 3) {
                                Text(verbatim: item.name).fontWeight(.medium)
                                Text(verbatim: item.summary).lineLimit(1).font(.callout).foregroundStyle(Color.muted)
                            }
                        }
                    }.toggleStyle(.switch).controlSize(.small)
                    if kind == .mcps && draft.settings.gateway && !disabled.wrappedValue.contains(item.name) {
                        ToolRules(server: item.name, denied: $draft.settings.denied)
                    }
                }
            }.padding(16).raisedSurface()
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

    var body: some View {
        let rules = denied[server] ?? []
        DisclosureGroup {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(Set(rules)).sorted(), id: \.self) { tool in
                    HStack {
                        Text(verbatim: tool).font(.body.monospaced())
                        Spacer()
                        Button(tr("Permitir", "Allow")) {
                            denied[server]?.removeAll { $0 == tool }
                            if denied[server]?.isEmpty == true { denied.removeValue(forKey: server) }
                        }.buttonStyle(.link)
                    }
                }
                HStack {
                    TextField(tr("Nome exato da ferramenta", "Exact tool name"), text: $name)
                        .autocorrectionDisabled().textFieldStyle(.roundedBorder)
                    Button(tr("Bloquear", "Block")) {
                        denied[server, default: []].append(name)
                        name = ""
                    }.disabled(!AgentAccess.validTool(name) || rules.contains(name))
                }
                Text(server == "sharingmd" ? "search_memories, search_skills, read_skill, read_memory, save_memory" : tr("Use o nome original exibido em Atividade.", "Use the original name shown in Activity."))
                    .font(.caption).foregroundStyle(Color.muted)
            }.padding(.top, 6)
        } label: {
            Text(tr("Ferramentas bloqueadas em \(server) · \(rules.count)", "Blocked tools on \(server) · \(rules.count)")).foregroundStyle(Color.actionInk)
        }
    }
}
