package dz.oures.tracking.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Files;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;

/** The application's own code against a running platform (android/tests/run.sh). Skipped when no server is given. */
public class LiveServerTest {
    /** Sits between the phone and the server: cuts the network, or loses the answer after the server has done the work. */
    static final class Wire implements AutoCloseable {
        final ServerSocket in = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1")); final int to; volatile boolean cut; volatile String loseAnswerOf; volatile int lost;
        Wire(int to) throws IOException { this.to = to; Thread t = new Thread(() -> { while (!in.isClosed()) try { Socket s = in.accept(); new Thread(() -> serve(s)).start(); } catch (IOException e) { return; } }); t.setDaemon(true); t.start(); }
        String url() { return "http://127.0.0.1:" + in.getLocalPort(); }
        private void serve(Socket a) {
            try (Socket x = a) {
                if (cut) return; byte[] head = new byte[65536]; int n = 0; InputStream i = x.getInputStream(); int end; while ((end = new String(head, 0, n, "ISO-8859-1").indexOf("\r\n\r\n")) < 0) { int k = i.read(head, n, head.length - n); if (k < 0) return; n += k; }
                String h = new String(head, 0, end, "ISO-8859-1"); int len = 0; for (String l : h.split("\r\n")) if (l.toLowerCase().startsWith("content-length:")) len = Integer.parseInt(l.substring(15).trim());
                try (Socket b = new Socket("127.0.0.1", to)) {
                    OutputStream o = b.getOutputStream(); o.write((h.replaceAll("(?i)\r\nconnection:[^\r]*", "") + "\r\nConnection: close\r\n\r\n").getBytes("ISO-8859-1")); int got = n - end - 4; o.write(head, end + 4, got); byte[] buf = new byte[65536]; while (got < len) { int k = i.read(buf); if (k < 0) return; o.write(buf, 0, k); got += k; } o.flush();
                    java.io.ByteArrayOutputStream r = new java.io.ByteArrayOutputStream(); InputStream bi = b.getInputStream(); int k; while ((k = bi.read(buf)) > 0) r.write(buf, 0, k);
                    if (loseAnswerOf != null && h.contains(loseAnswerOf)) { loseAnswerOf = null; lost++; return; } x.getOutputStream().write(r.toByteArray()); x.getOutputStream().flush();
                }
            } catch (IOException e) { /* the phone sees a cut connection */ }
        }
        @Override public void close() throws IOException { in.close(); }
    }
    static final String PORT = System.getenv("OURES_TEST_PORT"); Wire wire; Store store; Api api; Sync sync; String file;
    @Before public void setUp() throws Exception { assumeTrue(PORT != null); wire = new Wire(Integer.parseInt(PORT)); file = Files.createTempFile("live", ".db").toString(); reopen(); api.server(wire.url()); }
    void reopen() { store = new Store(new JdbcSql(file), QueueTest.SEAL); api = new Api(store, 50); sync = new Sync(store, api); }
    static long now() { return System.currentTimeMillis(); }

