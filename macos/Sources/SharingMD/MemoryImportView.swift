import SwiftUI
import SharingCore

struct MemoryImportView: View {
    let library: Library
    let imported: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var preview: MemoryPreview?
    @State private var selection = Set<String>()
    @State private var focused: String?
    @State private var busy = false
    @State private var problem: String?

    @State private var filter = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            SheetHeading(title: tr("Importar memórias", "Import memories"), symbol: "square.and.arrow.down",
                         subtitle: tr("Revise as notas antes de compartilhá-las com os agentes ou pelo Git.",
                                      "Review the notes before sharing them with your agents or via Git."))
            if let preview {
                results(preview)
            } else if busy {
                LoadingRows(label: tr("Procurando memórias neste Mac…", "Looking for memories on this Mac…"))
            } else {
                EmptyState(symbol: "doc.text.magnifyingglass", title: tr("Memórias deste Mac", "Memories on this Mac"),
                           detail: tr("Busque nas pastas do Claude Code e do Codex sem alterar os originais. Na primeira vez, o app pode baixar o Node.js verificado.",
                                      "Search Claude Code and Codex folders and keep the originals. On first use, the app may download a verified copy of Node.js."))
                    .frame(maxHeight: .infinity)
            }
            if let problem { Notice(text: problem, close: { self.problem = nil }) }
            Divider()
            HStack {
                if busy { BusyMark() }
                Spacer()
                Button(tr("Cancelar", "Cancel")) { dismiss() }.keyboardShortcut(.cancelAction).buttonStyle(ActionStyle())
                Button(preview == nil ? tr("Buscar memórias", "Find memories") : tr("Atualizar", "Refresh")) { run(copy: false) }
                    .buttonStyle(ActionStyle(preview == nil ? .primary : .secondary))
                if preview != nil {
                    Button(tr("Importar \(selection.count)", "Import \(selection.count)")) { run(copy: true) }
                        .primaryActionStyle().disabled(selection.isEmpty)
                }
            }
        }
        .padding(22).frame(width: 740, height: 560)
        .background(Color.surface).foregroundStyle(Color.ink)
        .disabled(busy).interactiveDismissDisabled(busy)
    }

    @ViewBuilder private func results(_ preview: MemoryPreview) -> some View {
        let notes = preview.notes.filter { filter.isEmpty || ($0.group + " " + $0.title + " " + $0.source).localizedStandardContains(filter) }
        let groups = Dictionary(grouping: notes, by: \.group)
        let available = Set(notes.filter { !$0.duplicate }.map(\.key))
        let duplicates = notes.count - available.count
        HStack {
            SearchBox(placeholder: tr("Buscar título ou projeto", "Search title or project"), text: $filter)
            SelectVisible(ids: available, selection: $selection, filtered: !filter.isEmpty)
        }
        HStack {
            Badge(availableLabel(available.count))
            if duplicates > 0 {
                Badge(duplicates == 1 ? tr("1 duplicada", "1 duplicate") : tr("\(duplicates) duplicadas", "\(duplicates) duplicates"))
            }
            if preview.skipped > 0 {
                Badge(tr(preview.skipped == 1 ? "1 ignorada" : "\(preview.skipped) ignoradas", "\(preview.skipped) skipped"), .warning)
                    .help(tr("Possível segredo, formato inválido ou erro de leitura.", "Possible secret, unsupported format or read error."))
            }
            if preview.truncated { Badge(tr("Limite de leitura atingido", "Read limit reached"), .warning) }
        }
        if notes.isEmpty {
            EmptyState(symbol: "tray", title: tr("Nenhuma memória encontrada", "No memories found"),
                       detail: tr("Confira a busca ou atualize a lista.", "Check your search or refresh the list."))
                .frame(maxHeight: .infinity)
        } else {
            HStack(spacing: 12) {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 3) {
                        ForEach(groups.keys.sorted(), id: \.self) { group in
                            let entries = groups[group] ?? []
                            let keys = Set(entries.filter { !$0.duplicate }.map(\.key))
                            HStack {
                                SelectVisible(ids: keys, selection: $selection, compact: true)
                                Text(verbatim: group).font(.callout.weight(.semibold)).lineLimit(2).help(group)
                            }.foregroundStyle(Color.muted).padding(.horizontal, 6)
                            ForEach(entries) { note in
                                HStack(spacing: 8) {
                                    if note.duplicate {
                                        Image(systemName: "checkmark.circle").frame(width: 26).foregroundStyle(Color.connected)
                                    } else {
                                        Button {
                                            if !selection.insert(note.key).inserted { selection.remove(note.key) }
                                            focused = note.key
                                        } label: {
                                            CheckBox(checked: selection.contains(note.key)).frame(width: 26, height: 32)
                                        }.buttonStyle(.plain).accessibilityLabel(note.title)
                                            .accessibilityAddTraits(selection.contains(note.key) ? .isSelected : [])
                                    }
                                    Button { focused = note.key } label: {
                                        VStack(alignment: .leading, spacing: 4) {
                                            Text(verbatim: note.title).lineLimit(1)
                                            Text(note.duplicate ? tr("Já importada", "Already imported") : note.source)
                                                .font(.callout).lineLimit(1).truncationMode(.middle).foregroundStyle(Color.muted)
                                        }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                                    }.buttonStyle(.plain)
                                }.padding(6)
                                    .background(focused == note.key ? Color.selectedRow : Color.clear, in: RoundedRectangle(cornerRadius: 10))
                            }
                        }
                    }
                }.frame(width: 298)
                Divider()
                ScrollView {
                    if let note = notes.first(where: { $0.key == focused }) ?? notes.first {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(verbatim: note.title).font(.headline)
                            Text(verbatim: note.body).lineSpacing(4).textSelection(.enabled)
                        }.frame(maxWidth: .infinity, alignment: .leading).padding(8)
                    }
                }.frame(maxWidth: .infinity)
            }
        }
    }

    private func run(copy: Bool) {
        guard let cli = ManagedGateway.bundled else {
            problem = tr("A CLI integrada não foi encontrada. Use o app completo do SharingMD.", "Bundled CLI not found. Use the full SharingMD app.")
            return
        }
        busy = true
        problem = nil
        let store = library, keys = selection
        Task {
            defer { busy = false }
            do {
                if copy {
                    let ids = try await Task.detached { try cli.importMemories(in: store, keys: keys) }.value
                    if let first = ids.first { imported("memories/" + first) }
                    dismiss()
                } else {
                    let result = try await Task.detached { try cli.previewMemories(in: store) }.value
                    selection.removeAll()
                    focused = result.notes.first?.key
                    preview = result
                }
            } catch { problem = error.localizedDescription }
        }
    }
}
