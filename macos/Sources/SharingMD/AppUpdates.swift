import SwiftUI
import Sparkle

/// Keep one Sparkle session alive even when the library window is closed.
@MainActor
final class AppUpdates: NSObject, ObservableObject, @preconcurrency SPUStandardUserDriverDelegate {
    private var controller: SPUStandardUpdaterController?
    @Published private(set) var availableVersion: String?
    @Published private(set) var canCheck = false
    @Published private(set) var automatic = false
    var isEnabled: Bool { controller != nil }

    override init() {
        super.init()
        // Source builds and tests should never replace themselves with a distribution build.
        guard Bundle.main.object(forInfoDictionaryKey: "SharingMDDistribution") as? Bool == true else { return }
        let driver = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: nil, userDriverDelegate: self)
        controller = driver
        driver.startUpdater()
        driver.updater.publisher(for: \.canCheckForUpdates).assign(to: &$canCheck)
        driver.updater.publisher(for: \.automaticallyChecksForUpdates).assign(to: &$automatic)
    }

    func setAutomatic(_ enabled: Bool) {
        controller?.updater.automaticallyChecksForUpdates = enabled
    }

    func check() {
        guard canCheck else { return }
        controller?.checkForUpdates(nil)
    }

    var supportsGentleScheduledUpdateReminders: Bool { true }

    func standardUserDriverShouldHandleShowingScheduledUpdate(
        _ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool
    ) -> Bool {
        // Routine checks only light up the sidebar. Let Sparkle present critical fixes.
        update.isCriticalUpdate
    }

    func standardUserDriverWillHandleShowingUpdate(
        _ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState
    ) {
        if !handleShowingUpdate { availableVersion = update.displayVersionString }
    }

    func standardUserDriverWillFinishUpdateSession() {
        availableVersion = nil
    }
}
