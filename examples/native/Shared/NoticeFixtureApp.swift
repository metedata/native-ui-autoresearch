import SwiftUI

// A disposable, offline fixture app. No accounts, network, purchases, storage or
// permission prompts. All inputs are explicit; no production app data is touched.
struct Fixture: Equatable {
    let id: String, theme: String, backdrop: String, initialState: String
    let time: Double, seed: Int
    static let version = "notice-fixture-v1"
    static func argument(_ key: String, fallback: String) -> String {
        let arguments = ProcessInfo.processInfo.arguments
        guard let index = arguments.firstIndex(of: "--\(key)"), arguments.indices.contains(index + 1) else { return fallback }
        return arguments[index + 1]
    }
    static func load() -> Fixture {
        Fixture(id: argument("fixture", fallback: "launch-demo"), theme: argument("theme", fallback: "light"),
                backdrop: argument("backdrop", fallback: "canvas-a"), initialState: argument("state", fallback: "rest"),
                time: Double(argument("time", fallback: "0")) ?? 0, seed: Int(argument("seed", fallback: "42")) ?? 42)
    }
}

enum NativeTokens {
    static let width: CGFloat = 420
    static let minimumHeight: CGFloat = 154
    static let radius: CGFloat = 18
    static let padding: CGFloat = 24
    static let gap: CGFloat = 16
    static let primary = Color(red: 0.361, green: 0.294, blue: 0.847)
}

@main struct NoticeFixtureApp: App {
    let fixture = Fixture.load()
    var body: some Scene {
        WindowGroup("Native UI Fixture") {
            FixtureSurface(fixture: fixture)
                .preferredColorScheme(fixture.theme == "dark" ? .dark : .light)
                #if os(macOS)
                .frame(minWidth: 640, idealWidth: 900, minHeight: 460, idealHeight: 700)
                #endif
        }
        #if os(macOS)
        .defaultSize(width: 900, height: 700)
        .windowStyle(.hiddenTitleBar)
        #endif
    }
}

struct FixtureSurface: View {
    let fixture: Fixture
    @State private var state: String
    @State private var message = "Compare the same component across real states before changing shared tokens."
    @State private var sheetPresented = false
    init(fixture: Fixture) { self.fixture = fixture; _state = State(initialValue: fixture.initialState) }
    var body: some View {
        GeometryReader { geometry in
            ZStack {
                FixtureBackdrop(name: fixture.backdrop).ignoresSafeArea()
                if state != "dismissed" {
                    NoticeCard(state: $state, message: $message, fixture: fixture)
                        .frame(width: min(NativeTokens.width, geometry.size.width - 48))
                        .accessibilityIdentifier("notice-card")
                        .contextMenu {
                            Button("Edit") { state = "editing" }.accessibilityIdentifier("context-edit")
                            Button("Simulate error") { state = "error" }.accessibilityIdentifier("context-error")
                            Button("Show details") { sheetPresented = true }.accessibilityIdentifier("context-details")
                        }
                }
            }
            .frame(width: geometry.size.width, height: geometry.size.height)
            .accessibilityIdentifier("fixture-surface")
            .accessibilityValue("\(Fixture.version)|\(fixture.id)|\(state)|\(fixture.theme)|\(fixture.backdrop)|time=\(fixture.time)")
        }
        .sheet(isPresented: $sheetPresented) {
            VStack(spacing: 20) {
                Text("Notice details").font(.title2).accessibilityIdentifier("details-title")
                Text("A secondary native surface with its own capture journey.")
                Button("Done") { sheetPresented = false }.accessibilityIdentifier("details-done")
            }.padding(32).frame(minWidth: 320, minHeight: 220).accessibilityIdentifier("details-sheet")
        }
    }
}

struct FixtureBackdrop: View {
    let name: String
    var colors: [Color] {
        if name == "canvas-b" { return [Color(red: 0.075, green: 0.149, blue: 0.192), Color(red: 0.149, green: 0.196, blue: 0.271), Color(red: 0.298, green: 0.204, blue: 0.286)] }
        if name == "heldout" { return [.orange, .pink, .purple] }
        return [Color(red: 0.616, green: 0.780, blue: 0.910), Color(red: 0.561, green: 0.647, blue: 0.875), Color(red: 0.812, green: 0.569, blue: 0.741)]
    }
    var body: some View {
        ZStack {
            LinearGradient(colors: colors, startPoint: .topLeading, endPoint: .bottomTrailing)
            if name == "canvas-c" {
                Canvas { context, size in
                    for x in stride(from: 0, to: Int(size.width), by: 24) {
                        for y in stride(from: 0, to: Int(size.height), by: 24) where (x / 24 + y / 24) % 2 == 0 {
                            context.fill(Path(CGRect(x: x, y: y, width: 24, height: 24)), with: .color(.white.opacity(0.35)))
                        }
                    }
                }
            } else {
                RadialGradient(colors: [.white.opacity(name == "canvas-b" ? 0.12 : 0.7), .clear], center: UnitPoint(x: 0.24, y: 0.22), startRadius: 0, endRadius: 300)
            }
        }.accessibilityHidden(true)
    }
}

