import AppKit
import SharingCore
import SwiftUI

struct DocumentView: View {
    let item: Item
    let items: [Item]
    let navigate: (Item) -> Void
    let edit: () -> Void
    let reveal: () -> Void
    let delete: () -> Void
    var authenticate: () -> Void = {}

    @State private var copied = false
    @AppStorage("showMemorySource") private var memorySource = false
    @AppStorage("showSkillSource") private var skillSource = false
    @Environment(\.accessibilityReduceMotion) private var reduced

    private var fileName: String {
        item.kind == .skills ? item.name + "/SKILL.md" : item.name + item.kind.suffix
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Label(fileName, systemImage: item.kind.symbol)
                    .font(.system(.callout, design: .monospaced))
                    .foregroundStyle(Color.muted)
                    .lineLimit(1).truncationMode(.middle).help(fileName)
                Spacer(minLength: 0)
                Button {
                    let pasteboard = NSPasteboard.general
                    pasteboard.clearContents()
                    copied = pasteboard.setString(item.source, forType: .string)
                } label: {
                    Image(systemName: copied ? "checkmark" : "doc.on.doc")
                        .foregroundStyle(copied ? Color.connected : Color.muted)
                        .frame(width: 24, height: 24)
                        .contentShape(Rectangle())
                        .id(copied)
                        .transition(reduced ? .opacity : .scale(scale: 0.9).combined(with: .opacity))
                }
                .buttonStyle(.borderless)
                .animation(.easeOut(duration: 0.15), value: copied)
                .accessibilityLabel(copied ? "Copiado" : "Copiar conteúdo do arquivo")
                .help(copied ? "Copiado" : "Copiar conteúdo do arquivo")
                .task(id: copied) {
                    guard copied else { return }
                    try? await Task.sleep(for: .seconds(1.6))
                    if !Task.isCancelled { copied = false }
                }
                Menu {
                    Button("Mostrar no Finder", systemImage: "folder", action: reveal)
                    Divider()
                    Button("Excluir…", systemImage: "trash", role: .destructive, action: delete)
                } label: {
                    Label("Mais ações", systemImage: "ellipsis.circle")
                }
                .labelStyle(.iconOnly).menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                .help("Mais ações")
                Button(action: edit) { Label("Editar", systemImage: "pencil") }
                    .buttonStyle(ActionStyle(prominent: true)).keyboardShortcut("e")
                    .help("Editar (⌘E)")
            }
            .padding(.horizontal, 22).padding(.vertical, 16)

            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    VStack(alignment: .leading, spacing: 12) {
                        Capsule().fill(Color.vermilion).frame(width: 32, height: 4)
                            .accessibilityHidden(true)
                        Text(item.title)
                            .font(.system(size: 28, weight: .semibold, design: .serif))
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityAddTraits(.isHeader)
                        HStack(spacing: 6) {
                            Image(systemName: "clock")
                            Text(item.modified, format: .dateTime.day().month(.abbreviated).year().hour().minute())
                        }
                        .font(.callout).foregroundStyle(Color.muted)
                    }
                    Divider()
                    if item.oauthEndpoint != nil {
                        Button(action: authenticate) { Label("Gerenciar logins", systemImage: "key") }
                            .buttonStyle(ActionStyle())
                    }
                    if item.kind == .skills && !skillSource, let skill = try? SkillDocument(item.body) {
                        Text(verbatim: skill.description).foregroundStyle(Color.muted).lineSpacing(4)
                        MarkdownReader(source: skill.markdown)
                    } else if item.kind == .memories && !memorySource {
                        Text(verbatim: item.body)
                            .font(.system(size: 15)).lineSpacing(6)
                            .fixedSize(horizontal: false, vertical: true)
                    } else {
                        Text(verbatim: item.source)
                            .font(.system(size: 13, design: .monospaced)).lineSpacing(5)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if item.kind == .memories && !memorySource {
                        references
                    }
                }
                .textSelection(.enabled)
                .padding(28)
                .frame(maxWidth: 760, alignment: .leading)
                .raisedSurface(radius: 16)
                .padding(.horizontal, 20).padding(.top, 2).padding(.bottom, 20)
                .frame(maxWidth: .infinity)
            }
            if item.kind != .mcps {
                Picker("Exibição", selection: item.kind == .skills ? $skillSource : $memorySource) {
                    Text("Leitura").tag(false)
                    Text("Markdown").tag(true)
                }
                .pickerStyle(.segmented).labelsHidden().fixedSize()
                .padding(.top, 8).padding(.bottom, 16)
            }
        }
        .foregroundStyle(Color.ink)
    }

    @ViewBuilder private var references: some View {
        let memories = items.filter { $0.kind == .memories }
        let incoming = memories.filter { $0.links.contains(item.name) }
        let byName = Dictionary(uniqueKeysWithValues: memories.map { ($0.name, $0) })
        if !item.links.isEmpty || !incoming.isEmpty {
            Divider()
            VStack(alignment: .leading, spacing: 10) {
                if !item.links.isEmpty {
                    Label("Nesta memória", systemImage: "link").font(.headline)
                    ForEach(item.links, id: \.self) { name in
                        if let target = byName[name] {
                            reference(target)
                        } else {
                            Text("[[\(name)]] · Memória ausente").foregroundStyle(Color.muted)
                        }
                    }
                }
                if !incoming.isEmpty {
                    Label("Mencionada em", systemImage: "arrow.turn.down.right").font(.headline)
                        .padding(.top, item.links.isEmpty ? 0 : 6)
                    ForEach(incoming) { reference($0) }
                }
            }.textSelection(.disabled)
        }
    }

    private func reference(_ target: Item) -> some View {
        Button { navigate(target) } label: {
            HStack(spacing: 8) {
                Text(verbatim: target.title).lineLimit(1)
                Spacer()
                Text(verbatim: target.name).font(.caption.monospaced()).lineLimit(1).foregroundStyle(Color.muted)
                Image(systemName: "chevron.right").font(.caption)
            }.contentShape(Rectangle())
        }.buttonStyle(.link).help(target.title)
    }
}
