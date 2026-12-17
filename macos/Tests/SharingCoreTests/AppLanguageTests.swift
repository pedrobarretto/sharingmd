import XCTest
import SharingCore

final class AppLanguageTests: XCTestCase {
    func testLanguagePreference() {
        XCTAssertEqual(AppLanguage.resolve(saved: "pt-BR", preferred: "en-US"), .portuguese)
        XCTAssertEqual(AppLanguage.resolve(saved: "en", preferred: "pt-BR"), .english)
        XCTAssertEqual(AppLanguage.resolve(saved: nil, preferred: "pt-PT"), .portuguese)
        XCTAssertEqual(AppLanguage.resolve(saved: "invalid", preferred: "de"), .english)
    }
}
