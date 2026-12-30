package dz.oures.tracking.core;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The phone's record of its sessions and positions. A position leaves the "to send" list only when the server has confirmed it.
 * A refused one stays here with the server's reason, so that nothing disappears without a trace.
 */
public final class Store {
    public static final String STARTING = "STARTING", ACTIVE = "ACTIVE", ENDED = "ENDED", DONE = "DONE";
    public static final int BATCH = 200;
    private static final long KEEP_MS = 30L * 24 * 3600 * 1000;

    public static final class Session {
        public final String id, vehicleId, vehicle, tourId, tour, state, ref; public final long startedAt, endedAt, noticeAt; public final boolean closedByOffice;
        Session(Map<String, Object> r) { id = str(r, "id"); vehicleId = str(r, "vehicle_id"); vehicle = str(r, "vehicle"); tourId = str(r, "tour_id"); tour = str(r, "tour"); state = str(r, "state"); ref = str(r, "ref"); startedAt = num(r, "started_at"); endedAt = num(r, "ended_at"); noticeAt = num(r, "notice_at"); closedByOffice = num(r, "office") == 1; }
        public boolean running() { return ACTIVE.equals(state); }
    }
    public static final class Counts { public int recorded, pending, refused; public long lastAt; }
    public static final class Batch { public final List<Integer> seqs = new ArrayList<Integer>(); public final JSONArray points = new JSONArray(); }

    private final Sql db; private final Seal seal;
    public Store(Sql db, Seal seal) {
        this.db = db; this.seal = seal;
        db.exec("CREATE TABLE IF NOT EXISTS session (id TEXT PRIMARY KEY, ref TEXT NOT NULL DEFAULT '', vehicle_id TEXT NOT NULL, vehicle TEXT NOT NULL, tour_id TEXT NOT NULL, tour TEXT NOT NULL, state TEXT NOT NULL, started_at INTEGER NOT NULL, ended_at INTEGER NOT NULL DEFAULT 0, notice_at INTEGER NOT NULL, office INTEGER NOT NULL DEFAULT 0)");
        db.exec("CREATE TABLE IF NOT EXISTS point (session_id TEXT NOT NULL, seq INTEGER NOT NULL, body BLOB NOT NULL, recorded_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'PENDING', code TEXT NOT NULL DEFAULT '', PRIMARY KEY (session_id, seq))");
        db.exec("CREATE INDEX IF NOT EXISTS point_state ON point (session_id, state, seq)");
        db.exec("CREATE TABLE IF NOT EXISTS setting (name TEXT PRIMARY KEY, value BLOB NOT NULL)");
        db.exec("CREATE TABLE IF NOT EXISTS event (at INTEGER NOT NULL, kind TEXT NOT NULL, detail TEXT NOT NULL)");
    }
    private static String str(Map<String, Object> r, String k) { Object v = r.get(k); return v == null ? "" : v.toString(); }
    private static long num(Map<String, Object> r, String k) { Object v = r.get(k); return v == null ? 0 : ((Number) v).longValue(); }

    // ── settings, sealed ──
    public synchronized void put(String name, String value) { if (value == null) db.exec("DELETE FROM setting WHERE name = ?", name); else db.exec("INSERT OR REPLACE INTO setting (name, value) VALUES (?, ?)", name, seal.close(value.getBytes(StandardCharsets.UTF_8))); }
    public synchronized String get(String name) { List<Map<String, Object>> r = db.rows("SELECT value FROM setting WHERE name = ?", name); return r.isEmpty() ? null : new String(seal.open((byte[]) r.get(0).get("value")), StandardCharsets.UTF_8); }

