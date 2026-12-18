import SwiftUI
import SharingCore

struct Draft: Equatable {
    let kind: Kind
    let version: String?
    var name: String
    var title: String
    var body: String

    init(_ item: Item) {
        kind = item.kind
        version = item.version
        name = item.name
        title = item.title
        body = item.body
    }

    init(_ kind: Kind, fileName: String = "", source: String? = nil) {
        self.kind = kind
        version = nil
        name = Self.slug(fileName)
        title = fileName
        switch kind {
        case .memories:
            body = source ?? ""
            if body.hasPrefix("# "), let newline = body.firstIndex(where: { $0.isNewline }) {
                title = String(body[..<newline].dropFirst(2))
                body = String(body[body.index(after: newline)...]).trimmingCharacters(in: .whitespacesAndNewlines)
            }
        case .skills:
            body = "---\nname: \ndescription: \n---\n\n"
        case .mcps:
            body = source ?? Self.http
        }
    }

    static let http = """
    {
      "type": "http",
      "url": "https://example.com/mcp",
      "tokenEnv": "MEU_TOKEN"
    }
    """
    static let stdio = """
    {
      "type": "stdio",
      "command": "",
      "args": [],
      "env": []
    }
    """
    static func slug(_ title: String) -> String { ServerDefinition.slug(title) }
}

struct Editor: View {
    let library: Library
    let original: Draft
    let didSave: (Item) -> Void
    @State private var draft: Draft
    @Environment(\.dismiss) private var dismiss
    @State private var errorText: String?
    @State private var confirmDiscard = false
    @State private var saving = false
    @FocusState private var focus: Field?

    private enum Field { case title, name, body }

    init(library: Library, draft: Draft, didSave: @escaping (Item) -> Void) {
        self.library = library
        self.original = draft
        self.didSave = didSave
        _draft = State(initialValue: draft)
    }

    private var isNew: Bool { draft.version == nil }
    private var formatName: String {
        switch draft.kind {
        case .mcps: tr("Configuração JSON", "JSON configuration")
        case .skills: "SKILL.md"
        case .memories: "Markdown"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            SheetHeading(title: isNew ? draft.kind.action : tr("Editar ", "Edit ") + draft.name, symbol: draft.kind.symbol)
            metadata
            VStack(alignment: .leading, spacing: 9) {
                HStack {
                    Text(formatName).font(.headline)
                    Spacer()
                    if draft.kind == .mcps && isNew {
                        Menu(tr("Modelo", "Template")) {
                            Button("HTTP") { draft.body = Draft.http }
                            Button(tr("Comando local (stdio)", "Local command (stdio)")) { draft.body = Draft.stdio }
                        }
                        .fixedSize().disabled(![Draft.http, Draft.stdio].contains(draft.body))
                    }
                }
                TextEditor(text: $draft.body)
                    .accessibilityLabel(formatName)
                    .focused($focus, equals: .body)
                    .font(.system(size: 14, design: .monospaced))
                    .lineSpacing(4).autocorrectionDisabled()
                    .scrollContentBackground(.hidden)
                    .padding(12)
                    .raisedSurface()
                    .overlay {
                        if focus == .body {
                            RoundedRectangle(cornerRadius: 12, style: .continuous)
                                .strokeBorder(Color.vermilion.opacity(0.65), lineWidth: 2)
                                .allowsHitTesting(false)
                        }
                    }
                guidance.font(.callout).foregroundStyle(Color.muted)
            }
            if let errorText { Notice(text: errorText) }
            HStack(spacing: 10) {
                if saving { ProgressView().controlSize(.small) }
                Spacer()
                Button(tr("Cancelar", "Cancel")) {
                    if draft == original { dismiss() } else { confirmDiscard = true }
                }
                .buttonStyle(ActionStyle()).keyboardShortcut(.cancelAction)
                .confirmationDialog(tr("Descartar alterações?", "Discard changes?"), isPresented: $confirmDiscard, titleVisibility: .visible) {
                    Button(tr("Descartar", "Discard"), role: .destructive) { dismiss() }
                    Button(tr("Continuar editando", "Keep editing"), role: .cancel) {}
                }
                Button(tr("Salvar", "Save"), action: save)
                    .keyboardShortcut("s").buttonStyle(ActionStyle(prominent: true))
                    .help(tr("Salvar (⌘S)", "Save (⌘S)"))
            }
        }
        .disabled(saving)
        .padding(24)
        .frame(minWidth: 560, idealWidth: 680, minHeight: 500, idealHeight: 600)
        .background(Color.paper).foregroundStyle(Color.ink)
        .interactiveDismissDisabled()
        .onAppear { focus = !isNew ? .body : draft.kind == .memories ? .title : .name }
    }

    private var metadata: some View {
        VStack(alignment: .leading, spacing: 12) {
            if draft.kind == .memories {
                TextField(tr("Título da memória", "Memory title"), text: $draft.title)
                    .font(.system(size: 22, weight: .semibold, design: .serif))
                    .focused($focus, equals: .title)
                    .onSubmit { focus = .body }
                    .onChange(of: draft.title) { old, value in
                        if isNew && (draft.name.isEmpty || draft.name == Draft.slug(old)) {
                            draft.name = Draft.slug(value)
                        }
                    }
                Divider()
            }
            HStack(spacing: 12) {
                Text(tr("Identificador", "Identifier")).foregroundStyle(Color.muted)
                if isNew {
                    TextField("nome-do-item", text: $draft.name)
                        .font(.system(.body, design: .monospaced))
                        .autocorrectionDisabled()
                        .focused($focus, equals: .name)
                        .onSubmit { focus = .body }
                        .onChange(of: draft.name) { old, value in
                            let header = "---\nname: " + old + "\n"
                            if draft.kind == .skills && draft.body.hasPrefix(header) {
                                draft.body = "---\nname: " + value + "\n" + draft.body.dropFirst(header.count)
                            }
                        }
                } else {
                    Text(draft.name).font(.system(.body, design: .monospaced))
                        .textSelection(.enabled).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    Image(systemName: "lock").foregroundStyle(Color.muted).help(tr("O identificador é fixo", "The identifier cannot be changed"))
                }
            }
        }
        .textFieldStyle(.plain)
        .padding(16).raisedSurface()
    }

    @ViewBuilder private var guidance: some View {
        switch draft.kind {
        case .memories:
            HStack {
                Spacer()
                Text(tr("\(draft.body.utf16.count.formatted()) / 200.000 caracteres", "\(draft.body.utf16.count.formatted()) / 200,000 characters")).monospacedDigit()
            }
        case .skills:
            Text(tr("Preencha description e mantenha name igual ao identificador. Os arquivos auxiliares serão preservados.", "Fill in description and keep name identical to the identifier. Supporting files will be preserved."))
        case .mcps:
            Text(tr("Use nomes de variáveis em env ou tokenEnv. Nunca cole tokens, senhas ou chaves.", "Use variable names in env or tokenEnv. Never paste tokens, passwords, or keys."))
        }
    }

    private func save() {
        let store = library, value = draft
        saving = true
        errorText = nil
        Task {
            defer { saving = false }
            do {
                let item = try await Task.detached {
                    try store.save(value.kind, name: value.name, title: value.title,
                                   body: value.body, version: value.version)
                }.value
                didSave(item)
                dismiss()
            } catch { errorText = error.localizedDescription }
        }
    }
}
