package dz.oures.tracking.core;

import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONException;
import org.json.JSONObject;

/** One position given by the phone's receiver, with the time of that receiver. */
public final class Fix {
    public final double lat, lng;
    public final Float accuracyM, speedMs, headingDeg;
    public final long timeMs;
    public final boolean simulated;
    public Fix(double lat, double lng, Float accuracyM, Float speedMs, Float headingDeg, long timeMs, boolean simulated) { this.lat = lat; this.lng = lng; this.accuracyM = accuracyM; this.speedMs = speedMs; this.headingDeg = headingDeg; this.timeMs = timeMs; this.simulated = simulated; }

    public boolean usable() { return !Double.isNaN(lat) && !Double.isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat == 0 && lng == 0) && timeMs > 0; }

    JSONObject json() throws JSONException {
        JSONObject o = new JSONObject().put("lat", lat).put("lng", lng).put("recordedAt", iso(timeMs)).put("simulated", simulated);
        if (accuracyM != null) o.put("accuracyM", round(accuracyM)); if (speedMs != null) o.put("speedMs", round(speedMs)); if (headingDeg != null) o.put("headingDeg", round(headingDeg));
        return o;
    }
    private static double round(float v) { return Math.round(v * 100) / 100.0; }
    /** Always written with Latin digits, whatever the language of the phone. */
    public static String iso(long ms) { SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT); f.setTimeZone(TimeZone.getTimeZone("UTC")); return f.format(new Date(ms)); }
    static long parse(String iso) {
        try { SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.ROOT); f.setTimeZone(TimeZone.getTimeZone("UTC")); return f.parse(iso.substring(0, 19)).getTime(); } catch (ParseException | RuntimeException e) { return 0; }
    }
    public static double metres(double lat1, double lng1, double lat2, double lng2) {
        double r = Math.PI / 180, a = Math.pow(Math.sin((lat2 - lat1) * r / 2), 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.pow(Math.sin((lng2 - lng1) * r / 2), 2);
        return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
    }
}
