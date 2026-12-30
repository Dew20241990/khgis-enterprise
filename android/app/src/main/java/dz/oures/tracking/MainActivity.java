package dz.oures.tracking;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import dz.oures.tracking.core.Api;
import dz.oures.tracking.core.Fix;
import dz.oures.tracking.core.Store;
import dz.oures.tracking.core.Sync;
import java.io.IOException;
import java.text.DateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;

/** One screen: sign in, choose vehicle and tour, start, follow the recording, end. */
public final class MainActivity extends Activity {
    private static final int ASK_LOCATION = 1, ASK_BACKGROUND = 2, ASK_NOTIFICATION = 3;
    private App app; private LinearLayout page; private final Handler ui = new Handler(); private boolean busy, shown; private String message; private JSONObject options; private String drawn = "", sign = "";
    private interface Work { void run() throws IOException, Api.Refused, Api.SignedOut; }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b); app = App.of(this);
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setBackgroundColor(color(R.color.green));
        TextView bar = text(getString(R.string.app_name), 20, R.color.card, true); bar.setPadding(dp(20), dp(14), dp(20), dp(14)); root.addView(bar);
        ScrollView scroll = new ScrollView(this); scroll.setBackgroundColor(color(R.color.page)); scroll.setFillViewport(true); page = new LinearLayout(this); page.setOrientation(LinearLayout.VERTICAL); page.setPadding(dp(20), dp(20), dp(20), dp(28)); scroll.addView(page); root.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() { @Override public WindowInsets onApplyWindowInsets(View v, WindowInsets i) { v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom()); return i.consumeSystemWindowInsets(); } });
        setContentView(root);
    }
    @Override protected void onResume() { super.onResume(); shown = true; if (!TrackService.alive) TrackService.ensure(this); drawn = ""; draw(); ui.postDelayed(beat, 2000); if (app.api.signedIn() && app.store.current() == null && options == null) load(); }
    @Override protected void onPause() { shown = false; ui.removeCallbacks(beat); super.onPause(); }
    private final Runnable beat = new Runnable() { @Override public void run() { Store.Session s = app.store.current(); if (s != null && s.running()) { if (app.api.signedIn() && !busy && !signature(s).equals(sign)) draw(); } else if ("running".equals(drawn)) { drawn = ""; draw(); load(); } if (shown) ui.postDelayed(this, 2000); } };

    /** Network work away from the screen; the button that started it stays disabled until the answer. */
    private void run(final Work w) {
        if (busy) return; busy = true; message = null; draw();
        app.net.execute(new Runnable() { @Override public void run() {
            String m = null;
            try { w.run(); } catch (Api.SignedOut e) { m = getString(R.string.signed_out); } catch (Api.Refused e) { m = say(e); } catch (IOException e) { m = getString(R.string.err_network); }
            final String said = m; ui.post(new Runnable() { @Override public void run() { busy = false; if (said != null) message = said; drawn = ""; draw(); } });
        } });
    }
    private String say(Api.Refused e) {
        switch (e.code) {
            case "INVALID_CREDENTIALS": return getString(R.string.err_credentials); case "ACCOUNT_LOCKED": case "TOO_MANY_REQUESTS": return getString(R.string.err_locked); case "PASSWORD_CHANGE_REQUIRED": return getString(R.string.password_change);
            case "OTHER_OWNER": return getString(R.string.other_owner);
            case "FORBIDDEN": case "EMPLOYEE_REQUIRED": return getString(R.string.no_right); case "TRACK_ALREADY_ACTIVE": return getString(R.string.err_busy); case "TRACK_TOUR_NOT_OPEN": case "TRACK_VEHICLE_MISMATCH": case "TRACK_NOT_IN_TOUR": return getString(R.string.err_tour); case "TRACK_CLOCK": return getString(R.string.err_clock);
            default: return getString(R.string.err_other, e.code);
        }
    }
    private void load() { run(new Work() { @Override public void run() throws IOException, Api.Refused, Api.SignedOut { app.send(); options = app.api.options(); } }); }

    private void draw() {
        Store.Session s = app.store.current(); boolean running = s != null && s.running(); String kind = running ? "running" : "other";
        if (!running && kind.equals(drawn) && !busy) return; // a form being filled is not redrawn under the fingers
        drawn = busy ? "" : kind; if (!running && busy) { disable(page); return; } page.removeAllViews(); if (message != null) banner(message, R.color.warn, null, null);
        if (s != null && !app.api.signedIn()) { banner(getString(R.string.signed_out), R.color.danger, null, null); }
        if (running) recording(s); else if (!app.api.signedIn()) signIn(); else if (s != null) starting(s); else choose();
        if (running && !app.api.signedIn()) signIn();
    }
    private static void disable(ViewGroup g) { for (int i = 0; i < g.getChildCount(); i++) { View v = g.getChildAt(i); v.setEnabled(false); if (v instanceof ViewGroup) disable((ViewGroup) v); } }

    // ── sign in ──
    private void signIn() {
        final EditText server = field(R.string.server, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI), user = field(R.string.user, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS), pass = field(R.string.password, InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        server.setHint(R.string.server_hint); if (app.api.server() != null) server.setText(app.api.server());
        button(R.string.sign_in, true, new View.OnClickListener() { @Override public void onClick(View v) {
            final String a = Api.address(server.getText().toString()), u = user.getText().toString(), p = pass.getText().toString(); if (a == null) { server.setError(getString(R.string.server_bad)); return; } if (u.trim().isEmpty() || p.isEmpty()) return;
            run(new Work() { @Override public void run() throws IOException, Api.Refused, Api.SignedOut { app.api.server(a); JSONObject me = app.api.login(u, p); String owner = app.store.get("owner"); if (owner != null && !app.store.open().isEmpty() && !owner.equals(me.optString("id"))) { app.api.logout(); throw new Api.Refused("OTHER_OWNER", 403); } app.store.put("owner", me.optString("id")); if (me.optBoolean("mustChangePassword")) { app.api.logout(); throw new Api.Refused("PASSWORD_CHANGE_REQUIRED", 403); } if (app.store.current() == null) options = app.api.options(); app.send(); } });
        } });
    }

    // ── choose and start ──
    private void choose() {
        page.addView(text(app.api.user(), 16, R.color.muted, false)); space(12); if (options == null) { page.addView(text(getString(R.string.wait), 16, R.color.muted, false)); space(8); button(R.string.reload, false, reload); signOut(); return; }
        final JSONObject active = options.optJSONObject("active");
        if (active != null) { banner(getString(R.string.other_active, active.optString("ref")), R.color.warn, getString(R.string.close_it), new Runnable() { @Override public void run() { MainActivity.this.run(new Work() { @Override public void run() throws IOException, Api.Refused, Api.SignedOut { app.api.end(active.optString("id"), System.currentTimeMillis(), active.optInt("received")); options = app.api.options(); } }); } }); signOut(); history(); return; }
        final JSONArray vehicles = options.optJSONArray("vehicles"); if (vehicles == null || vehicles.length() == 0) { page.addView(text(getString(R.string.none), 17, R.color.ink, false)); space(12); button(R.string.reload, false, reload); signOut(); history(); return; }
        List<String> names = new ArrayList<String>(); for (int i = 0; i < vehicles.length(); i++) names.add(vehicles.optJSONObject(i).optString("code") + " · " + vehicles.optJSONObject(i).optString("registration"));
        label(R.string.vehicle); final Spinner vehicle = spinner(names); label(R.string.tour); final Spinner tour = spinner(new ArrayList<String>());
        vehicle.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() { @Override public void onItemSelected(AdapterView<?> p, View v, int at, long x) { fill(tour, tours(vehicles.optJSONObject(at))); } @Override public void onNothingSelected(AdapterView<?> p) { } });
        space(8); LinearLayout card = card(); card.addView(text(getString(R.string.notice_title), 17, R.color.ink, true)); TextView n = text(getString(R.string.notice), 15, R.color.ink, false); n.setPadding(0, dp(6), 0, dp(6)); card.addView(n); final CheckBox read = new CheckBox(this); read.setText(R.string.notice_ok); read.setTextSize(16); read.setMinHeight(dp(48)); card.addView(read);
        final Button go = button(R.string.start, true, new View.OnClickListener() { @Override public void onClick(View v) {
            if (!TrackService.mayLocate(MainActivity.this)) { message = getString(R.string.perm_location); requestPermissions(new String[] {Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, ASK_LOCATION); return; }
            JSONObject veh = vehicles.optJSONObject(vehicle.getSelectedItemPosition()); JSONArray ts = veh.optJSONArray("tours"); int at = tour.getSelectedItemPosition(); if (at < 0 || ts == null) return; JSONObject t = ts.optJSONObject(at);
            app.store.prepare(UUID.randomUUID().toString(), veh.optString("id"), veh.optString("code") + " · " + veh.optString("registration"), t.optString("id"), t.optString("ref"), System.currentTimeMillis()); confirmStart();
        } });
        go.setEnabled(false); read.setOnCheckedChangeListener(new CompoundButton.OnCheckedChangeListener() { @Override public void onCheckedChanged(CompoundButton b, boolean on) { go.setEnabled(on); } });
        button(R.string.reload, false, reload); signOut(); history();
    }
    private List<String> tours(JSONObject v) { List<String> out = new ArrayList<String>(); JSONArray t = v.optJSONArray("tours"); boolean ar = "ar".equals(getResources().getConfiguration().locale.getLanguage()); for (int i = 0; t != null && i < t.length(); i++) { JSONObject x = t.optJSONObject(i); String fr = x.optString("sectorFr"); out.add(x.optString("ref") + " · " + (ar || fr.isEmpty() ? x.optString("sectorAr") : fr) + " · " + x.optString("departure")); } return out; }
    /** The server decides whether the session may begin. Recording starts only after its answer. */
    private void confirmStart() {
        run(new Work() { @Override public void run() throws IOException, Api.Refused, Api.SignedOut {
            Store.Session s = app.store.current(); if (s == null || s.running()) return;
            try { JSONObject r = app.api.start(s, Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE, version()); app.store.started(s.id, r.optString("ref")); }
            catch (Api.Refused e) { if (e.status < 500) app.store.abandon(s.id); throw e; }
            ui.post(new Runnable() { @Override public void run() { TrackService.ensure(MainActivity.this); if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, ASK_NOTIFICATION); } });
        } });
    }
    private String version() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (PackageManager.NameNotFoundException e) { return ""; } }
    private void starting(final Store.Session s) {
        page.addView(text(s.vehicle + "\n" + s.tour, 18, R.color.ink, true)); space(8); banner(getString(R.string.starting), R.color.warn, null, null); button(R.string.retry, true, new View.OnClickListener() { @Override public void onClick(View v) { confirmStart(); } });
        // Cancelled only on this phone: if the server had received the start, the next screen offers to close it.
        button(R.string.cancel, false, new View.OnClickListener() { @Override public void onClick(View v) { app.store.abandon(s.id); options = null; drawn = ""; draw(); load(); } });
    }

    // ── recording ──
    /** What the screen shows. It is redrawn only when this changes, never while someone types or presses for nothing. */
    private String signature(Store.Session s) { Store.Counts c = app.store.counts(s.id); Sync.Result r = app.last; return c.recorded + "|" + c.pending + "|" + c.refused + "|" + (r == null ? "" : r.outcome + r.code) + "|" + app.lastSentAt / 60000 + "|" + (TrackService.lastFix != null) + TrackService.gpsOff + TrackService.mayLocate(this); }
    private void recording(final Store.Session s) {
        sign = signature(s);
        final Store.Counts c = app.store.counts(s.id); Fix f = TrackService.lastFix; Sync.Result r = app.last; boolean off = !((LocationManager) getSystemService(LOCATION_SERVICE)).isProviderEnabled(LocationManager.GPS_PROVIDER);
        if (off) banner(getString(R.string.gps_off), R.color.danger, getString(R.string.turn_on), new Runnable() { @Override public void run() { startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)); } });
        else if (!TrackService.mayLocate(this)) banner(getString(R.string.perm_location), R.color.danger, getString(R.string.allow), new Runnable() { @Override public void run() { settings(); } });
        if (r != null && r.outcome == Sync.Outcome.NO_NETWORK) banner(getString(R.string.offline), R.color.warn, null, null); if (r != null && r.outcome == Sync.Outcome.REFUSED) banner(getString(R.string.server_refuses, r.code), R.color.danger, null, null);
        LinearLayout card = card(); card.addView(text(getString(off ? R.string.gps_off : f == null ? R.string.waiting_gps : R.string.recording), 20, off ? R.color.danger : f == null ? R.color.warn : R.color.ok, true));
        line(card, R.string.vehicle, s.vehicle); line(card, R.string.tour, s.tour); line(card, R.string.since, time(s.startedAt)); line(card, R.string.last, c.lastAt == 0 ? "—" : time(c.lastAt)); if (f != null && f.accuracyM != null) line(card, R.string.accuracy, getString(R.string.metres, Math.round(f.accuracyM)));
        line(card, R.string.recorded, String.valueOf(c.recorded)); line(card, R.string.to_send, String.valueOf(c.pending)); if (c.refused > 0) line(card, R.string.refused, String.valueOf(c.refused)); line(card, R.string.sent_at, app.lastSentAt == 0 ? "—" : time(app.lastSentAt));
        button(R.string.send_now, false, new View.OnClickListener() { @Override public void onClick(View v) { MainActivity.this.run(new Work() { @Override public void run() { app.send(); } }); } });
        Button end = button(R.string.end, true, new View.OnClickListener() { @Override public void onClick(View v) { new AlertDialog.Builder(MainActivity.this).setMessage(R.string.end_ask).setNegativeButton(R.string.cancel, null).setPositiveButton(R.string.end, new DialogInterface.OnClickListener() { @Override public void onClick(DialogInterface d, int w) { end(s); } }).show(); } }); end.setBackgroundTintList(ColorStateList.valueOf(color(R.color.danger)));
        advice();
    }
    private void end(final Store.Session s) {
        app.store.end(s.id, System.currentTimeMillis(), false); TrackService.stop(this); options = null; drawn = "";
        run(new Work() { @Override public void run() throws IOException, Api.Refused, Api.SignedOut { app.sync.announceEnd(app.store.session(s.id)); app.send(); options = app.api.options(); } });
    }
    /** What may stop recording with the screen locked, depending on the phone. Never required, always explained. */
    private void advice() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) banner(getString(R.string.perm_notif), R.color.warn, getString(R.string.allow), new Runnable() { @Override public void run() { settings(); } });
        if (!((PowerManager) getSystemService(POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName())) banner(getString(R.string.battery), R.color.warn, getString(R.string.allow), new Runnable() { @Override public void run() { try { startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (RuntimeException e) { settings(); } } });
        if (Build.VERSION.SDK_INT >= 29 && checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION") != PackageManager.PERMISSION_GRANTED) banner(getString(R.string.perm_background), R.color.warn, getString(R.string.allow), new Runnable() { @Override public void run() { requestPermissions(new String[] {"android.permission.ACCESS_BACKGROUND_LOCATION"}, ASK_BACKGROUND); } });
    }
    private void settings() { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null))); }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results); boolean yes = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED; if (yes) message = null;
        // Refused for good: Android no longer shows its question, only the settings can change it.
        else if (code == ASK_LOCATION && !shouldShowRequestPermissionRationale(Manifest.permission.ACCESS_FINE_LOCATION)) settings();
        drawn = ""; draw();
    }

    private void history() {
        List<Store.Session> l = app.store.recent(); if (l.isEmpty()) return; space(16); page.addView(text(getString(R.string.history), 17, R.color.ink, true));
        for (Store.Session s : l) { Store.Counts c = app.store.counts(s.id); LinearLayout card = card(); card.addView(text(s.tour + " · " + s.vehicle, 16, R.color.ink, true)); card.addView(text(time(s.startedAt) + " – " + time(s.endedAt), 14, R.color.muted, false)); card.addView(text(c.recorded + " · " + (Store.DONE.equals(s.state) ? getString(R.string.state_done) : c.pending + " " + getString(R.string.state_wait)) + (c.refused > 0 ? " · " + getString(R.string.refused) + ": " + c.refused : ""), 14, R.color.muted, false)); }
    }
    private final View.OnClickListener reload = new View.OnClickListener() { @Override public void onClick(View v) { load(); } };
    /** Offered only when nothing waits to be sent: another person signing in could not send it. */
    private void signOut() { if (app.store.pending() == 0 && app.store.open().isEmpty()) button(R.string.sign_out, false, new View.OnClickListener() { @Override public void onClick(View v) { options = null; run2(); } }); }
    private void run2() { run(new Work() { @Override public void run() { app.api.logout(); } }); }

    // ── pieces of the screen ──
    private int dp(int v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }
    private int color(int id) { return getColor(id); }
    private String time(long ms) { return DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT).format(new Date(ms)); }
    private TextView text(String s, int sp, int c, boolean bold) { TextView t = new TextView(this); t.setText(s); t.setTextSize(sp); t.setTextColor(color(c)); t.setLineSpacing(0, 1.15f); t.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START); t.setTextDirection(View.TEXT_DIRECTION_LOCALE); if (bold) t.setTypeface(Typeface.DEFAULT_BOLD); return t; }
    private void space(int v) { View x = new View(this); page.addView(x, new LinearLayout.LayoutParams(1, dp(v))); }
    private void label(int id) { TextView t = text(getString(id), 15, R.color.muted, false); t.setPadding(0, dp(10), 0, dp(4)); page.addView(t); }
    private EditText field(int id, int type) { label(id); EditText e = new EditText(this); e.setInputType(type); e.setTextSize(17); e.setSingleLine(); e.setMinHeight(dp(48)); e.setContentDescription(getString(id)); page.addView(e, new LinearLayout.LayoutParams(-1, -2)); return e; }
    private Spinner spinner(List<String> v) { Spinner s = new Spinner(this); s.setMinimumHeight(dp(48)); fill(s, v); page.addView(s, new LinearLayout.LayoutParams(-1, -2)); return s; }
    private void fill(Spinner s, List<String> v) { ArrayAdapter<String> a = new ArrayAdapter<String>(this, android.R.layout.simple_spinner_item, v); a.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item); s.setAdapter(a); }
    private Button button(int id, boolean main, View.OnClickListener l) { Button b = new Button(this); b.setText(id); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight(dp(52)); b.setOnClickListener(l); if (main) { b.setBackgroundTintList(new ColorStateList(new int[][] {{android.R.attr.state_enabled}, {}}, new int[] {color(R.color.blue), color(R.color.line)})); b.setTextColor(color(R.color.card)); } LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = dp(10); page.addView(b, p); return b; }
    private LinearLayout card() { LinearLayout c = new LinearLayout(this); c.setOrientation(LinearLayout.VERTICAL); GradientDrawable g = new GradientDrawable(); g.setColor(color(R.color.card)); g.setCornerRadius(dp(10)); g.setStroke(dp(1), color(R.color.line)); c.setBackground(g); c.setPadding(dp(16), dp(14), dp(16), dp(14)); LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = dp(10); page.addView(c, p); return c; }
    private void line(LinearLayout c, int name, String value) { LinearLayout r = new LinearLayout(this); r.setPadding(0, dp(7), 0, 0); r.addView(text(getString(name), 15, R.color.muted, false), new LinearLayout.LayoutParams(0, -2, 1)); TextView v = text(value, 16, R.color.ink, true); v.setGravity(Gravity.END); v.setTextDirection(View.TEXT_DIRECTION_FIRST_STRONG); r.addView(v, new LinearLayout.LayoutParams(0, -2, 1.3f)); c.addView(r); }
    private void banner(String s, int c, String action, final Runnable todo) {
        LinearLayout b = card(); ((GradientDrawable) b.getBackground()).setColor(color(R.color.warnBg)); ((GradientDrawable) b.getBackground()).setStroke(dp(1), color(c)); b.addView(text(s, 15, c, false)); b.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        if (action != null) { TextView a = text(action, 16, R.color.blue, true); a.setMinHeight(dp(48)); a.setGravity(Gravity.CENTER_VERTICAL); a.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { todo.run(); } }); b.addView(a); }
    }
}
