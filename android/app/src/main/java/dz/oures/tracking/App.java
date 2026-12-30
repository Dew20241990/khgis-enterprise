package dz.oures.tracking;

import android.app.Application;
import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import dz.oures.tracking.core.Api;
import dz.oures.tracking.core.Seal;
import dz.oures.tracking.core.Store;
import dz.oures.tracking.core.Sync;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** The parts shared by the screen and the recording service. */
public final class App extends Application {
    public Store store; public Api api; public Sync sync;
    /** Network work, one task at a time. Recording never waits for it. */
    public final ExecutorService net = Executors.newSingleThreadExecutor();
    public volatile Sync.Result last; public volatile long lastSentAt;

    @Override public void onCreate() { super.onCreate(); store = new Store(new DeviceSql(this), new Seal(dataKey())); api = new Api(store); sync = new Sync(store, api); }
    public static App of(Context c) { return (App) c.getApplicationContext(); }
    public Sync.Result send() { Sync.Result r = sync.run(System.currentTimeMillis()); last = r; if (r.outcome == Sync.Outcome.OK) lastSentAt = System.currentTimeMillis(); return r; }

    /** A random key encrypts the data; the phone's key store, which never gives its own key away, encrypts that key. */
    private SecretKey dataKey() {
        try {
            KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); SecretKey master = (SecretKey) ks.getKey("oures", null);
            android.content.SharedPreferences p = getSharedPreferences("key", MODE_PRIVATE); String kept = p.getString("wrapped", null);
            if (master == null) {
                KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
                g.init(new KeyGenParameterSpec.Builder("oures", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build()); master = g.generateKey();
            }
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            if (kept != null) { byte[] b = android.util.Base64.decode(kept, android.util.Base64.NO_WRAP); c.init(Cipher.DECRYPT_MODE, master, new GCMParameterSpec(128, b, 0, 12)); return new SecretKeySpec(c.doFinal(b, 12, b.length - 12), "AES"); }
            byte[] raw = new byte[32]; new SecureRandom().nextBytes(raw); c.init(Cipher.ENCRYPT_MODE, master); byte[] iv = c.getIV(), body = c.doFinal(raw), out = new byte[iv.length + body.length];
            System.arraycopy(iv, 0, out, 0, iv.length); System.arraycopy(body, 0, out, iv.length, body.length);
            if (!p.edit().putString("wrapped", android.util.Base64.encodeToString(out, android.util.Base64.NO_WRAP)).commit()) throw new IllegalStateException("key not kept");
            return new SecretKeySpec(raw, "AES");
        } catch (GeneralSecurityException | java.io.IOException e) { throw new IllegalStateException(e); }
    }
}
