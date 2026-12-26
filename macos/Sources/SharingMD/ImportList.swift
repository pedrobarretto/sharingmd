import SharingCore
import SwiftUI

struct ImportList: View {
    let repository: RepositoryImport
    let options: ImportOptions
    @Binding var selection: Set<Int>
    let open: (String) -> Void
    @State private var filter = ""
    @State private var preview: Preview?

    private struct Preview: Identifiable { let id: Int }

    var body: some View {
        let matches = options.matching(filter)
        let available = options.selectable(matches)
        let existing = matches.filter { options.installed.contains(options.choices[$0].name) }
        let ambiguous = matches.count - existing.count - available.count
        VStack(spacing: 9) {
            HStack(spacing: 14) {
                SearchBox(placeholder: options.choices.count == 1 ? tr("Filtrar resultado", "Filter result") :
                            tr("Filtrar \(options.choices.count) resultados", "Filter \(options.choices.count) results"),
                          text: $filter, autofocus: true)
                if !available.isEmpty {
                    SelectVisible(ids: available, selection: $selection, filtered: !filter.isEmpty)
                }
            }
            HStack(spacing: 8) {
                if existing.count == matches.count && !matches.isEmpty {
                    Badge(tr("\(existing.count) na biblioteca", "\(existing.count) in library"), .success, dot: true)
                } else {
                    Text(availableLabel(available.count))
                    if !existing.isEmpty { Badge(tr("\(existing.count) na biblioteca", "\(existing.count) in library"), .success) }
                    if ambiguous > 0 {
                        Badge(tr("Escolha uma versão por nome", "Choose a version for duplicate names"), .warning)
                    }
                }
                Spacer()
                if !selection.isEmpty {
                    Button(tr("Limpar seleção", "Clear selection")) { selection = [] }
                        .buttonStyle(ActionStyle(.quiet, compact: true))
                }
            }.font(.callout).frame(height: 28).foregroundStyle(Color.muted)
            if matches.isEmpty {
                EmptyState(symbol: "magnifyingglass", title: tr("Nenhum resultado", "No matches"),
                           detail: tr("Tente outro nome ou trecho da descrição.", "Try a different name or phrase from the description."))
                    .frame(maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 5) {
                        ForEach(matches, id: \.self) { index in
                            let choice = options.choices[index]
                            let installed = options.installed.contains(choice.name)
                            ImportRow(choice: choice, installed: installed, selected: selection.contains(index),
                                      variant: options.ambiguous(index) ? repository.folder(of: choice) : nil,
                                      inspect: { preview = Preview(id: index) },
                                      toggle: {
                                if installed { open(choice.name) }
                                else { options.toggle(index, in: &selection) }
                            })
                        }
                    }
                }
            }
        }
        .sheet(item: $preview) { focused in
            let index = focused.id
            let choice = options.choices[index]
            let installed = options.installed.contains(choice.name)
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 12) {
                    choice.icon
                    VStack(alignment: .leading, spacing: 4) {
                        Text(verbatim: choice.name).font(.title2.weight(.semibold))
                        Text(verbatim: repository.folder(of: choice) ?? repository.source.repository)
                            .font(.callout.monospaced()).foregroundStyle(Color.muted)
                    }
                }
                Divider()
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        switch choice {
                        case .server(let server):
                            Text(verbatim: server.json).font(.body.monospaced()).lineSpacing(4)
                        case .skill(let skill):
                            Text(verbatim: skill.document.description).foregroundStyle(Color.muted).lineSpacing(3)
                            MarkdownReader(source: skill.document.markdown)
                        }
                    }.frame(maxWidth: .infinity, alignment: .leading).textSelection(.enabled).padding(.trailing, 12)
                }
                HStack {
                    if installed { Badge(tr("Na biblioteca", "In library"), .success) }
                    Spacer()
                    Button(tr("Voltar", "Back")) { preview = nil }.buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                    if !installed {
                        Button(selection.contains(index) ? tr("Desmarcar", "Deselect") : tr("Selecionar", "Select")) {
                            options.toggle(index, in: &selection)
                            preview = nil
                        }.primaryActionStyle()
                    }
                }
            }.padding(22).frame(width: 600, height: 488).background(Color.surface).foregroundStyle(Color.ink)
        }
    }
}

private extension ImportChoice {
    @ViewBuilder var icon: some View {
        switch self {
        case .skill: ProviderIcon(skill: name, size: 34)
        case .server: ProviderIcon(endpoint: detail, size: 34, name: name)
        }
    }
}

private struct ImportRow: View {
    let choice: ImportChoice
    let installed: Bool
    let selected: Bool
    let variant: String?
    let inspect: () -> Void
    let toggle: () -> Void
    @State private var hover = false

    var body: some View {
        HStack(alignment: .top, spacing: 3) {
            Button(action: toggle) {
                HStack(alignment: .top, spacing: 9) {
                    if installed {
                        Image(systemName: "checkmark.circle.fill").foregroundStyle(Color.connected).font(.system(size: 17))
                            .frame(width: 18, height: 18)
                    } else { CheckBox(checked: selected) }
                    choice.icon
                    VStack(alignment: .leading, spacing: 5) {
                        Text(verbatim: choice.name).font(.system(size: 13.5, weight: .semibold))
                            .lineLimit(1).truncationMode(.middle)
                        if let variant {
                            Text(verbatim: variant).font(.caption.monospaced()).lineLimit(1)
                                .truncationMode(.middle).foregroundStyle(Color.caution)
                        }
                        Text(verbatim: choice.detail).font(.system(size: 12.5))
                            .lineLimit(2, reservesSpace: true).lineSpacing(2).foregroundStyle(Color.muted)
                    }.frame(maxWidth: .infinity, alignment: .leading)
                }.contentShape(Rectangle())
            }.buttonStyle(.plain)
                .accessibilityAddTraits(selected ? .isSelected : [])
                .help(installed ? tr("Abrir na biblioteca", "Open in library") : choice.name + "\n" + choice.detail)
            Button(action: inspect) { Image(systemName: "eye").foregroundStyle(Color.muted) }
                .buttonStyle(ActionStyle(.quiet, compact: true)).offset(y: -6)
                .accessibilityLabel(tr("Revisar ", "Review ") + choice.name).help(tr("Ver conteúdo", "Preview contents"))
        }
        .padding(.leading, 11).padding(.trailing, 5).padding(.vertical, 12)
        .background {
            let shape = RoundedRectangle(cornerRadius: 12)
            shape.fill(selected ? Color.selectedRow : hover ? Color.well : Color.clear)
            if selected { shape.strokeBorder(Color.ink.opacity(0.15)) }
        }
        .onHover { hover = $0 }
    }
}
