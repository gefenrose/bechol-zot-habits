package app.becholzot.habits;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Shares today's habits with the home-screen widget and hands back the habits marked from it. */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    @PluginMethod
    public void update(PluginCall call) {
        String data = call.getString("data");
        if (data == null) {
            call.reject("Missing widget data");
            return;
        }
        synchronized (HabitsWidgetProvider.LOCK) {
            HabitsWidgetProvider.prefs(getContext()).edit().putString(HabitsWidgetProvider.SNAPSHOT, data).apply();
        }
        HabitsWidgetProvider.refreshAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void takePending(PluginCall call) {
        String marks;
        synchronized (HabitsWidgetProvider.LOCK) {
            marks = HabitsWidgetProvider.prefs(getContext()).getString(HabitsWidgetProvider.PENDING, "[]");
            HabitsWidgetProvider.prefs(getContext()).edit().remove(HabitsWidgetProvider.PENDING).apply();
        }
        JSObject result = new JSObject();
        result.put("marks", marks);
        call.resolve(result);
    }
}
