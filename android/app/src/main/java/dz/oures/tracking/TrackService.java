package dz.oures.tracking;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import dz.oures.tracking.core.Fix;
import dz.oures.tracking.core.Sampler;
import dz.oures.tracking.core.Store;
import dz.oures.tracking.core.Sync;

/**
 * Records positions while a session is running, with the screen on or locked. It is a foreground service of type "location":
 * Android keeps it alive and always shows its notification. It exists only between the start and the end of a session.
 */
public final class TrackService extends Service implements LocationListener {
    static final int NOTE = 1, ALERT = 2; private static final String CHANNEL = "tracking", ALERTS = "alerts";
    private static final long FIX_MS = 5_000, SEND_MS = 30_000, WATCH_MS = 10 * 60_000, SILENT_MS = 5 * 60_000;
    static volatile boolean alive; static volatile Fix lastFix; static volatile boolean gpsOff;
    private App app; private HandlerThread thread; private Handler work; private LocationManager gps; private PowerManager.WakeLock wake; private Sampler sampler = new Sampler(); private String id; private ConnectivityManager.NetworkCallback network; private long lastHeard; private volatile boolean sending;

    /** Called from the screen, a restart of the phone, or the watch alarm. Returns false when Android does not allow it now. */
    static boolean ensure(Context c) {
        App a = App.of(c); Store.Session s = a.store.current(); if (s == null || !s.running()) return true;
        try { Intent i = new Intent(c, TrackService.class); c.startForegroundService(i); return true; }
        catch (RuntimeException e) { a.store.event(System.currentTimeMillis(), "RESUME_REFUSED", String.valueOf(e.getMessage())); alert(c); return false; }
    }
    static boolean mayLocate(Context c) { return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED; }