    @Test public void aWholeWorkingDay() throws Exception {
        try { api.login(System.getenv("OURES_TEST_USER"), "wrong password"); throw new AssertionError("accepted"); } catch (Api.Refused e) { assertEquals("INVALID_CREDENTIALS", e.code); }
        api.login(System.getenv("OURES_TEST_USER"), System.getenv("OURES_TEST_PASSWORD")); assertTrue(api.signedIn());
        JSONObject v = api.options().getJSONArray("vehicles").getJSONObject(0); JSONObject t = v.getJSONArray("tours").getJSONObject(0); long begin = now() - 10 * 60000;
        String id = UUID.randomUUID().toString(); store.prepare(id, v.getString("id"), v.getString("code"), t.getString("id"), t.getString("ref"), begin);
        // The answer to the start is lost: the same start, sent again, opens no second session.
        wire.loseAnswerOf = "/tracking/sessions "; try { api.start(store.current(), "JVM test", "test"); throw new AssertionError("answer expected to be lost"); } catch (IOException e) { assertEquals(1, wire.lost); }
        store.started(id, api.start(store.current(), "JVM test", "test").getString("ref"));
        for (int i = 0; i < 30; i++) store.add(id, QueueTest.fix(35.42 + i * 0.0002, begin + i * 5000)); Sync.Result r = sync.run(now()); assertEquals(Sync.Outcome.OK, r.outcome); assertEquals(30, r.sent); assertEquals(0, store.pending());

        // No network: positions go on being recorded, and stay after the application is killed.
        wire.cut = true; for (int i = 30; i < 480; i++) store.add(id, QueueTest.fix(35.42 + i * 0.0002, begin + i * 1000 + 120000)); assertEquals(Sync.Outcome.NO_NETWORK, sync.run(now()).outcome); assertEquals(450, store.pending());
        reopen(); assertTrue(store.current().running()); assertEquals(450, store.pending());
        // Back online, one answer is lost after the server stored the points: they are sent again and counted once.
        wire.cut = false; wire.loseAnswerOf = "/points "; assertEquals(Sync.Outcome.NO_NETWORK, sync.run(now()).outcome); assertEquals(2, wire.lost); assertEquals(450, store.pending());
        r = sync.run(now()); assertEquals(Sync.Outcome.OK, r.outcome); assertEquals(250, r.sent); assertEquals(0, store.pending()); assertEquals("480", sql("SELECT count(*) FROM ops.tracking_points WHERE session_id = '" + id + "'"));
        assertEquals("480:1:480", sql("SELECT count(DISTINCT seq) || ':' || min(seq) || ':' || max(seq) FROM ops.tracking_points WHERE session_id = '" + id + "'"));
        assertEquals(Fix.iso(begin), sql("SELECT to_char(min(recorded_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"') FROM ops.tracking_points WHERE session_id = '" + id + "'"));

        // Work ends without network. The office learns the end first, then the last points complete the session.
        wire.cut = true; store.add(id, QueueTest.fix(35.52, now() - 2000)); store.end(id, now(), false); assertEquals(Sync.Outcome.NO_NETWORK, sync.run(now()).outcome); reopen(); wire.cut = false; sync.announceEnd(store.session(id)); assertEquals("SYNC_PENDING", state(id));
        assertEquals(Sync.Outcome.OK, sync.run(now()).outcome); assertEquals("COMPLETED", state(id)); assertEquals(Store.DONE, store.session(id).state);

        // A second session, closed by the office: the phone learns it, stops, and keeps what was refused.
        String two = UUID.randomUUID().toString(); store.prepare(two, v.getString("id"), "", t.getString("id"), "", now() - 5000); store.started(two, api.start(store.current(), "", "").getString("ref")); store.add(two, QueueTest.fix(35.4, now() - 3000)); sync.run(now());
        sql("UPDATE ops.tracking_sessions SET status = 'ENDED', ended_at = now(), end_reason = 'OFFICE', closed_by = user_id, close_note = 'test' WHERE id = '" + two + "'"); store.add(two, QueueTest.fix(35.41, now() + 30000)); r = sync.run(now()); assertTrue(r.closedByOffice); assertEquals(1, store.counts(two).refused); assertEquals(Store.DONE, store.session(two).state); assertEquals("COMPLETED", state(two));

        // An expired access and a lost refresh answer do not end the session on the phone.
        String before = store.get("refresh"); reopen(); wire.loseAnswerOf = "/auth/refresh "; api.options(); assertNotEquals(before, store.get("refresh")); assertEquals(3, wire.lost);
        // The account is closed: sending waits for a new sign-in, nothing recorded is lost.
        String three = UUID.randomUUID().toString(); store.prepare(three, v.getString("id"), "", t.getString("id"), "", now()); store.started(three, api.start(store.current(), "", "").getString("ref")); store.add(three, QueueTest.fix(35.4, now()));
        sql("UPDATE auth.refresh_tokens SET revoked_at = now()"); reopen(); assertEquals(Sync.Outcome.SIGNED_OUT, sync.run(now()).outcome); assertFalse(api.signedIn()); assertEquals(1, store.pending());
        api.login(System.getenv("OURES_TEST_USER"), System.getenv("OURES_TEST_PASSWORD")); assertEquals(Sync.Outcome.OK, sync.run(now()).outcome); assertEquals(0, store.pending()); store.end(three, now(), false); sync.run(now()); assertEquals("COMPLETED", state(three)); api.logout(); assertFalse(api.signedIn()); wire.close();
    }
    static String state(String id) throws Exception { return sql("SELECT doc->>'state' FROM api.\"trackingSessions\" WHERE id = '" + id + "'"); }
    static String sql(String q) throws Exception { Process p = new ProcessBuilder("psql", "-wXqAt", "-v", "ON_ERROR_STOP=1", "-c", q).redirectErrorStream(true).start(); String out = new String(p.getInputStream().readAllBytes(), "UTF-8").trim(); assertEquals(out, 0, p.waitFor()); return out; }
}
