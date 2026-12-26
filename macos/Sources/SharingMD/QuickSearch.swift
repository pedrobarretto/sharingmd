import SharingCore
import SwiftUI

struct QuickSearch: View {
    let index: LibrarySearch
    var navigate: (Page) -> Void = { _ in }
    let open: (Item) -> Void
    @State private var text = ""
    @State private var hits: [Match] = []
    @State private var resultQuery: String?
    @State private var pendingOpen: String?
    @State private var cursor = 0
    @FocusState private var typing: Bool
    @Environment(\.dismiss) private var dismiss

    private enum Match: Identifiable {
        case item(Item), page(Page)

        var id: String {
            switch self {
            case .item(let item): item.id
            case .page(let page): "page/" + page.title
            }
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Image(systemName: "magnifyingglass").font(.title3).foregroundStyle(Color.muted)
                TextField(tr("Buscar na biblioteca ou ir para uma tela…", "Search the library or go to a page…"), text: $text)
                    .font(.system(size: 16)).textFieldStyle(.plain).focused($typing).autocorrectionDisabled()
                    .onSubmit {
                        if resultQuery != text { pendingOpen = text }
                        else if hits.indices.contains(cursor) { choose(hits[cursor]) }
                    }
                    .onKeyPress(.upArrow) { move(-1) }
                    .onKeyPress(.downArrow) { move(1) }
                Button("esc") { dismiss() }.buttonStyle(ActionStyle(.quiet, compact: true)).keyboardShortcut(.cancelAction)
            }.padding(.horizontal, 18).frame(height: 60)
            Divider()
            if resultQuery == nil {
                LoadingRows(label: tr("Buscando…", "Searching…")).padding(20)
            } else if hits.isEmpty {
                EmptyState(symbol: "magnifyingglass", title: tr("Nenhum resultado", "No matches"),
                           detail: tr("Busque pelo nome ou por um trecho do conteúdo.", "Try a name or a phrase from the file."))
                    .frame(maxHeight: .infinity)
            } else {
                results
            }
            Divider()
            HStack {
                Label(tr("Neste Mac", "On this Mac"), systemImage: "lock")
                Spacer()
                Text(tr("↑ ↓  Navegar      ↵  Abrir", "↑ ↓  Navigate      ↵  Open"))
            }.font(.callout).foregroundStyle(Color.muted).padding(14)
        }
        .frame(width: 596, height: 430).background(Color.surface).foregroundStyle(Color.ink)
        .onAppear { typing = true }
        .task(id: text) {
            let query = text
            let phrase = query.trimmingCharacters(in: .whitespacesAndNewlines)
            let found = await index.search(phrase)
            guard !Task.isCancelled, query == text else { return }
            let pages = Page.allCases.filter { phrase.isEmpty || $0.title.localizedStandardContains(phrase) }
            let files = phrase.isEmpty ? Array(found.prefix(6)) : found
            hits = files.map(Match.item) + pages.map(Match.page)
            resultQuery = query
            cursor = 0
            if pendingOpen == query, let first = hits.first { choose(first) }
            pendingOpen = nil
        }
    }

    private var results: some View {
        VStack(spacing: 0) {
            HStack {
                Text(text.isEmpty ? tr("Acesso rápido", "Quick access") : tr("Resultados", "Results"))
                    .fontWeight(.medium)
                Spacer()
                Text(hits.count, format: .number).monospacedDigit()
            }.foregroundStyle(Color.muted).padding(.horizontal, 20).padding(.top, 14).padding(.bottom, 6)
            ScrollViewReader { scroll in
                ScrollView {
                    LazyVStack(spacing: 2) {
                        ForEach(Array(hits.enumerated()), id: \.element.id) { i, match in
                            Button { choose(match) } label: {
                                HStack(spacing: 10) {
                                    switch match {
                                    case .item(let item):
                                        let preview = PreviewText(item: item, query: resultQuery ?? "")
                                        ProviderIcon(item: item, size: 32)
                                        VStack(alignment: .leading, spacing: 3) {
                                            preview.title.fontWeight(.medium).lineLimit(1)
                                            preview.summary.font(.callout).lineLimit(1).foregroundStyle(Color.muted)
                                        }
                                        Spacer()
                                        Badge(item.kind.title)
                                    case .page(let page):
                                        Image(systemName: page.symbol).font(.system(size: 15)).frame(width: 32, height: 32)
                                            .foregroundStyle(Color.muted)
                                        Text(page.title).fontWeight(.medium)
                                        Spacer()
                                        Image(systemName: "arrow.up.right").foregroundStyle(Color.muted).padding(.trailing, 6)
                                    }
                                }.padding(9).contentShape(Rectangle())
                            }
                            .buttonStyle(SidebarStyle(selected: cursor == i))
                            .accessibilityAddTraits(cursor == i ? .isSelected : [])
                            .id(match.id)
                        }
                    }.padding(9)
                }.onChange(of: hits.indices.contains(cursor) ? hits[cursor].id : nil) { _, id in
                    if let id { scroll.scrollTo(id) }
                }
            }
        }
    }

    private func move(_ by: Int) -> KeyPress.Result {
        guard !hits.isEmpty else { return .ignored }
        cursor = (cursor + by + hits.count) % hits.count
        return .handled
    }

    private func choose(_ match: Match) {
        dismiss()
        switch match {
        case .item(let item): open(item)
        case .page(let page): navigate(page)
        }
    }
}

