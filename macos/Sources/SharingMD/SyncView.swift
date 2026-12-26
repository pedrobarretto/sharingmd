import SharingCore
import SwiftUI

struct SyncView: View {
    let library: Library
    let lastChecked: Date?
    let issue: String?
    var checks = ConnectionChecks()
    @AppStorage("automaticSync") private var automaticSync = false
    @State private var remote = ""
    @State private var saved: SyncDetails?
    @FocusState private var focused: Bool
    @Binding var busy: Bool
    let didSync: () -> Void
    @State private var confirmation = false
    @State private var message: String?

    @State private var success = false

    private var target: String { remote.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(tr("Sincronização por Git", "Git sync"))
                        .font(.system(size: 23, weight: .semibold)).tracking(-0.6)
                    if let date = saved?.lastSync {
                        HStack(spacing: 4) {
                            Text(tr("Última sincronização", "Last sync"))
                            Text(date, format: .dateTime.day().month(.abbreviated).hour().minute())
                        }.foregroundStyle(Color.muted)
                    }
                }
                Spacer()
                if busy { BusyMark() }
                Button(busy ? tr("Sincronizando…", "Syncing…") : tr("Revisar sincronização", "Review sync"),
                       systemImage: "arrow.triangle.2.circlepath") {
                    do {
                        try library.validateRemote(target)
                        confirmation = true
                    } catch { message = error.localizedDescription; success = false }
                }
                .disabled(target.isEmpty || checks.testingRemote).primaryActionStyle()
            }
            Divider()
            ScrollView {
                VStack(alignment: .leading, spacing: 17) {
                    if let message {
                        Notice(text: message, success: success, close: { self.message = nil })
                    }
                    address
                    Divider()
                    Toggle(isOn: $automaticSync) {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(tr("Sincronizar automaticamente", "Sync automatically")).font(.headline)
                            Text(automaticSync
                                 ? tr("Após a primeira sincronização, o app aberto envia mudanças e verifica o remoto a cada minuto. Isso inclui exclusões.",
                                      "After the first sync, the open app sends changes and checks the remote every minute, including deletions.")
                                 : tr("Você revisa cada sincronização antes de enviar e receber mudanças, inclusive exclusões.",
                                      "Review each sync before sending and receiving changes, including deletions."))
                                .foregroundStyle(Color.muted).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
                        }
                    }.toggleStyle(SwitchStyle())
                    if let lastChecked {
                        HStack(spacing: 5) {
                            Label(tr("Última verificação", "Last checked"), systemImage: "clock")
                            Text(lastChecked, format: .dateTime.hour().minute().second())
                        }.font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
                    }
                    Divider()
                    HStack(alignment: .top, spacing: 9) {
                        Image(systemName: "lock").foregroundStyle(Color.muted)
                        Text(tr("Use o mesmo repositório privado em todos os dispositivos. Revise novos MCPs e skills em Agentes. Os logins pareados ficam criptografados. A fusão de conexões diretas sem login exige verificação do gateway e backup local.",
                                "Use the same private repository on each device. Review new MCPs and skills under Agents. Paired sign-ins stay encrypted. Direct connections without a sign-in are merged after a gateway check and a local backup."))
                            .lineSpacing(3).font(.callout).foregroundStyle(Color.muted).fixedSize(horizontal: false, vertical: true)
                    }
                }.padding(.horizontal, 2).padding(.bottom, 10)
            }
        }
        .disabled(busy)
        .task {
            do {
                saved = try library.syncDetails()
                remote = saved?.remote ?? ""
                message = issue
            } catch { message = error.localizedDescription }
        }
        .sheet(isPresented: $confirmation) {
            ConfirmAction(title: tr("Sincronizar esta biblioteca?", "Sync this library?"),
                          message: tr("Ao confirmar, o Git envia e recebe memórias, skills, MCPs e exclusões entre os dispositivos.\n\n",
                                      "Git will send and receive memories, skills, MCPs and deletions across your devices.\n\n") + target,
                          button: tr("Sincronizar agora", "Sync now"), destructive: false,
                          onCancel: { confirmation = false }, onConfirm: { confirmation = false; sync() })
        }
    }

    private var address: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(tr("Repositório privado", "Private repository")).font(.headline)
            HStack(spacing: 10) {
                TextField(tr("usuario@servidor:sharingmd.git", "user@host:sharingmd.git"), text: $remote)
                    .font(.system(.body, design: .monospaced))
                    .accessibilityLabel(tr("Repositório remoto", "Remote repository"))
                    .autocorrectionDisabled().focused($focused).fieldSurface(focused: focused)
                    .onChange(of: remote) { old, _ in if !old.isEmpty { message = nil } }
                    .onSubmit(test)
                Button(action: test) {
                    HStack(spacing: 8) {
                        if checks.testingRemote { BusyMark() }
                        Text(checks.testingRemote ? tr("Testando…", "Testing…") : tr("Testar acesso", "Test access"))
                    }
                }.buttonStyle(ActionStyle())
                    .disabled(checks.testingRemote || target.isEmpty)
                    .help(tr("Verifica a leitura do Git sem sincronizar.", "Check read access without syncing."))
            }
            if let check = checks.git, check.target == target {
                if let issue = check.issue { Notice(text: issue, tone: .warning) }
                else {
                    HStack(spacing: 8) {
                        Badge(check.label, check.result == .noMain ? .warning : .success, dot: true)
                        Text(check.date, format: .dateTime.hour().minute().second())
                        Text("· " + check.duration.latency)
                        if case .main(let latest) = check.result, saved?.remote == target {
                            Text(latest == saved?.revision ? tr("· Mesmo commit", "· Same commit") : tr("· Commit diferente", "· Different commit"))
                        }
                    }.font(.callout.monospacedDigit()).foregroundStyle(Color.muted)
                }
            }
            Text(tr("Use SSH ou HTTPS com o Git já autorizado neste Mac. Deixe senhas e tokens fora do endereço.",
                    "Use SSH or HTTPS with Git already authorized on this Mac. Leave passwords and tokens out of the address."))
                .foregroundStyle(Color.muted).font(.callout).fixedSize(horizontal: false, vertical: true)
            if let saved, target != saved.remote && automaticSync {
                Notice(text: tr("A sincronização automática continua usando o endereço anterior até você sincronizar com o novo.",
                                "Automatic sync uses the saved address until you sync with the new one."), tone: .warning)
            }
        }
    }

    private func test() {
        guard !target.isEmpty, !busy else { return }
        let address = target
        Task { await checks.checkGit(address, library: library) }
    }

    private func sync() {
        busy = true
        message = nil
        success = false
        let store = library, target = self.target
        Task {
            defer { busy = false }
            do {
                await Task.detached {
                    _ = try? store.reconcileLogins(renewOnly: true)
                }.value
                try await store.perform { try $0.sync(target) }
                checks.didSync(target)
                saved = try store.syncDetails()
                didSync()
                let merged = try await Task.detached { try store.reconcileLogins() }.value
                success = true
                message = merged.isEmpty ? tr("Biblioteca sincronizada.", "Library synced.")
                    : tr("Conexões mescladas · ", "Merged connections · ") + merged.joined(separator: ", ") + tr(". Reinicie os agentes.", ". Restart your agents.")
            } catch { message = error.localizedDescription }
        }
    }
}
