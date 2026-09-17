import XCTest

final class FixtureJourneyTests: XCTestCase {
    @MainActor func testReplayJourney() throws {
        continueAfterFailure = false
        let journey: [String: Any]
        if let data = ProcessInfo.processInfo.environment["NATIVE_JOURNEY"]?.data(using: .utf8) {
            journey = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        } else {
            journey = ["schemaVersion": 1, "id": "ios-edit-save", "platform": "ios",
                       "environment": ["bundleId": "org.nativeuiautoresearch.fixture.ios", "disposable": true, "mode": "source-assisted", "fixture": "launch-demo"],
                       "reset": ["args": ["--fixture", "launch-demo", "--state", "rest", "--theme", "light", "--backdrop", "canvas-a", "--time", "0"]],
                       "steps": [
                        ["id": "rest", "expected": ["present": [["identifier": "edit-notice"], ["identifier": "dismiss-notice"]]]],
                        ["id": "editing", "actions": [["type": "tap", "locator": ["identifier": "edit-notice"]]], "expected": ["present": [["identifier": "save-notice"], ["identifier": "notice-input"]]]],
                        ["id": "saved", "actions": [["type": "tap", "locator": ["identifier": "save-notice"]]], "expected": ["absent": [["identifier": "save-notice"]], "present": [["identifier": "notice-message"]]]]
                       ]]
        }
        let environment = try XCTUnwrap(journey["environment"] as? [String: Any])
        let bundle = try XCTUnwrap(environment["bundleId"] as? String)
        try NativeJourneyDriver(test: self, bundleID: bundle).replay(journey)
    }
}
