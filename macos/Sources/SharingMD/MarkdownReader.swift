import SharingCore
import SwiftUI

// Preserve Foundation's inline attributes and group runs by their enclosing block.
struct MarkdownReader: View {
    let source: String
    var titles: [String: String] = [:]
    var visit: ((String) -> Void)?
    private struct Input: Equatable {
        let source: String
        let titles: [String: String]
    }
    @State private var blocks: [Block]?

    struct Block: Identifiable {
        let id: Int
        var text: AttributedString
        var heading: Int?
        var code = false
        var quote = false
        var divider = false
        var depth = 0
        var marker = ""
    }

    nonisolated static func parse(_ source: String) -> [Block] {
        guard let markdown = try? AttributedString(markdown: source) else { return [] }
        var blocks: [Block] = []
        var seen: Set<Int> = []
        for (intent, range) in markdown.runs[\.presentationIntent] {
            guard let intent, let first = intent.components.first else { continue }
            var block = Block(id: first.identity, text: AttributedString(markdown[range]))
            var listItem = false
            for part in intent.components {
                switch part.kind {
                case .header(let level): block.heading = level
                case .codeBlock: block.code = true
                case .blockQuote: block.quote = true
                case .thematicBreak: block.divider = true
                case .listItem(let ordinal):
                    if !listItem && seen.insert(part.identity).inserted { block.marker = "\(ordinal)." }
                    block.depth += 1
                    listItem = true
                case .unorderedList:
                    if block.depth == 1 && !block.marker.isEmpty { block.marker = "•" }
                default: break
                }
            }
            blocks.append(block)
        }
        return blocks
    }

    var body: some View {
        LazyVStack(alignment: .leading, spacing: 12) {
            if blocks == nil {
                BusyMark().accessibilityLabel(tr("Formatando Markdown", "Formatting Markdown"))
            } else if blocks?.isEmpty == true {
                Text(verbatim: source)
            }
            ForEach(blocks ?? []) { block in
                if block.divider { Divider() }
                else {
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if block.quote { Rectangle().fill(Color.vermilion).frame(width: 3) }
                        if block.depth > 0 {
                            Text(block.marker).foregroundStyle(Color.actionInk).frame(minWidth: 18)
                        }
                        if block.code {
                            ScrollView(.horizontal) {
                                Text(verbatim: String(block.text.characters).trimmingCharacters(in: .newlines))
                                    .font(.system(size: 13, design: .monospaced)).lineSpacing(4).padding(12)
                            }
                            .background(Color.paper, in: RoundedRectangle(cornerRadius: 8))
                        } else {
                            Text(block.text)
                                .font(block.heading.map { .system(size: $0 == 1 ? 23 : $0 == 2 ? 19 : 16, weight: .semibold) }
                                      ?? .system(size: 15))
                                .lineSpacing(5).fixedSize(horizontal: false, vertical: true)
                                .foregroundStyle(block.quote ? Color.muted : Color.ink)
                        }
                    }
                    .padding(.leading, CGFloat(max(0, block.depth - 1)) * 18)
                    .padding(.top, block.heading == nil ? 0 : 6)
                }
            }
        }
        .environment(\.openURL, OpenURLAction { url in
            if url.scheme == "sharingmd", url.host == "memory", let visit,
               titles[url.lastPathComponent] != nil {
                visit(url.lastPathComponent)
                return .handled
            }
            return ["https", "http"].contains(url.scheme?.lowercased() ?? "") ? .systemAction : .discarded
        })
        .task(id: Input(source: source, titles: titles)) {
            let text = source, links = titles
            let parsed = await Task.detached { Self.parse(linkedMarkdown(text, titles: links)) }.value
            if !Task.isCancelled { blocks = parsed }
        }
    }
}
