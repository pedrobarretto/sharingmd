import Foundation

private struct SyncState: Codable {
    let remote: String
    let lastSync: String
    let revision: String
}

public struct SyncDetails: Sendable, Equatable {
    public let remote: String
    public let lastSync: Date?
    public let revision: String
}

public enum RemoteBranch: Equatable, Sendable {
    case main(String), empty, noMain
}

extension Library {
    private var settings: URL { home.appendingPathComponent("sync.json") }
    public func remote() throws -> String {
        guard let data = try readFile(settings) else { return "" }
        return try JSONDecoder().decode(SyncState.self, from: data).remote
    }

    public func syncDetails() throws -> SyncDetails? {
        guard let data = try readFile(settings) else { return nil }
        let state = try JSONDecoder().decode(SyncState.self, from: data)
        try validateRemote(state.remote)
        let iso = ISO8601DateFormatter()
        var timestamp = iso.date(from: state.lastSync)
        if timestamp == nil {
            iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            timestamp = iso.date(from: state.lastSync)
        }
        return SyncDetails(remote: state.remote, lastSync: timestamp, revision: state.revision)
    }

    /// Read only the advertised branch tips. No fetch, merge, publish, credential prompt or library lock.
    public func checkRemote(_ target: String) throws -> RemoteBranch {
        try validateRemote(target)
        let heads: String
        do { heads = try git("ls-remote", "--heads", "--", target, seconds: 12) }
        catch { throw Failure(tr("Não foi possível ler o repositório. Confira o endereço e o acesso do Git neste Mac.",
                                 "Couldn’t read the repository. Check the address and Git access on this Mac.")) }
        if heads.isEmpty { return .empty }
        for line in heads.split(separator: "\n") {
            let columns = line.split(separator: "\t")
            if columns.count == 2, columns[1] == "refs/heads/main" { return .main(String(columns[0])) }
        }
        return .noMain
    }

    // Never invoke a shell with user input. Match the private Git remote used by the CLI.
    @discardableResult
    private func git(_ args: String..., seconds: Int = 90) throws -> String {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        task.currentDirectoryURL = root
        task.arguments = ["-c", "user.name=SharingMD", "-c", "user.email=local@sharingmd",
                          "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null"] + args
        var env = ProcessInfo.processInfo.environment.filter { !$0.key.hasPrefix("GIT_") }
        env["GIT_TERMINAL_PROMPT"] = "0"
        env["GIT_ALLOW_PROTOCOL"] = "file:ssh:https"
        env["GIT_SSH_COMMAND"] = "ssh -o BatchMode=yes -o ConnectTimeout=15"
        if args.first == "ls-remote" {
            env["GIT_SSH_COMMAND"] = "ssh -o BatchMode=yes -o ConnectTimeout=8"
            env["GIT_ASKPASS"] = "/usr/bin/false"
            env["GCM_INTERACTIVE"] = "never"
        }
        task.environment = env
        let log = home.appendingPathComponent(".sync-" + UUID().uuidString)
        try writeFile(Data(), to: log)
        defer { try? fm.removeItem(at: log) }
        let errors = try FileHandle(forWritingTo: log)
        defer { try? errors.close() }
        let output = Pipe()
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = output
        task.standardError = errors
        try task.run()
        let timeout = DispatchWorkItem { if task.isRunning { task.terminate() } }
        DispatchQueue.global().asyncAfter(deadline: .now() + .seconds(seconds), execute: timeout)
        defer { timeout.cancel() }
        let data = output.fileHandleForReading.readDataToEndOfFile()
        task.waitUntilExit()
        guard task.terminationStatus == 0 else {
            let text = try String(contentsOf: log, encoding: .utf8)
            throw Failure(text.isEmpty ? tr("Git indisponível. Confira as ferramentas de linha de comando do Xcode.", "Git unavailable. Check your Xcode command line tools.") : trim(text))
        }
        return String(decoding: data, as: UTF8.self).trimmingCharacters(in: .newlines)
    }

    private func validateTree(_ revision: String) throws {
        for entry in try git("ls-tree", "-r", "-z", revision).split(separator: "\0") {
            let fields = entry.split(separator: "\t")
            guard fields.count == 2, fields[0].hasPrefix("100644 blob ") || fields[0].hasPrefix("100755 blob "),
                  matches(String(fields[1]), "^(memories/[^/]+[.]md|mcps/[^/]+[.]json|logins/[a-f0-9]{64}[.]enc|skills/[^/]+/.+|" + devicePaths + ")$"),
                  !fields[1].split(separator: "/").contains(where: { [".git", ".gitattributes", ".gitmodules"].contains($0.lowercased()) })
            else { throw Failure(tr("Use um repositório exclusivo do SharingMD, sem links ou arquivos externos.", "Use a dedicated SharingMD repository without links or external files.")) }
        }
    }

