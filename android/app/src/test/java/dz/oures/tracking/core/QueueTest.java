package dz.oures.tracking.core;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Collections;
import java.util.Locale;
import javax.crypto.spec.SecretKeySpec;
import org.junit.Before;
import org.junit.Test;

public class QueueTest {
    static final Seal SEAL = new Seal(new SecretKeySpec(new byte[32], "AES"));
    Path file; Store store; static final long T = 1_800_000_000_000L;
    static Fix fix(double lat, long t) { return new Fix(lat, 7.14, 5f, 3f, 90f, t, false); }
    @Before public void open() throws Exception { file = Files.createTempFile("q", ".db"); store = new Store(new JdbcSql(file.toString()), SEAL); store.prepare("s1", "v", "VH-1", "t", "TRN-1", T); store.started("s1", "SUV-1"); }

    @Test public void positionsSurviveARestartAndKeepTheirOrder() {
        for (int i = 0; i < 3; i++) assertEquals(i + 1, store.add("s1", fix(35 + i, T + i)));
        Store again = new Store(new JdbcSql(file.toString()), SEAL); assertEquals("s1", again.current().id); assertTrue(again.current().running());
        assertEquals(4, again.add("s1", fix(36, T + 9))); assertEquals(java.util.Arrays.asList(1, 2, 3, 4), again.next("s1").seqs); assertEquals(4, again.counts("s1").pending);
    }
    @Test public void nothingLeavesTheQueueWithoutConfirmation() throws Exception {
        store.add("s1", fix(35, T)); store.add("s1", fix(35.1, T + 1)); Store.Batch b = store.next("s1"); assertEquals(2, store.next("s1").seqs.size());
        store.confirm("s1", b, Collections.singletonMap(2, "TRACK_TIME_FUTURE")); Store.Counts c = store.counts("s1"); assertEquals(2, c.recorded); assertEquals(0, c.pending); assertEquals(1, c.refused);
        assertEquals("2027-01-15T08:00:00.000Z", b.points.getJSONObject(0).getString("recordedAt")); assertFalse(b.points.getJSONObject(0).has("altitude"));
    }
    @Test public void aFinishedSessionTakesNoMorePositionsAndNeverEndsBeforeItsLast() {
        store.add("s1", fix(35, T + 5000)); store.end("s1", T + 1000, false); assertEquals(0, store.add("s1", fix(36, T + 6000))); assertNull(store.current()); assertEquals(T + 5000, store.session("s1").endedAt);
    }
    @Test(expected = IllegalStateException.class) public void onlyOneSessionAtATime() { store.prepare("s2", "v", "", "t", "", T); }
    @Test public void positionsAndTokensAreNotReadableInTheFile() throws Exception {
        store.add("s1", fix(35.123456, T)); store.put("refresh", "very-secret-token"); String raw = new String(Files.readAllBytes(file), StandardCharsets.ISO_8859_1);
        assertFalse(raw.contains("35.123456")); assertFalse(raw.contains("very-secret-token")); assertEquals("very-secret-token", store.get("refresh"));
    }
    @Test public void onlyOldCompleteSessionsAreCleaned() {
        store.add("s1", fix(35, T)); store.end("s1", T, false); long later = T + 40L * 86400000; store.clean(later); assertNotNull(store.session("s1")); store.done("s1"); store.clean(T + 86400000); assertNotNull(store.session("s1")); store.clean(later); assertNull(store.session("s1"));
    }
    @Test public void samplerKeepsMovementsAndOnePositionAMinute() {
        Sampler s = new Sampler(); assertTrue(s.take(fix(35, T))); assertFalse(s.take(fix(35, T + 10_000))); assertFalse(s.take(fix(35.00005, T + 20_000))); assertTrue(s.take(fix(35.0001, T + 30_000))); assertTrue(s.take(fix(35.0001, T + 90_000))); assertFalse(s.take(fix(35.5, T + 90_000))); assertFalse(s.take(new Fix(0, 0, null, null, null, T + 99_000, false)));
    }
    @Test public void timesUseLatinDigitsInArabic() { Locale d = Locale.getDefault(); try { Locale.setDefault(new Locale("ar", "EG")); assertEquals("2027-01-15T08:00:00.000Z", Fix.iso(T)); assertEquals(T, Fix.parse(Fix.iso(T))); } finally { Locale.setDefault(d); } }
    @Test public void addresses() { assertEquals("https://geo.lan", Api.address(" geo.lan/ ")); assertEquals("https://10.0.0.5:8443", Api.address("https://10.0.0.5:8443")); assertNull(Api.address("http://geo.lan")); assertNull(Api.address("https://geo.lan/x")); assertNull(Api.address("")); }
}
