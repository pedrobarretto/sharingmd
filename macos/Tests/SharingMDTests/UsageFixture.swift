import Foundation
import SharingCore

/// Generate sessions relative to the capture date so the actual scanner feeds the screenshots.
func writeUsageFixture(_ home: URL) throws {
    let calendar = Calendar.current
    let today = calendar.startOfDay(for: Date())
    let calls = ["github__search_issues", "cloudflare__list_workers", "linear__list_projects",
                 "github__get_pull_request", "vercel__list_deployments", "github__get_file_contents"]
    for agent in Agent.allCases {
        let root = home.appendingPathComponent(agent == .codex ? ".codex/sessions" : ".claude/projects")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for (i, count) in [28, 66, 36, 54, 96, 62, 84].enumerated() {
            guard let date = calendar.date(byAdding: .day, value: i - 6, to: today) else { continue }
            var rows: [String] = []
            var total = 0
            // Exercise full, nine-digit totals and four-digit request counts even in compact windows.
            for j in 0..<(agent == .codex ? count * 10 : count * 5) {
                let stamp = min(Date(), date.addingTimeInterval(TimeInterval(9 * 3600 + j * 30))).ISO8601Format()
                let id = "demo-\(i)-\(j)"
                let tool = calls[(j + i) % calls.count]
                let input = (315 + j / 10 * 37) * 25
                let cached = (3618 + j / 10 * 7) * 25
                let output = (174 + j / 10 * 4) * 25
                if agent == .codex {
                    total += input + cached + output
                    rows.append(#"{"timestamp":"\#(stamp)","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":\#(total)},"last_token_usage":{"input_tokens":\#(input + cached),"cached_input_tokens":\#(cached),"output_tokens":\#(output)}}}}"#)
                    let status = j % 37 == 24 ? "failed" : "completed"
                    rows.append(#"{"timestamp":"\#(stamp)","type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall","id":"\#(id)","server":"sharingmd","tool":"\#(tool)","status":"\#(status)"}}}"#)
                } else {
                    let skill = ["frontend-design", "code-review", "pdf", "test-driven-development"][j % 4]
                    let name = j % 3 == 0 ? "Skill" : "mcp__sharingmd__" + tool
                    rows.append(#"{"timestamp":"\#(stamp)","type":"assistant","message":{"id":"\#(id)","usage":{"input_tokens":\#(input),"cache_read_input_tokens":\#(cached),"output_tokens":\#(output)},"content":[{"type":"tool_use","name":"\#(name)","id":"\#(id)","input":{"skill":"\#(skill)"}}]}}"#)
                    rows.append(#"{"timestamp":"\#(stamp)","type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"\#(id)"}]}}"#)
                }
            }
            try rows.joined(separator: "\n").write(to: root.appendingPathComponent("day-\(i).jsonl"), atomically: true, encoding: .utf8)
        }
    }
}
