package app.becholzot.habits;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Home-screen widget with today's habits. Tapping a row marks it; the mark is queued
 * and the app applies it the next time it opens (WidgetBridgePlugin.takePending).
 */
public class HabitsWidgetProvider extends AppWidgetProvider {

    static final String PREFS = "bechol_widget";
    static final String SNAPSHOT = "snapshot";
    static final String PENDING = "pending";
    static final Object LOCK = new Object();
    private static final String ACTION_TOGGLE = "app.becholzot.habits.TOGGLE_HABIT";
    private static final int MAX_ROWS = 6;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String today() {
        return new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
    }

    /** Today's habits. After midnight, until the app sends fresh data, everything starts unchecked. */
    static JSONObject load(Context c) {
        try {
            JSONObject snap = new JSONObject(prefs(c).getString(SNAPSHOT, "{\"habits\":[]}"));
            String day = today();
            if (!day.equals(snap.optString("date"))) {
                snap.put("date", day);
                JSONArray habits = snap.optJSONArray("habits");
                if (habits != null) {
                    for (int i = 0; i < habits.length(); i++) habits.getJSONObject(i).put("done", false);
                }
            }
            return snap;
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    static void refreshAll(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        int[] ids = manager.getAppWidgetIds(new ComponentName(c, HabitsWidgetProvider.class));
        for (int id : ids) manager.updateAppWidget(id, build(c));
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager manager, int[] ids) {
        for (int id : ids) manager.updateAppWidget(id, build(c));
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        super.onReceive(c, intent);
        if (!ACTION_TOGGLE.equals(intent.getAction())) return;
        String habitId = intent.getStringExtra("id");
        if (habitId == null) return;
        synchronized (LOCK) {
            try {
                JSONObject snap = load(c);
                JSONArray habits = snap.optJSONArray("habits");
                if (habits == null) return;
                for (int i = 0; i < habits.length(); i++) {
                    JSONObject h = habits.getJSONObject(i);
                    if (!habitId.equals(h.optString("id"))) continue;
                    boolean done = !h.optBoolean("done");
                    h.put("done", done);
                    JSONArray pending = new JSONArray(prefs(c).getString(PENDING, "[]"));
                    pending.put(new JSONObject().put("date", snap.optString("date")).put("id", habitId).put("done", done));
                    prefs(c).edit().putString(SNAPSHOT, snap.toString()).putString(PENDING, pending.toString()).apply();
                    break;
                }
            } catch (JSONException ignored) {
            }
        }
        refreshAll(c);
    }

    private static RemoteViews build(Context c) {
        String pkg = c.getPackageName();
        RemoteViews views = new RemoteViews(pkg, R.layout.widget_habits);
        JSONArray habits = load(c).optJSONArray("habits");
        int total = habits == null ? 0 : habits.length();
        int doneCount = 0;
        views.removeAllViews(R.id.widget_rows);
        for (int i = 0; i < total; i++) {
            JSONObject h = habits.optJSONObject(i);
            if (h == null) continue;
            boolean done = h.optBoolean("done");
            if (done) doneCount++;
            if (i >= MAX_ROWS) continue;
            String id = h.optString("id");
            String title = h.optString("title");
            RemoteViews row = new RemoteViews(pkg, R.layout.widget_habit_row);
            row.setTextViewText(R.id.row_title, title);
            row.setTextColor(R.id.row_title, done ? 0xFF7A8079 : 0xFF1F2A24);
            row.setImageViewResource(R.id.row_check, done ? R.drawable.ic_widget_check_on : R.drawable.ic_widget_check_off);
            row.setInt(R.id.row_dot, "setColorFilter", parseColor(h.optString("color")));
            row.setContentDescription(R.id.row_root, (done ? "ביטול סימון: " : "סימון: ") + title);
            Intent toggle = new Intent(c, HabitsWidgetProvider.class)
                .setAction(ACTION_TOGGLE)
                .setData(Uri.parse("bechol://habit/" + Uri.encode(id)))
                .putExtra("id", id);
            row.setOnClickPendingIntent(R.id.row_root,
                PendingIntent.getBroadcast(c, i, toggle, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            views.addView(R.id.widget_rows, row);
        }
        views.setTextViewText(R.id.widget_count, doneCount + "/" + total);
        views.setViewVisibility(R.id.widget_empty, total == 0 ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.widget_more, total > MAX_ROWS ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.widget_more, "ועוד " + (total - MAX_ROWS) + " באפליקציה");
        Intent open = c.getPackageManager().getLaunchIntentForPackage(pkg);
        if (open != null) {
            views.setOnClickPendingIntent(R.id.widget_header,
                PendingIntent.getActivity(c, 10_000, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        return views;
    }

    private static int parseColor(String hex) {
        try {
            return Color.parseColor(hex);
        } catch (IllegalArgumentException e) {
            return 0xFFE1E9E1;
        }
    }
}
