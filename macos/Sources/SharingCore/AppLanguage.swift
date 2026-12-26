import Foundation

public enum AppLanguage: String {
    case english = "en"
    case portuguese = "pt-BR"

    public var locale: Locale { Locale(identifier: rawValue) }

    public static let key = "sharingmd.language"

    public static func resolve(saved: String?, preferred: String?) -> AppLanguage {
        if let saved, let choice = AppLanguage(rawValue: saved) { return choice }
        return preferred?.split(separator: "-").first?.lowercased() == "pt" ? .portuguese : .english
    }

    public static var preferred: AppLanguage {
        resolve(saved: UserDefaults.standard.string(forKey: key), preferred: Locale.preferredLanguages.first)
    }
}

public func tr(_ portuguese: String, _ english: String) -> String {
    AppLanguage.preferred == .portuguese ? portuguese : english
}
