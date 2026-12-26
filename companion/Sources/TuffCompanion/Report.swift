import Foundation

/// A run as the extension describes it, put into words for an agent.
enum Report {
    static let live: Set<String> = ["starting", "running", "paused", "approval", "question", "help"]

    static func status(_ run: JSONObject) -> String { run["status"] as? String ?? "unknown" }

    /// What the status means and what to do about it.
    static func headline(_ run: JSONObject) -> String {
        switch status(run) {
        case "starting": return "Starting."
        case "running": return "Still working."
        case "paused": return "Paused. It goes on when the user presses Continue in the browser, or with browser_control resume."
        case "approval": return "Waiting for the user to approve an action in the browser. Only they can: tell them, then call browser_wait."
        case "question": return "The browser agent has a question. Answer with browser_answer, one answer per question, or ask your user."
        case "help": return "The browser agent can’t go on without something. Once it is sorted out, reply with browser_answer."
        case "done": return "Finished."
        case "failed": return "Failed."
        case "stopped": return "Stopped before it finished."
        case "limit": return "Stopped at its spending, time or step limit before it finished."
        default: return "Unknown state."
        }
    }

    /// Text that may have come from a web page, marked so. The page can't close the mark itself.
    static func untrusted(_ text: String) -> String {
        let inside = text.replacingOccurrences(of: "browser_content", with: "browser-content", options: .caseInsensitive)
        return "<browser_content>\n\(inside)\n</browser_content>"
    }

    static func questions(_ ask: JSONObject) -> String {
        guard let list = ask["questions"] as? [JSONObject], !list.isEmpty else { return ask["text"] as? String ?? "" }
        return list.enumerated().map { i, q in
            let options = (q["options"] as? [JSONObject] ?? []).map { o in
                let more = (o["description"] as? String)?.nilIfEmpty.map { " (\($0))" } ?? ""
                return "   - \(o["label"] as? String ?? "")\(more)"
            }
            return (["\(i + 1). \(q["question"] as? String ?? "")\(q["multi"] as? Bool == true ? " [any number]" : "")"] + options).joined(separator: "\n")
        }.joined(separator: "\n")
    }

    static func facts(_ run: JSONObject) -> String {
        var out: [String] = []
        if let steps = run["steps"] as? Int { out.append("\(steps) step\(steps == 1 ? "" : "s")") }
        if let seconds = run["seconds"] as? Double { out.append("\(Int(seconds.rounded())) s") }
        if let cost = run["cost"] as? Double { out.append(String(format: "$%.3f", cost)) }
        return out.joined(separator: ", ")
    }

    static func text(_ run: JSONObject) -> String {
        var top = ["Run \(run["id"] as? String ?? "?"): \(status(run)). \(headline(run))"]
        if let facts = facts(run).nilIfEmpty { top.append(facts) }
        var body: [String] = []
        if let ask = run["ask"] as? JSONObject, let text = questions(ask).nilIfEmpty { body.append(text) }
        if let error = (run["error"] as? String)?.nilIfEmpty { body.append("Error: \(error)") }
        if let answer = (run["answer"] as? String)?.nilIfEmpty { body.append(answer) }
        if live.contains(status(run)) {
            if let step = (run["step"] as? String)?.nilIfEmpty { body.append("Last step: \(step)") }
            if let plan = run["plan"] as? [JSONObject], !plan.isEmpty {
                body.append("Plan:\n" + plan.map { "- [\($0["status"] as? String ?? "")] \($0["text"] as? String ?? "")" }.joined(separator: "\n"))
            }
        }
        if let url = (run["url"] as? String)?.nilIfEmpty { body.append("Page: \(run["title"] as? String ?? "") \(url)") }
        if !body.isEmpty { top.append(untrusted(body.joined(separator: "\n\n"))) }
        return top.joined(separator: "\n")
    }
}