    public func validateRemote(_ remote: String) throws {
        let address = URLComponents(string: remote)
        let web = ["https", "ssh"].contains(address?.scheme ?? "") && !(address?.host ?? "").isEmpty
            && address?.password == nil && (address?.scheme == "ssh" || address?.user == nil)
            && address?.query == nil && address?.fragment == nil
        guard !remote.contains(where: { $0.isWhitespace || $0 == "\0" }),
              web || remote.hasPrefix("/") || (matches(remote, "^([a-zA-Z0-9_][a-zA-Z0-9_.-]*@)?[a-zA-Z0-9_][a-zA-Z0-9_.-]*:[a-zA-Z0-9_./~+-]+$") && !remote.contains("://"))
        else { throw Failure(tr("Use um endereço SSH, HTTPS sem credenciais ou caminho absoluto.", "Use an SSH address, HTTPS without credentials, or an absolute path.")) }
    }

    // Poll the remote without holding the library lock during an idle network round trip.
    public func syncIfNeeded() throws -> Bool {
        let target = try remote()
        guard !target.isEmpty else { return false }
        try validateRemote(target)
        let heads = try git("ls-remote", "--heads", target, "refs/heads/main")
        let revision = heads.split(separator: "\t").first.map(String.init)
        return try locked {
            guard try remote() == target else { return false }
            try publishInventory()
            let status = try git("status", "--porcelain", "--ignored", "--", "memories", "skills", "mcps", "logins", "devices")
            if status.isEmpty, try git("rev-parse", "HEAD") == revision { return false }
            try synchronize(target)
            return true
        }
    }

    public func sync(_ remote: String) throws {
        try validateRemote(remote)
        try locked { try synchronize(remote) }
    }

    private func synchronize(_ remote: String) throws {
        _ = try catalog()
        let repo = root.appendingPathComponent(".git")
        if try fileType(repo) == nil {
            try git("init", "-b", "main")
            try git("commit", "--allow-empty", "-m", "SharingMD")
        }
        guard try fileType(repo) == .typeDirectory, try git("branch", "--show-current") == "main",
              try fileType(repo.appendingPathComponent("MERGE_HEAD")) == nil
        else { throw Failure(tr("Conclua a operação Git pendente e volte à branch main em ", "Finish the pending Git operation and switch back to the main branch in ") + root.path) }
        try publishInventory()
        try commit()
        let heads = try git("ls-remote", "--heads", remote)
        if !heads.isEmpty {
            guard heads.split(separator: "\n").contains(where: { $0.hasSuffix("refs/heads/main") })
            else { throw Failure(tr("O remoto precisa ter a branch main ou estar vazio.", "The remote must be empty or have a main branch.")) }
            try git("fetch", "--no-tags", remote, "refs/heads/main")
            try validateTree("FETCH_HEAD")
            do {
                try git("merge", "--allow-unrelated-histories", "--no-ff", "--no-commit", "FETCH_HEAD")
                try initialize()
                _ = try catalog()
                if try fileType(repo.appendingPathComponent("MERGE_HEAD")) != nil {
                    if try git("rev-list", "--count", "FETCH_HEAD..HEAD") == "0" {
                        try git("merge", "--abort")
                        try git("merge", "--ff-only", "FETCH_HEAD")
                        try initialize()
                    } else { try git("commit", "-m", "SharingMD · sincronização") }
                }
            } catch {
                if try fileType(repo.appendingPathComponent("MERGE_HEAD")) != nil {
                    try git("merge", "--abort")
                    try initialize()
                }
                throw error
            }
        }
        // Removals other devices asked for, then this device's updated list.
        try processRequests()
        try commit()
        try git("push", remote, "HEAD:refs/heads/main")
        let state = SyncState(remote: remote, lastSync: ISO8601DateFormatter().string(from: Date()),
                              revision: try git("rev-parse", "HEAD"))
        try writeFile(JSONEncoder().encode(state), to: settings)
    }

    private func commit() throws {
        try git("add", "-f", "-A", "--", "memories", "skills", "mcps", "logins", "devices")
        try validateTree(git("write-tree"))
        if try !git("diff", "--cached", "--name-only").isEmpty {
            try git("commit", "-m", "SharingMD · sincronização")
        }
    }
}
