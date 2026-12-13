import WidgetKit
import SwiftUI
import AppIntents

// The app writes today's habits here (WidgetBridgePlugin); habits marked in the widget
// are queued under "widget.pending" and applied by the app the next time it opens.
private let appGroup = "group.app.becholzot.habits"
private let brandGreen = Color(red: 0x2C / 255, green: 0x58 / 255, blue: 0x46 / 255)

struct WidgetHabit: Codable, Identifiable {
    let id: String
    let title: String
    let color: String
    var done: Bool
}

struct WidgetSnapshot: Codable {
    var date: String
    var habits: [WidgetHabit]
}

struct WidgetMark: Codable {
    let date: String
    let id: String
    let done: Bool
}

enum WidgetStore {
    static var shared: UserDefaults? { UserDefaults(suiteName: appGroup) }

    static func dayKey(_ date: Date = .now) -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = .current
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: date)
    }

    /// Today's habits. After midnight, until the app sends fresh data, everything starts unchecked.
    static func load() -> WidgetSnapshot {
        let today = dayKey()
        guard let text = shared?.string(forKey: "widget.snapshot"),
              let data = text.data(using: .utf8),
              var snap = try? JSONDecoder().decode(WidgetSnapshot.self, from: data) else {
            return WidgetSnapshot(date: today, habits: [])
        }
        if snap.date != today {
            snap.date = today
            for i in snap.habits.indices { snap.habits[i].done = false }
        }
        return snap
    }

    static func save(_ snap: WidgetSnapshot) {
        if let data = try? JSONEncoder().encode(snap) {
            shared?.set(String(decoding: data, as: UTF8.self), forKey: "widget.snapshot")
        }
    }

    static func queue(_ mark: WidgetMark) {
        var marks: [WidgetMark] = []
        if let text = shared?.string(forKey: "widget.pending"), let data = text.data(using: .utf8) {
            marks = (try? JSONDecoder().decode([WidgetMark].self, from: data)) ?? []
        }
        marks.append(mark)
        if let data = try? JSONEncoder().encode(marks) {
            shared?.set(String(decoding: data, as: UTF8.self), forKey: "widget.pending")
        }
    }
}

struct ToggleHabitIntent: AppIntent {
    static var title: LocalizedStringResource = "סימון הרגל"
    static var isDiscoverable = false

    @Parameter(title: "Habit")
    var habitId: String

    init() {}
    init(habitId: String) { self.habitId = habitId }

    func perform() async throws -> some IntentResult {
        var snap = WidgetStore.load()
        if let i = snap.habits.firstIndex(where: { $0.id == habitId }) {
            snap.habits[i].done.toggle()
            WidgetStore.save(snap)
            WidgetStore.queue(WidgetMark(date: snap.date, id: habitId, done: snap.habits[i].done))
        }
        return .result()
    }
}

struct HabitsEntry: TimelineEntry {
    let date: Date
    let snap: WidgetSnapshot
}

struct HabitsProvider: TimelineProvider {
    private var sample: WidgetSnapshot {
        WidgetSnapshot(date: WidgetStore.dayKey(), habits: [
            WidgetHabit(id: "move", title: "להזיז את הגוף", color: "#FBE7D7", done: true),
            WidgetHabit(id: "read", title: "לקרוא קצת", color: "#EAE4F5", done: false),
            WidgetHabit(id: "write", title: "רגע לעצמי", color: "#E1E9E1", done: false)
        ])
    }

    func placeholder(in context: Context) -> HabitsEntry { HabitsEntry(date: .now, snap: sample) }

    func getSnapshot(in context: Context, completion: @escaping (HabitsEntry) -> Void) {
        let snap = WidgetStore.load()
        completion(HabitsEntry(date: .now, snap: context.isPreview && snap.habits.isEmpty ? sample : snap))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<HabitsEntry>) -> Void) {
        let nextDay = Calendar.current.date(byAdding: .minute, value: 1,
                                            to: Calendar.current.startOfDay(for: .now).addingTimeInterval(86_400)) ?? .now
        completion(Timeline(entries: [HabitsEntry(date: .now, snap: WidgetStore.load())], policy: .after(nextDay)))
    }
}

extension Color {
    init(hex: String) {
        let value = UInt64(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0xE1E9E1
        self.init(red: Double((value >> 16) & 0xFF) / 255, green: Double((value >> 8) & 0xFF) / 255, blue: Double(value & 0xFF) / 255)
    }
}

struct HabitsWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HabitsEntry

    private var limit: Int {
        switch family {
        case .systemSmall: return 3
        case .systemLarge: return 8
        default: return 4
        }
    }

    var body: some View {
        let habits = entry.snap.habits
        let doneCount = habits.filter(\.done).count
        VStack(alignment: .leading, spacing: family == .systemSmall ? 5 : 7) {
            HStack {
                Text(family == .systemSmall ? "היום" : "ההרגלים של היום")
                    .font(.headline)
                    .foregroundStyle(brandGreen)
                Spacer(minLength: 4)
                Text("\(doneCount)/\(habits.count)")
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                    .environment(\.layoutDirection, .leftToRight)
            }
            if habits.isEmpty {
                Text("אפשר להוסיף הרגל באפליקציה.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                ForEach(habits.prefix(limit)) { habit in
                    Button(intent: ToggleHabitIntent(habitId: habit.id)) {
                        HStack(spacing: 8) {
                            Circle().fill(Color(hex: habit.color)).frame(width: 9, height: 9)
                            Text(habit.title)
                                .font(family == .systemSmall ? .caption : .subheadline)
                                .foregroundStyle(habit.done ? Color.secondary : Color.primary)
                                .lineLimit(1)
                            Spacer(minLength: 0)
                            Image(systemName: habit.done ? "checkmark.circle.fill" : "circle")
                                .font(family == .systemSmall ? .body : .title3)
                                .foregroundStyle(habit.done ? brandGreen : Color.secondary)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(habit.done ? "ביטול סימון" : "סימון"): \(habit.title)")
                }
                if habits.count > limit {
                    Text("ועוד \(habits.count - limit) באפליקציה")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 0)
        }
        .environment(\.layoutDirection, .rightToLeft)
        .containerBackground(Color(red: 0.98, green: 0.98, blue: 0.97), for: .widget)
    }
}

struct BecholHabitsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "BecholHabits", provider: HabitsProvider()) { entry in
            HabitsWidgetView(entry: entry)
        }
        .configurationDisplayName("ההרגלים של היום")
        .description("סימון ההרגלים של היום ישר ממסך הבית.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct BecholWidgets: WidgetBundle {
    var body: some Widget {
        BecholHabitsWidget()
    }
}
