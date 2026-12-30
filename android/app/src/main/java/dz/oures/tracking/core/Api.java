package dz.oures.tracking.core;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** The platform's existing API and accounts: same sign-in, same sessions, same permissions as the web application. */
public final class Api {
    /** A refusal of the server, with its stable code. */
    public static final class Refused extends Exception { public final String code; public final int status; public Refused(String code, int status) { super(code); this.code = code; this.status = status; } }
    /** The account must sign in again. Recording goes on; sending waits. */
    public static final class SignedOut extends Exception { }

    private static final String COOKIE = "refresh", SERVER = "server", USER = "user";
    private final Store store; private String access; private long accessUntil; private final long retryPauseMs;
    public Api(Store store) { this(store, 2000); }
    Api(Store store, long retryPauseMs) { this.store = store; this.retryPauseMs = retryPauseMs; }

    /** "geomanager.oures.lan" becomes "https://geomanager.oures.lan". Plain http is refused, except towards this machine for tests. */
    public static String address(String typed) {
        String s = typed == null ? "" : typed.trim(); while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        if (s.isEmpty()) return null; if (!s.contains("://")) s = "https://" + s;
        if (!s.startsWith("https://") && !s.startsWith("http://127.0.0.1:")) return null;
        try { URL u = new URL(s); return u.getHost().isEmpty() || !u.getPath().isEmpty() ? null : s; } catch (IOException e) { return null; }
    }
    public String server() { return store.get(SERVER); }
    public void server(String address) { store.put(SERVER, address); }
    public boolean signedIn() { return store.get(COOKIE) != null; }
    public String user() { String u = store.get(USER); return u == null ? "" : u; }

    public synchronized JSONObject login(String username, String password) throws IOException, Refused {
        JSONObject r = send("POST", "/auth/login", json("username", username, "password", password), false); return enter(r);
    }
    private JSONObject enter(JSONObject r) throws Refused {
        JSONObject u = r.optJSONObject("user"); if (u == null) throw new Refused("UNEXPECTED", 500);
        access = r.optString("accessToken"); accessUntil = System.currentTimeMillis() + Math.max(r.optLong("expiresIn", 600) - 60, 30) * 1000; store.put(USER, u.optString("displayName", u.optString("username"))); return u;
    }
    /** The password itself is never kept on the phone. */
    public synchronized void logout() { try { send("POST", "/auth/logout", new JSONObject(), true); } catch (IOException | Refused e) { /* the local session ends in any case */ } forget(); }
    private void forget() { access = null; store.put(COOKIE, null); }

    private void refresh() throws IOException, Refused, SignedOut {
        if (store.get(COOKIE) == null) throw new SignedOut();
        // The server accepts the same token again for fifteen seconds: a lost answer is asked again at once, not later.
        for (int i = 0; ; i++) {
            try { enter(send("POST", "/auth/refresh", null, true)); return; }
            catch (Refused e) { if (e.status == 401) { forget(); throw new SignedOut(); } throw e; }
            catch (IOException e) { if (i == 2) throw e; try { Thread.sleep(retryPauseMs); } catch (InterruptedException x) { Thread.currentThread().interrupt(); throw e; } }
        }
    }
    private synchronized Object call(String method, String path, JSONObject body) throws IOException, Refused, SignedOut {
        if (access == null || System.currentTimeMillis() > accessUntil) refresh();
        try { return request(method, path, body, true, false); } catch (Refused e) { if (e.status != 401) throw e; }
        refresh(); try { return request(method, path, body, true, false); } catch (Refused e) { if (e.status == 401) { forget(); throw new SignedOut(); } throw e; }
    }
    private JSONObject send(String method, String path, JSONObject body, boolean cookie) throws IOException, Refused { Object o = request(method, path, body, false, cookie); return o instanceof JSONObject ? (JSONObject) o : new JSONObject(); }

    private Object request(String method, String path, JSONObject body, boolean bearer, boolean cookie) throws IOException, Refused {
        String base = server(); if (base == null) throw new IOException("no server");
        HttpURLConnection c = (HttpURLConnection) new URL(base + "/api/v1" + path).openConnection();
        try {
            c.setRequestMethod(method); c.setConnectTimeout(15000); c.setReadTimeout(30000); c.setInstanceFollowRedirects(false); c.setUseCaches(false);
            c.setRequestProperty("Accept", "application/json"); if (bearer) c.setRequestProperty("Authorization", "Bearer " + access);
            if (cookie) { c.setRequestProperty("X-Requested-With", "oures"); c.setRequestProperty("Cookie", "oures_refresh=" + store.get(COOKIE)); }
            if ("POST".equals(method)) { c.setDoOutput(true); byte[] b = body == null ? new byte[0] : body.toString().getBytes(StandardCharsets.UTF_8); if (body != null) c.setRequestProperty("Content-Type", "application/json; charset=utf-8"); c.getOutputStream().write(b); }
            int status = c.getResponseCode();
            for (Map.Entry<String, List<String>> h : c.getHeaderFields().entrySet()) if ("Set-Cookie".equalsIgnoreCase(h.getKey())) for (String v : h.getValue()) if (v.startsWith("oures_refresh=")) { String t = v.substring(14).split(";", 2)[0]; if (!t.isEmpty()) store.put(COOKIE, t); }
            InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream(); String text = in == null ? "" : read(in);
            if (status == 204) return new JSONObject();
            boolean json = String.valueOf(c.getContentType()).contains("json");
            if (status >= 200 && status < 300 && json) return text.trim().startsWith("[") ? new JSONArray(text) : new JSONObject(text);
            if (json) throw new Refused(new JSONObject(text).optString("code", "UNEXPECTED"), status);
            // A hotel or operator page, or a proxy in front of a stopped server: not an answer of the platform, so nothing was recorded.
            throw new IOException("unexpected answer " + status);
        } catch (JSONException e) { throw new IOException("unreadable answer", e); } finally { c.disconnect(); }
    }
    private static String read(InputStream in) throws IOException { try { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0) o.write(b, 0, n); return new String(o.toByteArray(), StandardCharsets.UTF_8); } finally { in.close(); } }
    static JSONObject json(Object... kv) { try { JSONObject o = new JSONObject(); for (int i = 0; i < kv.length; i += 2) o.put((String) kv[i], kv[i + 1] == null ? JSONObject.NULL : kv[i + 1]); return o; } catch (JSONException e) { throw new IllegalStateException(e); } }

    public JSONObject options() throws IOException, Refused, SignedOut { return (JSONObject) call("GET", "/tracking/options", null); }
    public JSONObject start(Store.Session s, String device, String version) throws IOException, Refused, SignedOut {
        return (JSONObject) call("POST", "/tracking/sessions", json("id", s.id, "vehicleId", s.vehicleId, "tourId", s.tourId, "startedAt", Fix.iso(s.startedAt), "noticeAcceptedAt", Fix.iso(s.noticeAt), "device", device, "appVersion", version));
    }
    JSONObject points(String id, JSONArray points, int pending) throws IOException, Refused, SignedOut { return (JSONObject) call("POST", "/tracking/sessions/" + id + "/points", json("points", points, "pending", pending)); }
    public JSONObject end(String id, long at, int expected) throws IOException, Refused, SignedOut { return (JSONObject) call("POST", "/tracking/sessions/" + id + "/end", json("endedAt", Fix.iso(at), "expected", expected)); }
}
