import Foundation

/// An in-memory index of a specific library snapshot. Normalization happens once on refresh.
public struct LibrarySearch: Sendable {
    private struct Entry: Sendable {
        let item: Item
        let title: String
        let body: Data
    }

    private let entries: [Entry]
    public let items: [Item]
    public let grouped: [Kind: [Item]]

    public init(_ items: [Item]) {
        self.items = items
        grouped = Dictionary(grouping: items, by: \.kind)
        entries = items.map { item in
            Entry(item: item, title: MemoryGraph.normalize(item.title),
                  body: Data(MemoryGraph.normalize(item.body).utf8))
        }
    }

    /// Match all words, preferring exact identifiers and titles to matches deep in the body.
    public func results(_ query: String, kind: Kind? = nil) -> [Item] {
        let words = MemoryGraph.normalize(query).split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return kind.map { grouped[$0] ?? [] } ?? items }
        let phrase = words.joined(separator: " ")
        let terms = words.map { ($0, Data($0.utf8)) }
        var exact: [Item] = [], titles: [Item] = [], matches: [Item] = []
        for entry in entries where kind == nil || entry.item.kind == kind {
            if Task.isCancelled { return [] }
            let id = entry.item.name
            if id == phrase || entry.title == phrase {
                exact.append(entry.item)
            } else if words.allSatisfy({ id.contains($0) || entry.title.contains($0) }) {
                titles.append(entry.item)
            } else if terms.allSatisfy({ word, bytes in
                id.contains(word) || entry.title.contains(word) || entry.body.range(of: bytes) != nil
            }) {
                matches.append(entry.item)
            }
        }
        return exact + titles + matches
    }

    public func search(_ query: String, kind: Kind? = nil) async -> [Item] {
        let task = Task.detached(priority: .userInitiated) { results(query, kind: kind) }
        return await withTaskCancellationHandler { await task.value } onCancel: { task.cancel() }
    }
}

extension Item {
    /// Give matches deep in a document context, without exposing raw server JSON in a result list.
    public func excerpt(matching words: [String]) -> String {
        guard !words.isEmpty else { return summary }
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        let text = title + " " + summary
        for word in words where text.range(of: word, options: options) == nil {
            if name.range(of: word, options: options) != nil { return name + " · " + summary }
            if kind == .mcps { continue }
            guard let match = body.range(of: word, options: options) else { continue }
            let start = body.index(match.lowerBound, offsetBy: -20, limitedBy: body.startIndex) ?? body.startIndex
            let part = body[start...].prefix(160).split(whereSeparator: \.isWhitespace).joined(separator: " ")
            return (start > body.startIndex ? "…" : "") + part
        }
        return summary.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
}
