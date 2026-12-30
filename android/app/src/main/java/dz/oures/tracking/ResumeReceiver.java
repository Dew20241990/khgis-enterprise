package dz.oures.tracking;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import dz.oures.tracking.core.Store;

/** After a restart of the phone, an update, or the watch alarm: a session that was running goes on. Without one, nothing happens. */
public final class ResumeReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        Store.Session s = App.of(c).store.current(); if (s == null || !s.running()) return;
        if (!TrackService.alive) App.of(c).store.event(System.currentTimeMillis(), "INTERRUPTED", String.valueOf(i.getAction()));
        TrackService.watch(c, true); if (!TrackService.alive) TrackService.ensure(c);
    }
}
