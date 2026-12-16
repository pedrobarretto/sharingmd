import Foundation

// Same [[id]] syntax as the web library. Pair backtick runs within paragraphs
// so examples, escaped brackets and unmatched delimiters behave like Markdown.
private let linkTokens = try! NSRegularExpression(pattern: #"\\[\\`\[]|`+|\[\[([a-z0-9_-]{1,64})\]\]"#)

func memoryLinks(_ body: String) -> [String] {
    guard body.contains("[[") else { return [] }
    var seen = Set<String>(), links: [String] = []
    var paragraph: [Substring] = []
    var fence: Substring?
    func scan() {
        guard !paragraph.isEmpty else { return }
        let text = paragraph.joined(separator: "\n") as NSString
        paragraph.removeAll(keepingCapacity: true)
        let tokens = linkTokens.matches(in: text as String, range: NSRange(location: 0, length: text.length))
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
                if (try? validateName(name, kind: .memories)) != nil, seen.insert(name).inserted {
                    links.append(name)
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
