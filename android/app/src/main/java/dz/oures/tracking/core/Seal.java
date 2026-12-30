package dz.oures.tracking.core;

import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Encrypts what stays on the phone (AES-GCM). The key itself is protected by the phone's key store. */
public final class Seal {
    private static final int IV = 12;
    private final SecretKey key;
    private final SecureRandom random = new SecureRandom();
    public Seal(SecretKey key) { this.key = key; }

    public byte[] close(byte[] plain) {
        try {
            byte[] iv = new byte[IV]; random.nextBytes(iv);
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, key, new GCMParameterSpec(128, iv));
            byte[] body = c.doFinal(plain); byte[] out = new byte[IV + body.length];
            System.arraycopy(iv, 0, out, 0, IV); System.arraycopy(body, 0, out, IV, body.length); return out;
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
    public byte[] open(byte[] sealed) {
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, sealed, 0, IV));
            return c.doFinal(sealed, IV, sealed.length - IV);
        } catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }
}
