import Foundation
import AppKit
import ScreenCaptureKit
import ApplicationServices
import UniformTypeIdentifiers
import ImageIO

// JSON request on stdin, JSON response on stdout. This binary never prompts for
// permissions or changes TCC; preflight reports the grants actually available.
enum OperatorError: Error { case failure(String) }
func fail(_ message: String) throws -> Never { throw OperatorError.failure(message) }
func rectJSON(_ rect: CGRect) -> [String: Double] { ["x": rect.origin.x, "y": rect.origin.y, "width": rect.width, "height": rect.height] }
func attr(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var result: CFTypeRef?; guard AXUIElementCopyAttributeValue(element, name as CFString, &result) == .success else { return nil }; return result
}
func stringAttr(_ element: AXUIElement, _ name: String) -> String { attr(element, name) as? String ?? "" }
func normalizedRole(_ role: String) -> String {
    let name = role.hasPrefix("AX") ? String(role.dropFirst(2)) : role
    if name == "TextArea" { return "textView" }
    if name == "Checkbox" || name == "CheckBox" { return "checkBox" }
    return name.prefix(1).lowercased() + name.dropFirst()
}
func elementLabel(_ element: AXUIElement) -> String { stringAttr(element, kAXTitleAttribute).isEmpty ? stringAttr(element, kAXDescriptionAttribute) : stringAttr(element, kAXTitleAttribute) }
func elementFrame(_ element: AXUIElement) -> CGRect? {
    guard let p = attr(element, kAXPositionAttribute), let s = attr(element, kAXSizeAttribute), CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID() else { return nil }
    var position = CGPoint.zero, size = CGSize.zero
    AXValueGetValue(unsafeBitCast(p, to: AXValue.self), .cgPoint, &position)
    AXValueGetValue(unsafeBitCast(s, to: AXValue.self), .cgSize, &size)
    return CGRect(origin: position, size: size)
}
func children(_ element: AXUIElement) -> [AXUIElement] { attr(element, kAXChildrenAttribute) as? [AXUIElement] ?? [] }
func describe(_ element: AXUIElement, depth: Int = 0, remaining: inout Int) -> [String: Any] {
    remaining -= 1
    var result: [String: Any] = [
        "role": normalizedRole(stringAttr(element, kAXRoleAttribute)), "identifier": stringAttr(element, kAXIdentifierAttribute),
        "label": elementLabel(element),
        "value": attr(element, kAXValueAttribute).map { String(describing: $0) } ?? ""
    ]
    if let enabled = attr(element, kAXEnabledAttribute) as? Bool { result["enabled"] = enabled }
    if let selected = attr(element, kAXSelectedAttribute) as? Bool { result["selected"] = selected }
    if let frame = elementFrame(element) { result["bounds"] = rectJSON(frame) }
    if depth < 16 && remaining > 0 { result["children"] = children(element).prefix(200).map { describe($0, depth: depth + 1, remaining: &remaining) } }
    else { result["truncated"] = true }
    return result
}
func matches(_ element: AXUIElement, _ locator: [String: Any], ancestors: [AXUIElement]) -> Bool {
    if let identifier = locator["identifier"] as? String, stringAttr(element, kAXIdentifierAttribute) != identifier { return false }
    if let role = locator["role"] as? String, normalizedRole(stringAttr(element, kAXRoleAttribute)) != normalizedRole(role) { return false }
    if let label = locator["label"] as? String, elementLabel(element) != label { return false }
    if let ancestor = locator["ancestor"] as? [String: Any], !ancestors.enumerated().contains(where: { matches($0.element, ancestor, ancestors: Array(ancestors.prefix($0.offset))) }) { return false }
    return true
}
func find(_ root: AXUIElement, _ locator: [String: Any], ancestors: [AXUIElement] = [], depth: Int = 0) -> [AXUIElement] {
    if depth > 16 { return [] }
    var results = matches(root, locator, ancestors: ancestors) ? [root] : []
    for child in children(root).prefix(200) { results += find(child, locator, ancestors: ancestors + [root], depth: depth + 1) }
    return results
}

