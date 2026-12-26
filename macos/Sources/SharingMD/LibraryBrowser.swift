import SharingCore
import SwiftUI

struct LibraryBrowser: View {
    let kind: Kind
    let items: [Item]
    let loading: Bool
    let initialized: Bool
    let unavailable: Bool
    @Binding var selection: String?
    @Binding var filter: String
    @Binding var selecting: Bool
    @Binding var marked: Set<String>
    let add: () -> Void
    let edit: (Item) -> Void
    let create: (Kind) -> Void
    let importFile: () -> Void
    let importMemories: () -> Void
    let refresh: () -> Void
    let reveal: (Item) -> Void
    let trash: (Item) -> Void
    let trashMarked: () -> Void
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 0) {
            header.padding(.horizontal, 13).frame(height: 64)
            SearchBox(placeholder: tr("Buscar em ", "Search ") + kind.title, text: $filter)
                .padding(.horizontal, 13).padding(.bottom, 10)
            if selecting {
                HStack(spacing: 6) {
                    SelectVisible(ids: Set(items.map(\.id)), selection: $marked, filtered: !filter.isEmpty)
                    Spacer(minLength: 0)
                    Badge("\(marked.count)")
                }.padding(.horizontal, 19).padding(.bottom, 6)
            }
            if !initialized {
                LoadingRows(label: tr("Abrindo arquivos…", "Opening files…")).padding(16)
            } else if unavailable {
                Spacer()
            } else if items.isEmpty {
                Text(filter.isEmpty ? tr("Nenhum item", "No items yet") : tr("Nenhum resultado", "No matches"))
                    .foregroundStyle(Color.muted).padding(.top, 20)
                Spacer()
            } else {
                results
            }
            if selecting && !marked.isEmpty {
                Divider()
                HStack(spacing: 6) {
                    Button(tr("Limpar", "Clear")) { marked.removeAll() }.buttonStyle(ActionStyle(.quiet))
                    Spacer(minLength: 0)
                    Button(action: trashMarked) {
                        Label(tr("Excluir \(marked.count)", "Delete \(marked.count)"), systemImage: "trash")
                    }.buttonStyle(ActionStyle(.remove))
                }.padding(12)
            }
        }
        .background(Color.surface).foregroundStyle(Color.ink)
    }

    private var header: some View {
        HStack(spacing: 4) {
            if !selecting {
                Button(action: add) {
                    Label(kind == .memories ? tr("Criar", "New") : tr("Adicionar", "Add"), systemImage: "plus")
                }
                .primaryActionStyle().keyboardShortcut("n")
                .accessibilityLabel(kind.addTitle).help(kind.addTitle + " (⌘N)")
            } else {
                Text(tr("Seleção", "Selection")).font(.headline).padding(.leading, 6)
            }
            Spacer(minLength: 0)
            if loading { BusyMark(size: 14) }
            Button(selecting ? tr("Concluir", "Done") : tr("Selecionar", "Select")) {
                selecting.toggle()
                marked.removeAll()
                if selecting { focused = true }
            }
            .buttonStyle(ActionStyle(selecting ? .primary : .quiet))
            .disabled(!selecting && items.isEmpty)
            .keyboardShortcut(selecting ? .cancelAction : nil)
            if !selecting {
                PillMenu(title: tr("Mais ações", "More actions"), symbol: "ellipsis", iconOnly: true) {
                    if kind == .memories {
                        Button(tr("Importar de Claude Code e Codex…", "Import from Claude Code and Codex…"), systemImage: "square.and.arrow.down", action: importMemories)
                    }
                    Button(kind == .skills ? tr("Importar pastas…", "Import folders…") : tr("Importar arquivo…", "Import file…"),
                           systemImage: "folder", action: importFile).keyboardShortcut("o").disabled(loading)
                    ForEach(Kind.allCases) { value in
                        Button(value.action, systemImage: value.symbol) { create(value) }
                    }
                    Divider()
                    Button(tr("Atualizar biblioteca", "Refresh library"), systemImage: "arrow.clockwise", action: refresh)
                        .keyboardShortcut("r").disabled(loading)
                }
            }
        }
    }

    private var results: some View {
        ScrollViewReader { scroll in
            ScrollView {
                LazyVStack(spacing: 2) {
                    ForEach(items) { item in
                        Button {
                            selection = item.id
                            if selecting { toggle(item.id) }
                            focused = true
                        } label: {
                            LibraryLine(item: item, query: filter, active: item.id == selection,
                                        selecting: selecting, checked: marked.contains(item.id))
                        }
                        .buttonStyle(.plain)
                        .id(item.id)
                        .contextMenu {
                            Button(tr("Editar", "Edit"), systemImage: "pencil") { edit(item) }
                            Button(tr("Mostrar no Finder", "Show in Finder"), systemImage: "folder") { reveal(item) }
                            Divider()
                            Button(tr("Excluir…", "Delete…"), systemImage: "trash", role: .destructive) { trash(item) }
                        }
                    }
                }.padding(.horizontal, 9).padding(.bottom, 12)
            }
            .focusable().focusEffectDisabled().focused($focused)
            .onKeyPress(.upArrow) { step(-1) }
            .onKeyPress(.downArrow) { step(1) }
            .onKeyPress(.space) {
                guard selecting, let selection else { return .ignored }
                toggle(selection)
                return .handled
            }
            .onKeyPress("a", phases: .down) { key in
                guard key.modifiers == .command else { return .ignored }
                selecting = true
                marked.formUnion(items.map(\.id))
                return .handled
            }
            .onChange(of: selection, initial: true) { _, id in
                if let id { scroll.scrollTo(id) }
            }
            .onChange(of: filter) { if let first = items.first { scroll.scrollTo(first.id, anchor: .top) } }
        }
    }

    private func step(_ offset: Int) -> KeyPress.Result {
        guard let index = items.firstIndex(where: { $0.id == selection }) else { return .ignored }
        if items.indices.contains(index + offset) { selection = items[index + offset].id }
        return .handled
    }

    private func toggle(_ id: String) {
        if !marked.insert(id).inserted { marked.remove(id) }
    }
}

struct ColumnDivider: View {
    @Binding var width: Double
    let range: ClosedRange<CGFloat>
    @State private var start: CGFloat?

    private func constrained(_ value: CGFloat) -> CGFloat {
        min(range.upperBound, max(range.lowerBound, value))
    }

    var body: some View {
        Color.hairline.frame(width: 1)
            .overlay {
                Color.clear.frame(width: 9).contentShape(Rectangle())
                    .onHover { if $0 { NSCursor.resizeLeftRight.push() } else { NSCursor.pop() } }
                    .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                        .onChanged { drag in
                            let from = start ?? constrained(width)
                            start = from
                            width = constrained(from + drag.translation.width)
                        }.onEnded { _ in start = nil })
                    .onTapGesture(count: 2) { width = 324 }
            }.zIndex(1)
            .accessibilityElement()
            .accessibilityLabel(tr("Largura da lista", "List width"))
            .accessibilityAdjustableAction { direction in
                width = constrained(constrained(width) + (direction == .increment ? 20 : -20))
            }
    }
}