private struct PreviewText {
    let title: Text
    let summary: Text

    init(item: Item, query: String) {
        let words = query.split(whereSeparator: \.isWhitespace).prefix(8).map(String.init)
        func highlighted(_ text: String) -> Text {
            guard !words.isEmpty else { return Text(verbatim: text) }
            var result = AttributedString(text)
            for word in words {
                if let match = result.range(of: word, options: [.caseInsensitive, .diacriticInsensitive]) {
                    result[match].foregroundColor = Color.actionInk
                    result[match].inlinePresentationIntent = .stronglyEmphasized
                    result[match].backgroundColor = Color.vermilion.opacity(0.12)
                }
            }
            return Text(result)
        }
        title = highlighted(item.title)
        summary = highlighted(item.excerpt(matching: words))
    }
}

struct LibraryLine: View {
    let item: Item
    let query: String
    let active: Bool
    let selecting: Bool
    let checked: Bool
    @State private var hover = false

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            if selecting { CheckBox(checked: checked).padding(.top, 7) }
            ProviderIcon(item: item, size: item.kind == .memories ? 28 : 34)
            let preview = PreviewText(item: item, query: query)
            VStack(alignment: .leading, spacing: 4) {
                preview.title
                    .font(.system(size: 14, weight: .semibold)).tracking(-0.16).lineLimit(1)
                preview.summary.font(.system(size: 13)).lineLimit(item.kind == .mcps ? 1 : 2)
                    .truncationMode(item.kind == .mcps ? .middle : .tail)
                    .lineSpacing(2).foregroundStyle(Color.muted)
                if item.kind == .memories {
                    HStack(spacing: 10) {
                        Text(item.modified, format: .dateTime.month(.abbreviated).day())
                        if !item.links.isEmpty {
                            Label(String(item.links.count), systemImage: "link")
                        }
                    }.font(.caption).foregroundStyle(Color.muted).padding(.top, 2)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 11).padding(.vertical, 12)
        .contentShape(Rectangle())
        .background {
            let shape = RoundedRectangle(cornerRadius: 12, style: .continuous)
            shape.fill(active || checked ? Color.selectedRow : hover ? Color.ink.opacity(0.035) : .clear)
            if active && !selecting {
                Capsule().fill(Color.vermilion).frame(width: 3, height: 21)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .onHover { hover = $0 }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits((selecting ? checked : active) ? .isSelected : [])
    }
}
