import Foundation

extension Library {
    public func approvedSkills(_ agent: Agent) throws -> [Item] {
        try locked {
            let disabled = Set(try profiles(readFile(accessFile))[agent.id]?.disabledSkills ?? [])
            guard let data = try readFile(home.appendingPathComponent(agent.id + ".json")),
                  let manifest = try JSONSerialization.jsonObject(with: data) as? Object,
                  let approved = manifest["skills"] as? [String: String] else { return [] }
            return approved.compactMap { name, version -> Item? in
                guard !disabled.contains(name), let item = try? load(.skills, name),
                      item.version == version else { return nil }
                return item
            }.sorted { $0.modified == $1.modified ? $0.name < $1.name : $0.modified > $1.modified }
        }
    }
}

// Keep the same UTF-16 budget as the JS clients without splitting surrogate pairs.
private func clip(_ text: NSString, _ offset: Int, _ length: Int) -> String {
    var start = offset, end = min(text.length, offset + length)
    if start < end, (0xdc00...0xdfff).contains(text.character(at: start)) { start += 1 }
    if end > start, (0xd800...0xdbff).contains(text.character(at: end - 1)) { end -= 1 }
    return text.substring(with: NSRange(location: start, length: end - start))
}

private func fold(_ text: String) -> String {
    text.lowercased().folding(options: .diacriticInsensitive, locale: nil)
}

// Mirror src/context.js. Keep the original excerpt separate from the folded search key.
private struct Document {
    let version: String
    let label: String
    let full: String
    var chunks: [(excerpt: String, key: String)] = []

    init(_ item: Item) throws {
        version = item.version
        label = fold(item.kind == .skills ? item.summary : item.title)
        full = item.name + " " + label + " " + fold(item.body)
        let text = item.kind == .skills ? try SkillDocument(item.body).markdown : item.body
        var section = ""
        func flush() {
            let text = section as NSString
            for start in stride(from: 0, to: text.length, by: 160) {
                let excerpt = clip(text, start, 240)
                chunks.append((excerpt, fold(excerpt)))
                if start + 240 >= text.length { break }
            }
            section = ""
        }
        for line in text.split(whereSeparator: \.isNewline) {
            let start = line.dropFirst(line.prefix(3).prefix { $0 == " " }.count)
            if start.first == "#", section.utf16.count >= 80, start.range(of: #"^#{1,6}[ \t]"#, options: .regularExpression) != nil { flush() }
            let compact = line.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            if compact.isEmpty { continue }
            if !section.isEmpty { section += " " }
            section += compact
        }
        flush()
    }

    func match(_ id: String, _ terms: [String]) -> (Int, String)? {
        guard terms.allSatisfy({ full.contains($0) }) else { return nil }
        func hits(_ text: String) -> Int { terms.filter { text.contains($0) }.count }
        var best = 0, excerpt = chunks.first?.excerpt ?? ""
        for chunk in chunks {
            if best == terms.count { break }
            let count = hits(chunk.key)
            if count > best { best = count; excerpt = chunk.excerpt }
        }
        let exact = terms.joined(separator: " ")
        let bonus = id == exact || label == exact ? terms.count * 10 : 0
        return (bonus + hits(id) * 4 + hits(label) * 3 + best, excerpt)
    }
}

public final class ContextIndex {
    private var docs: [String: Document] = [:]
    public init() {}

    public func search(_ items: [Item], query: String, offset: Int) throws -> [String: Any] {
        guard query.utf16.count <= 256 else { throw Failure(tr("Use até 256 caracteres na busca.", "Use up to 256 characters for search.")) }
        var seen = Set<String>()
        let terms = fold(query).split(whereSeparator: \.isWhitespace).map(String.init).filter { seen.insert($0).inserted }
        var current: [String: Document] = [:], incoming: [String: [String]] = [:]
        var matches: [(item: Item, score: Int, excerpt: String)] = []
        for item in items {
            let doc: Document
            if let cached = docs[item.id], cached.version == item.version { doc = cached }
            else { doc = try Document(item) }
            current[item.id] = doc
            for id in item.links where id != item.name && (incoming[id]?.count ?? 0) < 3 {
                incoming[id, default: []].append(item.name)
            }
            if let (score, excerpt) = doc.match(item.name, terms) { matches.append((item, score, excerpt)) }
        }
        docs = current
        matches.sort { $0.score > $1.score }
        let page = matches.dropFirst(max(0, offset)).prefix(30).map { item, _, excerpt -> [String: Any] in
            var row: [String: Any] = ["id": item.name, "version": item.version, "excerpt": excerpt,
                                      "modified": item.modified.timeIntervalSince1970 * 1000]
            if item.kind == .skills {
                row["description"] = clip(item.summary as NSString, 0, 320)
            } else {
                row["title"] = item.title
                let links = item.links.filter { $0 != item.name && current["memories/" + $0] != nil }
                if !links.isEmpty { row["links"] = Array(links.prefix(3)) }
                row["backlinks"] = incoming[item.name]
            }
            return row
        }
        return ["total": matches.count, "items": page]
    }
}
