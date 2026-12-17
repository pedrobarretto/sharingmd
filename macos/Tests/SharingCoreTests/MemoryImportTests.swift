import Foundation
import XCTest
@testable import SharingCore

final class MemoryImportTests: XCTestCase {
    func testBundledCLIUsesLibraryHomeAndReceivesOnlySelection() throws {
        let root = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try directory(root)
        defer { try? fm.removeItem(at: root) }
        let library = Library(home: root.appendingPathComponent("test home"), user: root)
        let script = #"""
        #!/bin/sh
        set -eu
        if [ "$1" = --prepare-runtime ]; then exit 0; fi
        test "$1" = import-memories
        test "$2" = --home
        test "$3" = "${0%/*}/test home"
        if [ "${4:-}" = --dry-run ]; then
          echo '{"notes":[{"key":"sample","agent":"Codex","project":"demo","source":"file.md","title":"Title","body":"Private note","duplicate":false}],"skipped":0,"truncated":false}'
        else
          test "$(cat)" = '["sample"]'
          echo '{"imported":["sample-id"]}'
        fi
        """#
        for (name, text) in [("sharingmd", script), ("node.txt", "24"), ("version.txt", "1")] {
            try writeFile(Data(text.utf8), to: root.appendingPathComponent(name))
        }
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: root.appendingPathComponent("sharingmd").path)
        let cli = try XCTUnwrap(ManagedGateway(folder: root))
        let result = try cli.previewMemories(in: library)
        XCTAssertEqual(result.notes.first?.group, "Codex · demo")
        XCTAssertEqual(try cli.importMemories(in: library, keys: Set(result.notes.map(\.key))), ["sample-id"])
    }
}