    // ── sessions ──
    public synchronized void prepare(String id, String vehicleId, String vehicle, String tourId, String tour, long now) {
        if (current() != null) throw new IllegalStateException("a session is already open");
        db.exec("INSERT INTO session (id, vehicle_id, vehicle, tour_id, tour, state, started_at, notice_at) VALUES (?, ?, ?, ?, ?, 'STARTING', ?, ?)", id, vehicleId, vehicle, tourId, tour, now, now);
    }
    public synchronized void started(String id, String ref) { db.exec("UPDATE session SET state = 'ACTIVE', ref = ? WHERE id = ? AND state = 'STARTING'", ref, id); }
    /** The server refused the start: nothing was recorded yet. */
    public synchronized void abandon(String id) { db.exec("DELETE FROM session WHERE id = ? AND state = 'STARTING'", id); }
    /** The session being started or recorded, if any. */
    public synchronized Session current() { return one("SELECT * FROM session WHERE state IN ('STARTING', 'ACTIVE') ORDER BY started_at DESC LIMIT 1"); }
    public synchronized Session session(String id) { return one("SELECT * FROM session WHERE id = ?", id); }
    private Session one(String sql, Object... a) { List<Map<String, Object>> r = db.rows(sql, a); return r.isEmpty() ? null : new Session(r.get(0)); }
    /** Sessions the server does not know completely yet, oldest first. */
    public synchronized List<Session> open() { List<Session> out = new ArrayList<Session>(); for (Map<String, Object> r : db.rows("SELECT * FROM session WHERE state IN ('ACTIVE', 'ENDED') ORDER BY started_at")) out.add(new Session(r)); return out; }
    public synchronized List<Session> recent() { List<Session> out = new ArrayList<Session>(); for (Map<String, Object> r : db.rows("SELECT * FROM session WHERE state <> 'STARTING' ORDER BY started_at DESC LIMIT 20")) out.add(new Session(r)); return out; }
    /** The phone's clock may be behind the receiver's time: the end is never earlier than the last position. */
    public synchronized void end(String id, long now, boolean office) { db.exec("UPDATE session SET state = 'ENDED', ended_at = max(?, coalesce((SELECT max(recorded_at) FROM point WHERE session_id = session.id), 0)), office = ? WHERE id = ? AND state = 'ACTIVE'", now, office ? 1 : 0, id); }
    public synchronized void done(String id) { db.exec("UPDATE session SET state = 'DONE' WHERE id = ? AND state = 'ENDED'", id); }

    // ── positions ──
    /** Returns the number given to the position, or 0 when no session is running. */
    public synchronized int add(final String id, final Fix f) {
        final int[] seq = {0};
        db.atomic(new Runnable() { @Override public void run() {
            Session s = session(id); if (s == null || !s.running()) return;
            seq[0] = (int) num(db.rows("SELECT coalesce(max(seq), 0) + 1 AS n FROM point WHERE session_id = ?", id).get(0), "n");
            try { db.exec("INSERT INTO point (session_id, seq, body, recorded_at) VALUES (?, ?, ?, ?)", id, seq[0], seal.close(f.json().toString().getBytes(StandardCharsets.UTF_8)), f.timeMs); } catch (JSONException e) { throw new IllegalStateException(e); }
        } });
        return seq[0];
    }
    public synchronized Batch next(String id) {
        Batch b = new Batch();
        for (Map<String, Object> r : db.rows("SELECT seq, body FROM point WHERE session_id = ? AND state = 'PENDING' ORDER BY seq LIMIT " + BATCH, id)) {
            int seq = (int) num(r, "seq");
            try { b.points.put(new JSONObject(new String(seal.open((byte[]) r.get("body")), StandardCharsets.UTF_8)).put("seq", seq)); b.seqs.add(seq); } catch (JSONException e) { throw new IllegalStateException(e); }
        }
        return b;
    }
    /** Called only after the server's answer. */
    public synchronized void confirm(final String id, final Batch b, final Map<Integer, String> refused) {
        db.atomic(new Runnable() { @Override public void run() {
            for (Integer seq : b.seqs) { String code = refused.get(seq); db.exec("UPDATE point SET state = ?, code = ? WHERE session_id = ? AND seq = ?", code == null ? "SENT" : "REFUSED", code == null ? "" : code, id, seq); }
        } });
    }
    public synchronized Counts counts(String id) {
        Counts c = new Counts(); Map<String, Object> r = db.rows("SELECT count(*) AS n, sum(state = 'PENDING') AS p, sum(state = 'REFUSED') AS x, max(recorded_at) AS t FROM point WHERE session_id = ?", id).get(0);
        c.recorded = (int) num(r, "n"); c.pending = (int) num(r, "p"); c.refused = (int) num(r, "x"); c.lastAt = num(r, "t"); return c;
    }
    public synchronized int pending() { return (int) num(db.rows("SELECT count(*) AS n FROM point WHERE state = 'PENDING'").get(0), "n"); }

    /** Interruptions worth explaining later: receiver switched off, service restarted, permission withdrawn. */
    public synchronized void event(long now, String kind, String detail) { db.exec("INSERT INTO event (at, kind, detail) VALUES (?, ?, ?)", now, kind, detail); }
    /** Frees space: only sessions the server has completely, after thirty days, and never a refused position before that. */
    public synchronized void clean(final long now) {
        db.atomic(new Runnable() { @Override public void run() {
            db.exec("DELETE FROM point WHERE session_id IN (SELECT id FROM session WHERE state = 'DONE' AND ended_at < ?)", now - KEEP_MS);
            db.exec("DELETE FROM session WHERE state = 'DONE' AND ended_at < ?", now - KEEP_MS); db.exec("DELETE FROM event WHERE at < ?", now - KEEP_MS);
        } });
    }
}
