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
            Label(showActivity ? "Atividade do gateway" : "Acesso",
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
                    Text("Alterações valem só para este agente neste Mac. Cópias e servidores próprios do agente continuam disponíveis.")
                        .font(.callout).foregroundStyle(Color.muted)
                }
                .padding(3)
            }
        }
    }

    private var connection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Toggle(isOn: $draft.settings.gateway) {
                Label("Gateway local", systemImage: "point.3.connected.trianglepath.dotted").font(.headline)
            }.toggleStyle(.switch)
            if draft.settings.gateway {
                if let bundled = ManagedGateway.bundled, gatewayCLI == bundled.path {
                    HStack {
                        Label("CLI do app " + bundled.cliVersion + " · Node.js " + bundled.nodeVersion,
                              systemImage: "shippingbox")
                        Spacer()
                        Button("Escolher CLI externa…", action: chooseCLI).buttonStyle(ActionStyle())
                    }
                    Text("Ao revisar, o SharingMD instala o Node.js privado se necessário. A CLI e o Node.js acompanham as atualizações do app.")
                        .font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                } else {
                    if let bundled = ManagedGateway.bundled {
                        HStack {
                            Text("CLI externa · requer Node.js instalado").foregroundStyle(Color.muted)
                            Spacer()
                            Button("Usar CLI do app") { gatewayCLI = bundled.path }.buttonStyle(ActionStyle())
                        }
                    }
                    HStack {
                        TextField("/opt/homebrew/bin/sharingmd", text: $gatewayCLI)
                            .font(.body.monospaced()).textFieldStyle(.roundedBorder)
                            .autocorrectionDisabled().accessibilityLabel("Caminho absoluto da CLI")
                        Button("Escolher…", action: chooseCLI).buttonStyle(ActionStyle())
                    }
                }
                Divider()
                Picker("Cache de leituras elegíveis", selection: $draft.settings.cacheSeconds) {
                    Text("Desativado").tag(0)
                    Text("1 min").tag(60)
                    Text("5 min").tag(300)
                }
                .pickerStyle(.segmented)
                ToolRules(server: "sharingmd", denied: $draft.settings.denied)
            } else {
                Text("Conexão direta pelo app, sem Node.js. Cada agente faz seu próprio login. Ative o gateway para compartilhar logins e controlar as ferramentas.")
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
                    Text("\(options.filter { !disabled.wrappedValue.contains($0.name) }.count) de \(options.count)")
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
        picker.prompt = "Escolher"
        picker.message = "Selecione o executável sharingmd instalado neste Mac."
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
                        Button("Permitir") {
                            denied[server]?.removeAll { $0 == tool }
                            if denied[server]?.isEmpty == true { denied.removeValue(forKey: server) }
                        }.buttonStyle(.link)
                    }
                }
                HStack {
                    TextField("Nome exato da ferramenta", text: $name)
                        .autocorrectionDisabled().textFieldStyle(.roundedBorder)
                    Button("Bloquear") {
                        denied[server, default: []].append(name)
                        name = ""
                    }.disabled(!AgentAccess.validTool(name) || rules.contains(name))
                }
                Text(server == "sharingmd" ? "search_memories, search_skills, read_memory, save_memory" : "Use o nome original exibido em Atividade.")
                    .font(.caption).foregroundStyle(Color.muted)
            }.padding(.top, 6)
        } label: {
            Text("Ferramentas bloqueadas em \(server) · \(rules.count)").foregroundStyle(Color.actionInk)
        }
    }
}
