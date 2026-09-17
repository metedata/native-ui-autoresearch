import XCTest
import CryptoKit
import UIKit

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
    func role(_ type: XCUIElement.ElementType) -> String {
        let names: [XCUIElement.ElementType: String] = [.application: "application", .window: "window", .button: "button", .textField: "textField", .secureTextField: "secureTextField", .staticText: "staticText", .textView: "textView", .other: "other", .cell: "cell", .switch: "switch", .checkBox: "checkBox", .menuItem: "menuItem", .menu: "menu", .image: "image", .scrollView: "scrollView", .slider: "slider", .navigationBar: "navigationBar", .tabBar: "tabBar", .toolbar: "toolbar", .collectionView: "collectionView", .table: "table"]
        return names[type] ?? "type-\(type.rawValue)"
    }
    func describe(_ element: any XCUIElementAttributes) -> [String: Any] {
        var result: [String: Any] = ["identifier": element.identifier, "label": element.label, "role": role(element.elementType), "value": String(describing: element.value ?? ""), "bounds": rectangle(element.frame), "enabled": element.isEnabled, "selected": element.isSelected]
        if let live = element as? XCUIElement { result["hittable"] = live.isHittable }
        return result
    }
    func tree(_ snapshot: any XCUIElementSnapshot, depth: Int = 0) -> [String: Any] {
        var result = describe(snapshot)
        if depth < 32 { result["children"] = snapshot.children.map { tree($0, depth: depth + 1) } }
        else { result["truncated"] = !snapshot.children.isEmpty }
        return result
    }
    func observe() throws -> [String: Any] {
        ["id": UUID().uuidString, "sensor": "XCTest", "coordinateSpace": "device-screen-points-top-left", "elements": [tree(try app.snapshot())], "logicalBounds": rectangle(app.frame)]
    }
    func normalizeRole(_ value: String) -> String {
        let name = value.hasPrefix("AX") ? String(value.dropFirst(2)) : value
        if name == "TextArea" { return "textView" }
        if name == "Checkbox" || name == "CheckBox" { return "checkBox" }
        return name.prefix(1).lowercased() + name.dropFirst()
    }
    func matches(_ element: [String: Any], _ locator: [String: Any], ancestors: [[String: Any]]) -> Bool {
        if let identifier = locator["identifier"] as? String, element["identifier"] as? String != identifier { return false }
        if let label = locator["label"] as? String, element["label"] as? String != label { return false }
        if let expectedRole = locator["role"] as? String, normalizeRole(element["role"] as? String ?? "") != normalizeRole(expectedRole) { return false }
        if let ancestor = locator["ancestor"] as? [String: Any], !ancestors.enumerated().contains(where: { matches($0.element, ancestor, ancestors: Array(ancestors.prefix($0.offset))) }) { return false }
        return true
    }
    func matchingPaths(_ locator: [String: Any]) throws -> [[Int]] {
        guard locator["identifier"] != nil || (locator["role"] != nil && locator["label"] != nil) else { throw NSError(domain: "NativeJourney", code: 2, userInfo: [NSLocalizedDescriptionKey: "Semantic locator requires identifier or role and label"]) }
        let root = tree(try app.snapshot()); var paths: [[Int]] = []
        func visit(_ value: [String: Any], path: [Int], ancestors: [[String: Any]]) {
            if matches(value, locator, ancestors: ancestors) { paths.append(path) }
            for (index, child) in (value["children"] as? [[String: Any]] ?? []).enumerated() { visit(child, path: path + [index], ancestors: ancestors + [value]) }
        }
        visit(root, path: [], ancestors: []); return paths
    }
    func locate(_ locator: [String: Any]) throws -> XCUIElement {
        let paths = try matchingPaths(locator)
        guard paths.count == 1 else { throw NSError(domain: "NativeJourney", code: 3, userInfo: [NSLocalizedDescriptionKey: "Locator matched \(paths.count) elements"]) }
        // Resolve fresh snapshot paths only within this operation; never persist AX indices in journeys.
        var element: XCUIElement = app
        for index in paths[0] { element = element.children(matching: .any).element(boundBy: index) }
        guard element.exists, matches(describe(element), locator.filter { $0.key != "ancestor" }, ancestors: []) else { throw NSError(domain: "NativeJourney", code: 3, userInfo: [NSLocalizedDescriptionKey: "Native tree changed while resolving locator"]) }
        return element
    }
    func assertExpected(_ expected: [String: Any], timeout: Double = 10) throws {
        let deadline = Date().addingTimeInterval(timeout)
        var lastError: Error?
        repeat {
            do {
                for locator in expected["present"] as? [[String: Any]] ?? [] { _ = try locate(locator) }
                for locator in expected["absent"] as? [[String: Any]] ?? [] {
                    if !(try matchingPaths(locator)).isEmpty { throw NSError(domain: "NativeJourney", code: 4, userInfo: [NSLocalizedDescriptionKey: "Unexpected element remains present"]) }
                }
                if expected["state"] != nil || expected["fixture"] != nil { throw NSError(domain: "NativeJourney", code: 5, userInfo: [NSLocalizedDescriptionKey: "XCTest has no generic app state/fixture property; assert an observed locator property with expected.assertions"]) }
                for assertion in expected["assertions"] as? [[String: Any]] ?? [] {
                    guard let locator = assertion["locator"] as? [String: Any], let property = assertion["property"] as? String, ["value", "label", "enabled", "hittable", "selected"].contains(property), let expectedValue = assertion["equals"] else { throw NSError(domain: "NativeJourney", code: 5, userInfo: [NSLocalizedDescriptionKey: "Invalid property assertion"]) }
                    let actual = describe(try locate(locator))[property]
                    guard let actual, try JSONSerialization.data(withJSONObject: [actual], options: [.sortedKeys]) == JSONSerialization.data(withJSONObject: [expectedValue], options: [.sortedKeys]) else { throw NSError(domain: "NativeJourney", code: 5, userInfo: [NSLocalizedDescriptionKey: "Property assertion failed: \(property)"]) }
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
        let target = policy["target"] as? [String: Any]
        if let target, (target["locator"] == nil) == (target["bounds"] == nil) { throw NSError(domain: "NativeJourney", code: 9, userInfo: [NSLocalizedDescriptionKey: "Target requires exactly one locator or capture-local logical bounds"]) }
        repeat {
            let locator = target?["locator"] as? [String: Any]
            let beforeBounds = try locator.map { try locate($0).frame }
            let screenshot = XCUIScreen.main.screenshot()
            let hash = SHA256.hash(data: screenshot.pngRepresentation).map { String(format: "%02x", $0) }.joined()
            var comparisonHash = hash, sample: [String: Any] = ["sha256": hash, "elapsedMs": Date().timeIntervalSince(start) * 1000]
            if let target {
                let bounds: CGRect
                if let locator, let beforeBounds {
                    let afterBounds = try locate(locator).frame
                    if beforeBounds != afterBounds { previous = ""; consecutive = 0; samples.append(["sha256": hash, "stableBounds": false]); RunLoop.current.run(until: Date().addingTimeInterval(interval)); continue }
                    bounds = beforeBounds
                } else if let value = target["bounds"] as? [String: Double], let x = value["x"], let y = value["y"], let width = value["width"], let height = value["height"] { bounds = CGRect(x: x, y: y, width: width, height: height) }
                else { throw NSError(domain: "NativeJourney", code: 9, userInfo: [NSLocalizedDescriptionKey: "Invalid stabilization bounds"]) }
                let image = screenshot.image, scale = image.scale
                let pixelBounds = CGRect(x: (bounds.minX * scale).rounded(), y: (bounds.minY * scale).rounded(), width: (bounds.width * scale).rounded(), height: (bounds.height * scale).rounded())
                guard let full = image.cgImage, bounds.width > 0, bounds.height > 0, CGRect(x: 0, y: 0, width: full.width, height: full.height).contains(pixelBounds), let region = full.cropping(to: pixelBounds), let bytes = UIImage(cgImage: region).pngData() else { throw NSError(domain: "NativeJourney", code: 9, userInfo: [NSLocalizedDescriptionKey: "Stabilization target lies outside original screenshot"]) }
                var input = try JSONSerialization.data(withJSONObject: rectangle(bounds), options: [.sortedKeys]); input.append(bytes)
                comparisonHash = SHA256.hash(data: input).map { String(format: "%02x", $0) }.joined(); sample["targetBounds"] = rectangle(bounds)
            }
            consecutive = comparisonHash == previous ? consecutive + 1 : 1; previous = comparisonHash
            sample["comparisonHash"] = comparisonHash; samples.append(sample)
            if consecutive >= required { return (screenshot, ["stable": true, "frames": required, "interval": interval * 1000, "samples": samples, "scope": target == nil ? "full-capture" : "declared-target", "target": target ?? [:], "originalPixelsRetained": true, "method": "consecutive image hashes and stable target bounds; full original image retained"]) }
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
            try attach("\(id)-before", json: try observe())
            for action in step["actions"] as? [[String: Any]] ?? [] { try act(action, allowedEffects: environment["allowedEffects"] as? [String] ?? []) }
            let readiness = step["readiness"] as? [String: Any] ?? [:]
            try assertExpected(step["expected"] as? [String: Any] ?? [:], timeout: (readiness["timeout"] as? Double ?? 10000) / 1000)
            let observation = try observe(); try attach("\(id)-observed", json: observation)
            if step["capture"] as? Bool != false {
                // Full original device pixels. App/element crops are derived later
                // with recorded origins, so position and shadow evidence survive.
                let (screenshot, stabilization) = try captureStable(step["stabilization"] as? [String: Any] ?? [:])
                try assertExpected(step["expected"] as? [String: Any] ?? [:])
                let finalObservation = try observe()
                let attachment = XCTAttachment(screenshot: screenshot); attachment.name = "\(id)-native"; attachment.lifetime = .keepAlways; test.add(attachment)
                let image = screenshot.image
                try attach("\(id)-native-manifest", json: [
                    "schemaVersion": 1, "kind": "native-capture", "authoritative": false, "stateId": step["state"] ?? id,
                    "environment": environment, "journeyId": journey["id"] ?? "", "step": id, "expected": step["expected"] ?? [:], "createdAt": ISO8601DateFormatter().string(from: Date()),
                    "capture": ["originalResolution": true, "pixelWidth": image.cgImage?.width ?? 0, "pixelHeight": image.cgImage?.height ?? 0, "displayScale": image.scale, "logicalBounds": rectangle(app.frame), "cursor": "excluded", "colorSpace": image.cgImage?.colorSpace?.name as String? ?? "unknown", "stabilization": stabilization, "accessibility": ["reduceMotion": UIAccessibility.isReduceMotionEnabled, "reduceTransparency": UIAccessibility.isReduceTransparencyEnabled, "increaseContrast": UIAccessibility.isDarkerSystemColorsEnabled]],
                    "observation": finalObservation, "provenance": ["origin": "native", "adapter": "XCTest", "version": "1.1.0"],
                    "readiness": ["semanticAssertions": true, "stabilization": "bounded consecutive original screenshot hashes"]
                ])
            }
        }
    }
}
