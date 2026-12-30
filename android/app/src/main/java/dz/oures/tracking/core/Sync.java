package dz.oures.tracking.core;

import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Sends what waits on the phone, oldest first, and stops at the first failure: the rest stays for the next attempt. */
public final class Sync {
    public enum Outcome { OK, NO_NETWORK, SIGNED_OUT, REFUSED }
    public static final class Result { public Outcome outcome = Outcome.OK; public int sent; public String code = ""; /** The office closed the session being recorded. */ public boolean closedByOffice; }
    private final Store store; private final Api api;
    public Sync(Store store, Api api) { this.store = store; this.api = api; }

    public synchronized Result run(long now) {
        Result r = new Result();
        try { for (Store.Session s : store.open()) one(s, r, now); store.clean(now); }
        catch (IOException e) { r.outcome = Outcome.NO_NETWORK; }
        catch (Api.SignedOut e) { r.outcome = Outcome.SIGNED_OUT; }
        catch (Api.Refused e) { r.outcome = e.status >= 500 ? Outcome.NO_NETWORK : Outcome.REFUSED; r.code = e.code; }
        return r;
    }
    private void one(Store.Session s, Result r, long now) throws IOException, Api.Refused, Api.SignedOut {
        while (true) {
            Store.Batch b = store.next(s.id); Store.Counts c = store.counts(s.id);
            if (b.seqs.isEmpty() && !s.running()) break;
            // An empty delivery tells the office that the phone is alive when the vehicle stands still.
            JSONObject a = api.points(s.id, b.points, c.pending - b.seqs.size());
            Map<Integer, String> refused = new HashMap<Integer, String>(); JSONArray x = a.optJSONArray("refused");
            for (int i = 0; x != null && i < x.length(); i++) refused.put(x.optJSONObject(i).optInt("seq"), x.optJSONObject(i).optString("code"));
            if (a.optInt("accepted") + a.optInt("duplicates") + refused.size() != b.seqs.size()) throw new IOException("incomplete confirmation");
            store.confirm(s.id, b, refused); r.sent += a.optInt("accepted");
            if (s.running() && "ENDED".equals(a.optString("status"))) { store.end(s.id, now, true); r.closedByOffice = true; s = store.session(s.id); continue; }
            if (b.seqs.size() < Store.BATCH) break;
        }
        if (!s.running()) { Store.Counts c = store.counts(s.id); if (c.pending == 0) { api.end(s.id, s.endedAt, c.recorded - c.refused); store.done(s.id); } }
    }
    /** Tells the server at once that the work is over, even when positions still wait; the office then sees "synchronisation pending". */
    public synchronized void announceEnd(Store.Session s) throws IOException, Api.Refused, Api.SignedOut { Store.Counts c = store.counts(s.id); api.end(s.id, s.endedAt, c.recorded - c.refused); }
}
