import Foundation

// Same [[id]] syntax as the web library. Pair backtick runs within paragraphs
// so examples, escaped brackets and unmatched delimiters behave like Markdown.
private let linkTokens = try! NSRegularExpression(pattern: #"\\[\\`\[]|`+|\[\[([a-z0-9_-]{1,64})\]\]"#)

private func references(in body: String) -> [(name: String, span: NSRange)] {
    guard body.contains("[[") else { return [] }
    let text = body as NSString
    var links: [(String, NSRange)] = []
    var paragraph: [Substring] = []
    var fence: Substring?
    func scan() {
        guard let first = paragraph.first, let last = paragraph.last else { return }
        let span = NSRange(first.startIndex..<last.endIndex, in: body)
        paragraph.removeAll(keepingCapacity: true)
        let tokens = linkTokens.matches(in: body, range: span)
        var next = [Int: Int](), closing = [Int: Int]()
        for i in tokens.indices.reversed() {
            let range = tokens[i].range
            if text.character(at: range.location) == 96 {
                closing[i] = next[range.length]
                next[range.length] = i
            }
        }
        var i = 0
        while i < tokens.count {
            if let end = closing[i] { i = end + 1; continue }
            let match = tokens[i].range(at: 1)
            if match.location != NSNotFound {
                let name = text.substring(with: match)
                if (try? validateName(name, kind: .memories)) != nil {
                    links.append((name, tokens[i].range))
                }
            }
            i += 1
        }
    }

    for line in body.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline) {
        let start = line.dropFirst(line.prefix(3).prefix(while: { $0 == " " }).count)
        if let first = start.first, first == "`" || first == "~" {
            let marker = start.prefix { $0 == first }
            let rest = start.dropFirst(marker.count)
            if let open = fence {
                if first == open.first, marker.count >= open.count, rest.allSatisfy(\.isWhitespace) { fence = nil }
                continue
            }
            if marker.count >= 3, first == "~" || !rest.contains("`") {
                scan()
                fence = marker
                continue
            }
        }
        guard fence == nil else { continue }
        if line.allSatisfy(\.isWhitespace) { scan() } else { paragraph.append(line) }
    }
    scan()
    return links
}

func memoryLinks(_ body: String) -> [String] {
    var seen: Set<String> = []
    return references(in: body).compactMap { seen.insert($0.name).inserted ? $0.name : nil }
}

/// Format only references the graph recognizes. Source Markdown and code samples stay intact.
public func linkedMarkdown(_ body: String, titles: [String: String]) -> String {
    guard !titles.isEmpty else { return body }
    let result = NSMutableString(string: body)
    for (name, span) in references(in: body).reversed() {
        guard let title = titles[name] else { continue }
        let label = title.replacingOccurrences(of: #"([\\\[\]*_`~<>&!])"#, with: #"\\$1"#, options: .regularExpression)
        result.replaceCharacters(in: span, with: "[\(label)](sharingmd://memory/\(name))")
    }
    return result as String
}
