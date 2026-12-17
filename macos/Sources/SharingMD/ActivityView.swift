import SharingCore
import SwiftUI

struct ActivityView: View {
    let library: Library
    let agent: Agent
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var calls: [GatewayCall] = []
    @State private var revision = 0
    @State private var busy = true
    @State private var problem: String?

    private var average: Double {
        calls.reduce(0.0) { $0 + $1.durationMs } / Double(max(1, calls.count))
    }

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                Text(tr("Últimos 7 dias (UTC) · até 100 chamadas", "Last 7 days (UTC) · up to 100 calls"))
                    .foregroundStyle(Color.muted).font(.callout)
                Spacer()
                if busy { ProgressView().controlSize(.small) }
                Button(tr("Atualizar", "Refresh"), systemImage: "arrow.clockwise") { revision += 1 }
                    .controlSize(.large).disabled(busy)
            }
            if let problem {
                Notice(text: problem)
                Spacer()
            } else if !calls.isEmpty {
                HStack(spacing: 0) {
                    metric(tr("Chamadas", "Calls"), "\(calls.count)")
                    Divider()
                    metric(tr("Tempo médio", "Average time"), average.formatted(.number.precision(.fractionLength(0))) + " ms")
                    Divider()
                    metric(tr("Em cache", "Cached"), "\(calls.filter(\.cached).count)")
                    Divider()
                    metric(tr("Falhas", "Failures"), "\(calls.filter { !$0.ok }.count)")
                }.frame(height: 74).raisedSurface()
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(Array(calls.enumerated()), id: \.offset) { i, call in
                            if i > 0 { Divider() }
                            row(call)
                        }
                    }.padding(.horizontal, 14)
                }.raisedSurface()
            } else if busy {
                Spacer()
            } else {
                ContentUnavailableView {
                    Label(tr("Nenhuma chamada recente", "No recent calls"), systemImage: "waveform.path.ecg")
                } description: {
                    Text(tr("Apenas chamadas pelo gateway aparecem aqui. Em Acesso, confira se o gateway está ativo e reinicie \(agent.title) após aplicar alterações.", "Only gateway calls appear here. Under Access, check that the gateway is enabled and restart \(agent.title) after applying changes."))
                }
            }
        }
        .animation(reduced ? nil : .easeOut(duration: 0.16), value: busy)
        .task(id: revision) {
            busy = true
            problem = nil
            let store = library, selected = agent
            do { calls = try await Task.detached { try store.recentCalls(selected) }.value }
            catch { problem = error.localizedDescription }
            busy = false
        }
    }

    private func metric(_ title: String, _ value: String) -> some View {
        VStack(spacing: 4) {
            Text(value).font(.title2.weight(.semibold)).monospacedDigit().contentTransition(.numericText())
            Text(title).font(.callout).foregroundStyle(Color.muted)
        }.frame(maxWidth: .infinity)
    }

    private func row(_ call: GatewayCall) -> some View {
        HStack(spacing: 10) {
            Image(systemName: call.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
                .foregroundStyle(call.ok ? Color.connected : Color.red)
                .accessibilityLabel(call.ok ? tr("Sucesso", "Success") : tr("Falha", "Failure"))
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: call.tool).font(.body.monospaced()).lineLimit(1).help(call.tool)
                Text(verbatim: call.server).font(.callout).foregroundStyle(Color.muted).lineLimit(1)
            }
            Spacer()
            if call.cached {
                Text("Cache").font(.caption.bold()).foregroundStyle(Color.connected)
                    .padding(.horizontal, 7).padding(.vertical, 3)
                    .background(Color.connected.opacity(0.1), in: Capsule())
            }
            Text(call.durationMs.formatted(.number.precision(.fractionLength(0))) + " ms")
                .frame(minWidth: 68, alignment: .trailing)
            Text(call.date, format: .dateTime.day().month(.abbreviated).hour().minute())
                .foregroundStyle(Color.muted).font(.callout)
        }.monospacedDigit().padding(.vertical, 10)
    }
}
