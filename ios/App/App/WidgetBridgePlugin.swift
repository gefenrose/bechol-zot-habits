import Foundation
import Capacitor
import WidgetKit

/// Shares today's habits with the home-screen widget and hands back the habits marked from it.
/// Both sides use the same App Group, so the widget works even while the app is closed.
@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takePending", returnType: CAPPluginReturnPromise)
    ]

    static let group = "group.app.becholzot.habits"

    @objc func update(_ call: CAPPluginCall) {
        guard let data = call.getString("data"), let shared = UserDefaults(suiteName: Self.group) else {
            call.reject("Widget storage is not available")
            return
        }
        shared.set(data, forKey: "widget.snapshot")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    @objc func takePending(_ call: CAPPluginCall) {
        guard let shared = UserDefaults(suiteName: Self.group) else {
            call.resolve(["marks": "[]"])
            return
        }
        let marks = shared.string(forKey: "widget.pending") ?? "[]"
        shared.removeObject(forKey: "widget.pending")
        call.resolve(["marks": marks])
    }
}
