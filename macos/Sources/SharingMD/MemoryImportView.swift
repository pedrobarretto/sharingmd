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

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(tr("Importar memórias existentes", "Import existing memories")).font(.title2.bold())
            Text(tr("Revise as notas de Claude Code e Codex. Os agentes conectados e a sincronização Git podem compartilhar dados privados.", "Review Claude Code and Codex notes. Connected agents and Git sync may share private data."))
                .foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            if let preview {
                results(preview)
            } else if busy {
                ProgressView(tr("Procurando memórias…", "Looking for memories…")).frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ContentUnavailableView(tr("Memórias deste Mac", "Memories on this Mac"), systemImage: "doc.text.magnifyingglass",
                    description: Text(tr("A busca é local. No primeiro uso, o app pode baixar o Node.js verificado. Os arquivos originais serão preservados.", "Search runs locally. On first use, the app may download a verified copy of Node.js. Original files will be preserved.")))
            }
            if let problem { Text(problem).foregroundStyle(.red) }
            HStack {
                Button(tr("Cancelar", "Cancel")) { dismiss() }.keyboardShortcut(.cancelAction)
                if busy { ProgressView().controlSize(.small) }
                Spacer()
                Button(preview == nil ? tr("Buscar memórias", "Search memories") : tr("Atualizar", "Refresh")) { run(copy: false) }
                if preview != nil {
                    Button(tr("Importar (\(selection.count))", "Import (\(selection.count))")) { run(copy: true) }
                        .primaryActionStyle().disabled(selection.isEmpty)
                }
            }
        }
        .padding(22).frame(width: 720, height: 550)
        .disabled(busy).interactiveDismissDisabled(busy)
    }

    @ViewBuilder private func results(_ preview: MemoryPreview) -> some View {
        let notes = preview.notes
        let groups = Dictionary(grouping: notes, by: \.group)
        let available = Set(notes.filter { !$0.duplicate }.map(\.key))
        let duplicates = notes.count - available.count
        Text(tr("Disponíveis: \(notes.count - duplicates) · Duplicadas: \(duplicates) · Ignoradas: \(preview.skipped)", "Available: \(notes.count - duplicates) · Duplicates: \(duplicates) · Skipped: \(preview.skipped)"))
            .font(.callout)
        if preview.skipped > 0 {
            Text(tr("Itens ignorados por possível segredo, formato ou erro de leitura.", "Items skipped due to possible secrets, formatting, or read errors.")).font(.caption)
        }
        if preview.truncated { Text(tr("Limite de leitura atingido. A lista está incompleta.", "Read limit reached. This list is incomplete.")).foregroundStyle(.orange) }
        if notes.isEmpty {
            ContentUnavailableView(tr("Nenhuma memória encontrada", "No memories found"), systemImage: "tray")
        } else {
            HStack {
                check(keys: available, label: tr("Selecionar todas as disponíveis", "Select all available")).disabled(available.isEmpty)
                Text(tr("Selecionar todas as disponíveis", "Select all available"))
            }
            HStack(spacing: 0) {
                List(selection: $focused) {
                    ForEach(groups.keys.sorted(), id: \.self) { group in
                        let entries = groups[group] ?? []
                        let keys = Set(entries.filter { !$0.duplicate }.map(\.key))
                        Section {
                            ForEach(entries) { note in
                                HStack {
                                    check(keys: [note.key], label: note.source).disabled(note.duplicate)
                                    VStack(alignment: .leading) {
                                        Text(verbatim: note.source).lineLimit(2)
                                        if note.duplicate { Text(tr("Duplicada", "Duplicate")).font(.caption).foregroundStyle(.secondary) }
                                    }
                                }.tag(note.key)
                            }
                        } header: {
                            HStack {
                                check(keys: keys, label: group).disabled(keys.isEmpty)
                                Text(verbatim: group).lineLimit(2).help(group)
                            }
                        }
                    }
                }.frame(width: 315)
                Divider()
                ScrollView {
                    if let note = notes.first(where: { $0.key == focused }) {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(verbatim: note.title).font(.headline)
                            Text(verbatim: note.body).textSelection(.enabled)
                        }.frame(maxWidth: .infinity, alignment: .leading).padding()
                    }
                }.frame(maxWidth: .infinity)
            }
        }
    }

    private func check(keys: Set<String>, label: String) -> some View {
        Toggle(label, isOn: Binding(
            get: { !keys.isEmpty && keys.isSubset(of: selection) },
            set: { checked in
                if checked { selection.formUnion(keys) } else { selection.subtract(keys) }
                if keys.count == 1 { focused = keys.first }
            }
        )).toggleStyle(.checkbox).labelsHidden().accessibilityLabel(label)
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