@main struct NativeOperator {
    @MainActor static func main() async {
        _ = NSApplication.shared
        do {
            let request = try JSONSerialization.jsonObject(with: FileHandle.standardInput.readDataToEndOfFile()) as? [String: Any] ?? [:]
            let method = request["method"] as? String ?? "", params = request["params"] as? [String: Any] ?? [:]
            let result = try await dispatch(method, params)
            let data = try JSONSerialization.data(withJSONObject: ["result": result], options: [.sortedKeys]); FileHandle.standardOutput.write(data)
        } catch {
            let message: String
            if case OperatorError.failure(let detail) = error { message = detail } else { message = error.localizedDescription }
            let data = try! JSONSerialization.data(withJSONObject: ["error": ["code": "NATIVE_OPERATOR_ERROR", "message": message]])
            FileHandle.standardOutput.write(data)
        }
    }
    @MainActor static func dispatch(_ method: String, _ params: [String: Any]) async throws -> Any {
        if method == "capabilities" {
            return ["protocolVersion": 1, "adapter": "macos-ax-screencapturekit", "version": "1.0.0", "platform": "macos",
                    "observe": AXIsProcessTrusted(), "tap": AXIsProcessTrusted(), "click": AXIsProcessTrusted(), "hover": AXIsProcessTrusted(), "keyboard": AXIsProcessTrusted(), "type": AXIsProcessTrusted(), "scroll": AXIsProcessTrusted(),
                    "capture": CGPreflightScreenCaptureAccess(), "originalResolution": true, "reset": true, "record": false,
                    "explicitTime": false, "multitouch": false, "accessibilityGranted": AXIsProcessTrusted(), "screenRecordingGranted": CGPreflightScreenCaptureAccess(), "minimumOS": "14.0"] as [String: Any]
        }
        guard let bundle = params["bundleId"] as? String else { try fail("bundleId is missing") }
        if method == "terminate" {
            guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).first else { return ["terminated": false, "alreadyStopped": true] }
            guard app.terminate() else { try fail("Could not terminate target app") }
            for _ in 0..<50 { if app.isTerminated { return ["terminated": true] }; try await Task.sleep(nanoseconds: 100_000_000) }
            try fail("App did not terminate; no replacement launched")
        }
        guard let app = NSRunningApplication.runningApplications(withBundleIdentifier: bundle).first else { try fail("Target app is not running") }
        if method == "capture" {
            guard CGPreflightScreenCaptureAccess() else { try fail("Screen Recording permission is absent; no capture performed") }
            guard let output = params["output"] as? String else { try fail("Capture requires output path") }
            if FileManager.default.fileExists(atPath: output) { try fail("Capture output already exists; choose a new revision") }
            let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
            let windows = content.windows.filter { $0.owningApplication?.processID == app.processIdentifier && $0.frame.width > 1 && $0.frame.height > 1 }
            let requestedTitle = params["windowTitle"] as? String
            let requestedID = params["windowId"] as? UInt32
            let selected = windows.filter { (requestedTitle == nil || $0.title == requestedTitle) && (requestedID == nil || $0.windowID == requestedID) }
            guard selected.count == 1, let window = selected.first else { try fail("Window selector matched \(selected.count) windows; supply windowTitle or windowId") }
            let filter = SCContentFilter(desktopIndependentWindow: window)
            let config = SCStreamConfiguration()
            let scale = Double(filter.pointPixelScale)
            config.width = Int((filter.contentRect.width * scale).rounded())
            config.height = Int((filter.contentRect.height * scale).rounded())
            config.showsCursor = false
            config.ignoreShadowsSingleWindow = true
            config.ignoreGlobalClipSingleWindow = true
            config.colorSpaceName = CGColorSpace.sRGB
            if #available(macOS 14.2, *) { config.includeChildWindows = false }
            let image = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
            let url = URL(fileURLWithPath: output)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            guard let destination = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { try fail("Could not create PNG") }
            CGImageDestinationAddImage(destination, image, nil)
            guard CGImageDestinationFinalize(destination) else { try fail("Could not finalize PNG") }
            return ["path": url.path, "originalResolution": true, "adapter": "ScreenCaptureKit", "version": "1.0.0", "pixelWidth": image.width, "pixelHeight": image.height,
                    "logicalBounds": rectJSON(filter.contentRect), "windowBounds": rectJSON(window.frame), "displayScale": scale, "windowId": window.windowID,
                    "capturePolicy": ["cursor": "excluded", "windowShadow": "excluded", "childWindows": "excluded; capture separately", "colorSpace": "sRGB"],
                    "os": ProcessInfo.processInfo.operatingSystemVersionString, "bundleId": bundle, "active": app.isActive, "executablePath": app.executableURL?.path ?? "",
                    "accessibility": ["reduceTransparency": NSWorkspace.shared.accessibilityDisplayShouldReduceTransparency, "increaseContrast": NSWorkspace.shared.accessibilityDisplayShouldIncreaseContrast, "reduceMotion": NSWorkspace.shared.accessibilityDisplayShouldReduceMotion],
                    "locale": Locale.current.identifier] as [String: Any]
        }
        guard AXIsProcessTrusted() else { try fail("Accessibility permission is absent; no interaction performed") }
        let root = AXUIElementCreateApplication(app.processIdentifier)
        if method == "observe" {
            var remaining = 3000
            // App windows are the default scope. The global Apple menu can expose
            // unrelated recent documents; it is never included incidentally.
            var scoped = attr(root, kAXWindowsAttribute) as? [AXUIElement] ?? []
            if params["includeMenus"] as? Bool == true, let menu = attr(root, kAXMenuBarAttribute) {
                let menuElement = unsafeBitCast(menu, to: AXUIElement.self)
                scoped += Array(children(menuElement).dropFirst())
            }
            return ["id": UUID().uuidString, "timestamp": ISO8601DateFormatter().string(from: Date()), "coordinateSpace": "macos-global-screen-points-top-left", "bundleId": bundle,
                    "active": app.isActive, "elements": scoped.map { describe($0, remaining: &remaining) }, "truncated": remaining <= 0, "sensor": "accessibility", "scope": "target windows; opt-in app menus; Apple menu excluded"] as [String: Any]
        }
        guard method == "act" else { try fail("Unsupported method: \(method)") }
        let type = params["type"] as? String ?? ""
        // Act only on this app. Activation is explicit and does not send data.
        app.activate(options: [])
        var target: AXUIElement?
        if let locator = params["locator"] as? [String: Any] {
            guard locator["identifier"] != nil || (locator["role"] != nil && locator["label"] != nil) else { try fail("Semantic locator needs identifier or role and label") }
            let found = find(root, locator)
            guard found.count == 1 else { try fail("Locator matched \(found.count) elements") }; target = found[0]
        }
        if type == "tap" || type == "click" {
            guard let target else { try fail("Native helper requires semantic locator for clicks; visual fallbacks belong to the computer-use host") }
            let result = AXUIElementPerformAction(target, kAXPressAction as CFString)
            guard result == .success else { try fail("AXPress failed: \(result.rawValue)") }
        } else if type == "type" {
            guard let target, let value = params["text"] as? String else { try fail("Typing needs locator and text") }
            guard AXUIElementSetAttributeValue(target, kAXValueAttribute as CFString, value as CFTypeRef) == .success else { try fail("AX value is not editable") }
        } else if type == "hover" {
            guard let target, let bounds = elementFrame(target) else { try fail("Hover needs an element with bounds") }
            CGEvent(mouseEventSource: nil, mouseType: .mouseMoved, mouseCursorPosition: CGPoint(x: bounds.midX, y: bounds.midY), mouseButton: .left)?.post(tap: .cghidEventTap)
        } else if type == "key" {
            let keys: [String: CGKeyCode] = ["Return": 36, "Tab": 48, "Escape": 53, "Space": 49, "ArrowLeft": 123, "ArrowRight": 124, "ArrowDown": 125, "ArrowUp": 126, "Backspace": 51]
            guard let key = params["key"] as? String, let code = keys[key] else { try fail("Unsupported key; supported: \(keys.keys.sorted().joined(separator: ", "))") }
            CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: true)?.post(tap: .cghidEventTap)
            CGEvent(keyboardEventSource: nil, virtualKey: code, keyDown: false)?.post(tap: .cghidEventTap)
        } else if type == "scroll" {
            guard let target else { try fail("Scroll needs a semantic target") }
            let action = (params["direction"] as? String == "up") ? "AXScrollUpByPage" : "AXScrollDownByPage"
            guard AXUIElementPerformAction(target, action as CFString) == .success else { try fail("Target does not expose requested scroll action") }
        } else { try fail("Unsupported action \(type)") }
        return ["performed": true, "type": type]
    }
}
