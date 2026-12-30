package dz.oures.tracking.core;

/** Which positions are recorded: a movement of eight metres, or one position a minute when the vehicle stands still. */
public final class Sampler {
    public static final double MOVE_M = 8; public static final long STILL_MS = 60_000;
    private Fix last;
    public boolean take(Fix f) {
        if (!f.usable()) return false;
        if (last != null) {
            long dt = f.timeMs - last.timeMs;
            if (dt <= 0) return false; // the receiver repeats its last position
            if (dt < STILL_MS && Fix.metres(last.lat, last.lng, f.lat, f.lng) < MOVE_M) return false;
        }
        last = f; return true;
    }
}