struct NoticeCard: View {
    @Binding var state: String
    @Binding var message: String
    let fixture: Fixture
    @Environment(\.colorScheme) private var scheme
    @State private var hovered = false
    var isHovered: Bool { state == "hover" || hovered }
    var isDark: Bool { scheme == .dark }
    var title: String { state == "saved" ? "Changes saved." : "Native UI, measured carefully." }
    var body: some View {
        HStack(alignment: .top, spacing: NativeTokens.gap) {
            Circle().fill(state == "error" ? .red : NativeTokens.primary)
                .frame(width: 10, height: 10).padding(.top, 7).frame(width: 12)
                .overlay(Circle().stroke(.white.opacity(0.72), lineWidth: 1).frame(width: 10, height: 10).offset(y: 3.5))
                .shadow(color: NativeTokens.primary.opacity(0.34), radius: 5, y: 3)
                .accessibilityLabel(state == "error" ? "Error" : "Ready").accessibilityIdentifier("status-dot")
            VStack(alignment: .leading, spacing: 0) {
                Text("Design review").font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(NativeTokens.primary).padding(.bottom, 7).accessibilityIdentifier("notice-label")
                Button { state = "editing" } label: {
                    Text(title).font(.system(size: 20, weight: .semibold)).multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true).accessibilityIdentifier("notice-title")
                }.buttonStyle(.plain).accessibilityIdentifier("edit-notice").accessibilityLabel("Edit notice")
                if state == "editing" {
                    TextField("Message", text: $message, axis: .vertical).font(.system(size: 14))
                        .textFieldStyle(.plain).padding(6).background(.background.opacity(0.5), in: RoundedRectangle(cornerRadius: 5))
                        .padding(.top, 9).accessibilityIdentifier("notice-input")
                    Button("Save") { state = "saved" }.buttonStyle(.borderedProminent).tint(NativeTokens.primary)
                        .padding(.top, 9).accessibilityIdentifier("save-notice")
                } else {
                    Text(message).font(.system(size: 14, weight: .regular)).lineSpacing(3)
                        .foregroundStyle(isDark ? Color.white.opacity(0.68) : Color(red: 0.184, green: 0.204, blue: 0.251).opacity(0.72))
                        .fixedSize(horizontal: false, vertical: true).padding(.top, 9).accessibilityIdentifier("notice-message")
                }
                if state == "error" {
                    Text("Could not save changes.").font(.system(size: 12)).foregroundStyle(.red).padding(.top, 9).accessibilityIdentifier("notice-error")
                    Button("Retry") { state = "saved" }.padding(.top, 6).accessibilityIdentifier("retry-notice")
                }
            }.frame(maxWidth: .infinity, alignment: .leading)
            Button { state = "dismissed" } label: {
                Text("×").font(.system(size: 24)).frame(width: 34, height: 34)
                    .foregroundStyle(isHovered ? NativeTokens.primary : (isDark ? Color.white.opacity(0.5) : Color.black.opacity(0.52)))
                    .background(isHovered ? NativeTokens.primary.opacity(0.1) : .clear, in: Circle())
            }.buttonStyle(.plain).accessibilityLabel("Dismiss").accessibilityIdentifier("dismiss-notice")
        }
        .padding(NativeTokens.padding).frame(minHeight: NativeTokens.minimumHeight, alignment: .topLeading)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: NativeTokens.radius))
        .overlay(RoundedRectangle(cornerRadius: NativeTokens.radius).stroke(isHovered ? NativeTokens.primary.opacity(0.45) : .white.opacity(isDark ? 0.19 : 0.54), lineWidth: 1))
        .shadow(color: .black.opacity(isDark ? 0.42 : 0.2), radius: isDark ? 36 : 30, y: isDark ? 28 : 24)
        .onHover { hovered = $0 }
        .accessibilityElement(children: .contain)
        .accessibilityValue(state)
    }
}