    @Override public IBinder onBind(Intent i) { return null; }
    @Override public void onCreate() {
        super.onCreate(); app = App.of(this); gps = (LocationManager) getSystemService(LOCATION_SERVICE); thread = new HandlerThread("tracking"); thread.start(); work = new Handler(thread.getLooper());
        wake = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "oures:tracking"); wake.setReferenceCounted(false);
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        Store.Session s = app.store.current();
        // Android requires the notification at once, even when it turns out that nothing is to be recorded.
        try { Notification n = note(s); if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, 8 /* FOREGROUND_SERVICE_TYPE_LOCATION */); else startForeground(NOTE, n); }
        catch (RuntimeException e) { app.store.event(System.currentTimeMillis(), "FOREGROUND_REFUSED", String.valueOf(e.getMessage())); if (s != null && s.running()) alert(this); stopSelf(); return START_NOT_STICKY; }
        if (s == null || !s.running()) { finish(); return START_NOT_STICKY; }
        if (!mayLocate(this)) { app.store.event(System.currentTimeMillis(), "PERMISSION_MISSING", ""); alert(this); finish(); return START_NOT_STICKY; }
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(ALERT); watch(this, true);
        if (!s.id.equals(id)) begin(s);
        return START_STICKY;
    }
    private void begin(Store.Session s) {
        if (id == null) { app.store.event(System.currentTimeMillis(), "SERVICE_STARTED", s.id); }
        id = s.id; alive = true; lastFix = null; sampler = new Sampler(); lastHeard = SystemClock.elapsedRealtime(); wake.acquire(18 * 3600_000L); listen();
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        if (network == null) { network = new ConnectivityManager.NetworkCallback() { @Override public void onAvailable(Network n) { sendSoon(1500); } }; cm.registerNetworkCallback(new NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), network); }
        work.removeCallbacks(tick); work.postDelayed(tick, 5000);
    }
    private void listen() {
        gps.removeUpdates(this); gpsOff = !gps.isProviderEnabled(LocationManager.GPS_PROVIDER);
        try { gps.requestLocationUpdates(LocationManager.GPS_PROVIDER, FIX_MS, 0, this, thread.getLooper()); } catch (SecurityException | IllegalArgumentException e) { app.store.event(System.currentTimeMillis(), "GPS_REFUSED", String.valueOf(e.getMessage())); }
    }
    @Override public void onLocationChanged(Location l) {
        lastHeard = SystemClock.elapsedRealtime(); String now = id; if (now == null) return;
        Fix f = new Fix(l.getLatitude(), l.getLongitude(), l.hasAccuracy() ? l.getAccuracy() : null, l.hasSpeed() ? l.getSpeed() : null, l.hasBearing() ? l.getBearing() : null, l.getTime(), l.isFromMockProvider());
        lastFix = f; gpsOff = false; if (sampler.take(f) && app.store.add(now, f) > 0) show();
    }
    @Override public void onProviderDisabled(String p) { gpsOff = true; app.store.event(System.currentTimeMillis(), "GPS_OFF", ""); show(); }
    @Override public void onProviderEnabled(String p) { gpsOff = false; app.store.event(System.currentTimeMillis(), "GPS_ON", ""); show(); }
    @Override public void onStatusChanged(String p, int s, Bundle b) { }

    private final Runnable tick = new Runnable() { @Override public void run() {
        // A receiver silent for five minutes is asked again; some phones forget the request after deep sleep.
        if (SystemClock.elapsedRealtime() - lastHeard > SILENT_MS && mayLocate(TrackService.this)) { lastHeard = SystemClock.elapsedRealtime(); app.store.event(System.currentTimeMillis(), "GPS_SILENT", ""); listen(); }
        send(); work.postDelayed(this, SEND_MS);
    } };
    private final Runnable once = new Runnable() { @Override public void run() { send(); } };
    private void sendSoon(long ms) { work.removeCallbacks(once); work.postDelayed(once, ms); }
    private void send() {
        if (sending) return; sending = true;
        app.net.execute(new Runnable() { @Override public void run() {
            try { Sync.Result r = app.send(); if (r.closedByOffice) { alertOffice(); finish(); } else show(); }
            finally { sending = false; }
        } });
    }

    /** Ends recording. The session's end was already written by the caller, or by the server. */
    static void stop(Context c) { watch(c, false); c.stopService(new Intent(c, TrackService.class)); }
    private void finish() { watch(this, false); stopForeground(true); stopSelf(); }
    @Override public void onDestroy() {
        alive = false; id = null; work.removeCallbacksAndMessages(null); gps.removeUpdates(this); if (network != null) { ((ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE)).unregisterNetworkCallback(network); network = null; }
        if (wake.isHeld()) wake.release(); thread.quitSafely(); super.onDestroy();
    }

    /** Looks every ten minutes whether the service still runs, and starts it again if the system stopped it. */
    static void watch(Context c, boolean on) {
        AlarmManager a = (AlarmManager) c.getSystemService(ALARM_SERVICE); PendingIntent p = PendingIntent.getBroadcast(c, 0, new Intent(c, ResumeReceiver.class).setAction("dz.oures.tracking.WATCH"), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        if (on) a.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + WATCH_MS, p); else a.cancel(p);
    }

    // ── notifications ──
    private static Notification.Builder builder(Context c, String channel, int name, int importance) {
        NotificationChannel ch = new NotificationChannel(channel, c.getString(name), importance); ch.setShowBadge(false); ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        return new Notification.Builder(c, channel).setSmallIcon(R.drawable.ic_track).setColor(0xFF128A34).setContentIntent(PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }
    private Notification note(Store.Session s) {
        Notification.Builder b = builder(this, CHANNEL, R.string.channel, 2 /* IMPORTANCE_LOW: visible, silent */).setOngoing(true).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PUBLIC); if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(1 /* IMMEDIATE */);
        if (s == null) return b.setContentTitle(getString(R.string.app_name)).build();
        Store.Counts c = app.store.counts(s.id); return b.setContentTitle(getString(gpsOff ? R.string.gps_off : R.string.recording)).setContentText(getString(R.string.notif_text, s.tour, c.recorded, c.pending)).build();
    }
    private void show() { Store.Session s = app.store.current(); if (s != null && alive) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTE, note(s)); }
    private void alertOffice() { ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(ALERT, builder(this, ALERTS, R.string.alerts, 4).setContentTitle(getString(R.string.app_name)).setContentText(getString(R.string.office_closed)).setAutoCancel(true).build()); }
    static void alert(Context c) { ((NotificationManager) c.getSystemService(NOTIFICATION_SERVICE)).notify(ALERT, builder(c, ALERTS, R.string.alerts, 4).setContentTitle(c.getString(R.string.app_name)).setContentText(c.getString(R.string.resume)).setAutoCancel(true).build()); }
}
