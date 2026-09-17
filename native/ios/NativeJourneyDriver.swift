import XCTest
import CryptoKit

/// Add this file to an app's UI-test target. The host supplies NATIVE_JOURNEY in
/// the xctestrun test environment; the app must implement fixture launch args.
/// Real devices use the same XCTest path with a signed test target/destination.
@MainActor final class NativeJourneyDriver {
    let test: XCTestCase
    let app: XCUIApplication
    init(test: XCTestCase, bundleID: String) { self.test = test; app = XCUIApplication(bundleIdentifier: bundleID) }
    func attach(_ name: String, json: Any) throws {
        let attachment = XCTAttachment(data: try JSONSerialization.data(withJSONObject: json, options: [.sortedKeys]), uniformTypeIdentifier: "public.json")
        attachment.name = name; attachment.lifetime = .keepAlways; test.add(attachment)
    }
    func rectangle(_ frame: CGRect) -> [String: Double] { ["x": frame.minX, "y": frame.minY, "width": frame.width, "height": frame.height] }
    func describe(_ element: XCUIElement) -> [String: Any] {
        ["identifier": element.identifier, "label": element.label, "role": String(describing: element.elementType), "value": String(describing: element.value ?? ""),
         "bounds": rectangle(element.frame), "enabled": element.isEnabled, "hittable": element.isHittable]
    }
    func observe() -> [String: Any] {
        let elements = app.descendants(matching: .any).allElementsBoundByIndex.prefix(1000).filter(\.exists).map(describe)
        return ["id": UUID().uuidString, "sensor": "XCTest", "coordinateSpace": "device-screen-points-top-left", "elements": elements, "logicalBounds": rectangle(app.frame)]
    }
    func locate(_ locator: [String: Any]) throws -> XCUIElement {
        let query: XCUIElementQuery
        if let identifier = locator["identifier"] as? String { query = app.descendants(matching: .any).matching(identifier: identifier) }
        else if let label = locator["label"] as? String, let role = locator["role"] as? String {
            let roles: [String: XCUIElement.ElementType] = ["button": .button, "textField": .textField, "staticText": .staticText, "textView": .textView, "other": .other, "cell": .cell, "switch": .switch, "menuItem": .menuItem]
            guard let type = roles[role] else { throw NSError(domain: "NativeJourney", code: 2, userInfo: [NSLocalizedDescriptionKey: "Unsupported semantic role \(role)"]) }
            query = app.descendants(matching: type).matching(NSPredicate(format: "label == %@", label))
        } else { throw NSError(domain: "NativeJourney", code: 2, userInfo: [NSLocalizedDescriptionKey: "Semantic locator requires identifier or role and label"]) }
        let matches = query.allElementsBoundByIndex.filter(\.exists)
        guard matches.count == 1 else { throw NSError(domain: "NativeJourney", code: 3, userInfo: [NSLocalizedDescriptionKey: "Locator matched \(matches.count) elements"] ) }
        return matches[0]
    }
    func assertExpected(_ expected: [String: Any], timeout: Double = 10) throws {
        let deadline = Date().addingTimeInterval(timeout)
        var lastError: Error?
        repeat {
            do {
                for locator in expected["present"] as? [[String: Any]] ?? [] { _ = try locate(locator) }
                for locator in expected["absent"] as? [[String: Any]] ?? [] {
                    if let identifier = locator["identifier"] as? String, app.descendants(matching: .any).matching(identifier: identifier).count > 0 { throw NSError(domain: "NativeJourney", code: 4, userInfo: [NSLocalizedDescriptionKey: "Unexpected element \(identifier)"]) }
                }
                if let state = expected["state"] as? String {
                    let card = try locate(["identifier": "notice-card"])
                    guard String(describing: card.value ?? "") == state else { throw NSError(domain: "NativeJourney", code: 5, userInfo: [NSLocalizedDescriptionKey: "State mismatch: expected \(state), observed \(String(describing: card.value))"]) }
                }
                return
            } catch { lastError = error; RunLoop.current.run(until: Date().addingTimeInterval(0.1)) }
        } while Date() < deadline
        throw lastError!
    }
    func act(_ action: [String: Any], allowedEffects: [String]) throws {
        let effect = action["effect"] as? String ?? "local"
        guard ["local", "fixture"].contains(effect) || allowedEffects.contains(effect) else { throw NSError(domain: "NativeJourney", code: 6, userInfo: [NSLocalizedDescriptionKey: "Action boundary rejected \(effect)"]) }
        guard let type = action["type"] as? String, let locator = action["locator"] as? [String: Any] else { throw NSError(domain: "NativeJourney", code: 6, userInfo: [NSLocalizedDescriptionKey: "XCTest actions require semantic locators; no ungrounded coordinate replay"]) }
        let element = try locate(locator)
        switch type {
        case "tap", "click": element.tap()
        case "type": element.tap(); element.typeText(action["text"] as? String ?? "")
        case "longPress": element.press(forDuration: action["duration"] as? Double ?? 1)
        case "swipe":
            switch action["direction"] as? String { case "up": element.swipeUp(); case "down": element.swipeDown(); case "left": element.swipeLeft(); case "right": element.swipeRight(); default: throw NSError(domain: "NativeJourney", code: 7, userInfo: [NSLocalizedDescriptionKey: "Invalid swipe direction"]) }
        default: throw NSError(domain: "NativeJourney", code: 8, userInfo: [NSLocalizedDescriptionKey: "Unsupported XCTest action \(type)"])
        }
    }
    func captureStable(_ policy: [String: Any]) throws -> (XCUIScreenshot, [String: Any]) {
        let required = policy["frames"] as? Int ?? 3
        let interval = (policy["interval"] as? Double ?? 150) / 1000
        let timeout = (policy["timeout"] as? Double ?? 5000) / 1000
        guard required >= 2, required <= 20, interval > 0, timeout > 0 else { throw NSError(domain: "NativeJourney", code: 9, userInfo: [NSLocalizedDescriptionKey: "Invalid stabilization policy"]) }
        let start = Date(); var previous = "", consecutive = 0, samples: [[String: Any]] = []
        repeat {
            let screenshot = XCUIScreen.main.screenshot()
            let hash = SHA256.hash(data: screenshot.pngRepresentation).map { String(format: "%02x", $0) }.joined()
            consecutive = hash == previous ? consecutive + 1 : 1; previous = hash
            samples.append(["sha256": hash, "elapsedMs": Date().timeIntervalSince(start) * 1000])
            if consecutive >= required { return (screenshot, ["stable": true, "frames": required, "interval": interval * 1000, "samples": samples, "method": "original screenshot byte hashes"]) }
            RunLoop.current.run(until: Date().addingTimeInterval(interval))
        } while Date().timeIntervalSince(start) < timeout
        throw NSError(domain: "NativeJourney", code: 10, userInfo: [NSLocalizedDescriptionKey: "Native screenshot did not stabilize; control continuous motion or capture an explicit supported phase"])
    }
    func replay(_ journey: [String: Any]) throws {
        guard let environment = journey["environment"] as? [String: Any], environment["disposable"] as? Bool == true else { throw NSError(domain: "NativeJourney", code: 1, userInfo: [NSLocalizedDescriptionKey: "XCTest requires disposable fixture data"]) }
        let reset = journey["reset"] as? [String: Any] ?? [:]
        app.launchArguments = reset["args"] as? [String] ?? []
        app.launch()
        for step in journey["steps"] as? [[String: Any]] ?? [] {
            let id = step["id"] as? String ?? UUID().uuidString
            try attach("\(id)-before", json: observe())
            for action in step["actions"] as? [[String: Any]] ?? [] { try act(action, allowedEffects: environment["allowedEffects"] as? [String] ?? []) }
            try assertExpected(step["expected"] as? [String: Any] ?? [:])
            let observation = observe(); try attach("\(id)-observed", json: observation)
            if step["capture"] as? Bool != false {
                // Full original device pixels. App/element crops are derived later
                // with recorded origins, so position and shadow evidence survive.
                let (screenshot, stabilization) = try captureStable(step["stabilization"] as? [String: Any] ?? [:])
                let attachment = XCTAttachment(screenshot: screenshot); attachment.name = "\(id)-native"; attachment.lifetime = .keepAlways; test.add(attachment)
                let image = screenshot.image
                try attach("\(id)-native-manifest", json: [
                    "schemaVersion": 1, "kind": "native-capture", "authoritative": false, "stateId": step["state"] ?? id,
                    "environment": environment, "journeyId": journey["id"] ?? "", "step": id,
                    "capture": ["originalResolution": true, "pixelWidth": image.cgImage?.width ?? 0, "pixelHeight": image.cgImage?.height ?? 0, "displayScale": image.scale, "logicalBounds": rectangle(app.frame), "cursor": "excluded", "colorSpace": image.cgImage?.colorSpace?.name as String? ?? "unknown", "stabilization": stabilization],
                    "observation": observation, "provenance": ["origin": "native", "adapter": "XCTest", "version": "1.0.0"],
                    "readiness": ["semanticAssertions": true, "stabilization": "bounded consecutive original screenshot hashes"]
                ])
            }
        }
    }
}
