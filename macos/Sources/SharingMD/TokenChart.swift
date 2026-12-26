import SwiftUI
import Charts
import SharingCore

private struct TokenDay: Identifiable {
    let id: Date
    let tokens: TokenUsage
}

private struct Segment: Identifiable {
    let id: String
    let amount: Int
    let color: Color
}

/// Hovering a day scopes the total and breakdown together, without attributing usage to a single MCP.
struct TokenChart: View {
    private let days: [TokenDay]
    private let total: TokenUsage
    private let agents: [Agent: TokenUsage]
    @Environment(\.accessibilityReduceMotion) private var reduced
    @State private var selection: Int?

    init(report: UsageReport) {
        days = report.days.map { date in
            let tokens = report.tokens.values.compactMap { $0[date] }.reduce(into: TokenUsage(), +=)
            return TokenDay(id: date, tokens: tokens)
        }
        total = days.map(\.tokens).reduce(into: TokenUsage(), +=)
        agents = report.tokens.mapValues { $0.values.reduce(into: TokenUsage(), +=) }
    }

    private var selected: TokenDay? {
        guard let selection, days.indices.contains(selection) else { return nil }
        return days[selection]
    }

    var body: some View {
        let usage = selected?.tokens ?? total
        VStack(spacing: 16) {
            HStack(spacing: 20) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        Text(tr("Tokens consumidos", "Tokens used")).font(.headline)
                        Spacer(minLength: 4)
                        if let selected {
                            Text(selected.id, format: .dateTime.day().month(.wide)).foregroundStyle(Color.actionInk)
                        } else {
                            Text(tr("\(days.count) dias", "\(days.count) days")).foregroundStyle(Color.muted)
                        }
                    }
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text(usage.total, format: .number)
                            .font(.system(size: 32, weight: .semibold, design: .rounded))
                            .contentTransition(.numericText())
                        Text(tr("\(usage.requests) requisições", "\(usage.requests) requests"))
                            .foregroundStyle(Color.muted).font(.callout)
                    }
                    .lineLimit(1).minimumScaleFactor(0.72).monospacedDigit()
                    timeline
                }
                Divider()
                breakdown(usage)
                    .frame(minWidth: 165, idealWidth: 209, maxWidth: 220)
                    .layoutPriority(-1)
            }
            Divider()
            HStack(spacing: 20) {
                ForEach(Agent.allCases) { agent in
                    if let count = agents[agent] {
                        HStack(spacing: 6) {
                            ProviderIcon(agent: agent, size: 19)
                            Text(agent.title).foregroundStyle(Color.muted)
                            Text(count.total, format: .number).fontWeight(.medium).monospacedDigit()
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: "info.circle").foregroundStyle(Color.muted)
                    .accessibilityLabel(explanation).help(explanation)
            }
            .font(.callout)
        }
        .padding(18).raisedSurface(radius: 16)
        .animation(reduced ? nil : .easeOut(duration: 0.16), value: selection)
    }

    private var explanation: String {
        tr("Dados das sessões, por requisição. Entrada inclui a criação de cache. As leituras de cache são contadas uma vez. Os totais por agente cobrem todo o período.",
           "Session counts per request. Input includes cache creation. Cache reads are counted once. Agent totals span the entire period.")
    }

    private var timeline: some View {
        let largest = days.map(\.tokens.total).max() ?? 0
        let indices = Array(days.indices)
        let labels = indices.count == 7 ? indices : [0, 6, 12, 18, 24, 29]
        return Chart(indices, id: \.self) { index in
            let day = days[index]
            let x = PlottableValue.value(tr("Dia", "Day"), index)
            let y = PlottableValue.value("Tokens", day.tokens.total)
            AreaMark(x: x, y: y)
                .interpolationMethod(.monotone)
                .foregroundStyle(LinearGradient(colors: [.vermilion.opacity(0.32), .vermilion.opacity(0.01)],
                                                startPoint: .top, endPoint: .bottom))
                .accessibilityHidden(true)
            LineMark(x: x, y: y)
                .interpolationMethod(.monotone)
                .lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round))
                .foregroundStyle(Color.vermilion)
                .accessibilityLabel(Text(day.id, format: .dateTime.day().month()))
                .accessibilityValue(Text("\(day.tokens.total) tokens"))
            if selection == index {
                RuleMark(x: x)
                    .foregroundStyle(Color.muted.opacity(0.7))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [3]))
                    .accessibilityHidden(true)
            }
            if selection == index || days.count == 7 {
                PointMark(x: x, y: y)
                    .symbolSize(selection == index ? 93 : 42)
                    .foregroundStyle(Color.surface)
                    .accessibilityHidden(true)
                PointMark(x: x, y: y)
                    .symbolSize(selection == index ? 53 : 18)
                    .foregroundStyle(Color.vermilion)
                    .accessibilityHidden(true)
            }
        }
        .chartYScale(domain: 0...max(1, largest + largest / 10))
        .chartXScale(range: .plotDimension(startPadding: 14, endPadding: 14))
        .chartXAxis {
            AxisMarks(values: labels) { axis in
                if let i = axis.as(Int.self), days.indices.contains(i) {
                    AxisValueLabel(centered: false, collisionResolution: .disabled) {
                        Text(days[i].id, format: .dateTime.day().month(.twoDigits))
                            .font(.caption).foregroundStyle(selection == i ? Color.actionInk : Color.muted)
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 4)) { axis in
                AxisGridLine(stroke: StrokeStyle(dash: [3, 4])).foregroundStyle(Color.hairline)
                if let value = axis.as(Int.self) {
                    AxisValueLabel { Text(value, format: .number.notation(.compactName)).font(.caption) }
                }
            }
        }
        .chartXSelection(value: $selection)
        .frame(height: 137)
    }

    private func breakdown(_ usage: TokenUsage) -> some View {
        let segments = [
            Segment(id: tr("Entrada", "Input"), amount: usage.input, color: .vermilion),
            Segment(id: tr("Cache", "Cached"), amount: usage.cached, color: .connected),
            Segment(id: tr("Saída", "Output"), amount: usage.output, color: .indigo)
        ]
        let rate = usage.total == 0 ? "—" : (Double(usage.cached) / Double(usage.total)).formatted(.percent.precision(.fractionLength(0)))
        return VStack(spacing: 8) {
            Chart(segments) { segment in
                if segment.amount > 0 {
                    SectorMark(angle: .value("Tokens", segment.amount), innerRadius: .ratio(0.76), angularInset: 1.5)
                        .cornerRadius(3).foregroundStyle(segment.color)
                }
            }
            .chartBackground { _ in
                VStack(spacing: 1) {
                    Text(rate).font(.title2.bold()).monospacedDigit().contentTransition(.numericText())
                    Text(tr("em cache", "cached")).font(.caption).foregroundStyle(Color.muted)
                }
            }
            .frame(height: 116)
            .accessibilityLabel(tr("Parcela do total em cache", "Cached share of tokens"))
            .accessibilityValue(rate)
            .help(tr("Percentual dos tokens que vieram do cache.", "Share of tokens served from cache."))
            ForEach(segments) { segment in
                HStack(spacing: 7) {
                    Circle().fill(segment.color).frame(width: 8, height: 8)
                    Text(segment.id).foregroundStyle(Color.muted)
                    Spacer(minLength: 4)
                    Text(segment.amount, format: .number).fontWeight(.medium).monospacedDigit()
                }
                .font(.callout).accessibilityElement(children: .combine)
            }
        }
    }
}
