import java.io.*; import java.util.*; import java.util.zip.*;
import org.objectweb.asm.*;
/** Adds to the API 23 library the few newer methods the application calls, so that it can be compiled where Google's SDK is unavailable. Signatures only; the phone supplies the real ones. */
public class ApiStubs implements Opcodes {
    static final Map<String, String[][]> ADD = new HashMap<>();
    static { ADD.put("android/app/Service", new String[][] {{"startForeground", "(ILandroid/app/Notification;I)V"}}); ADD.put("android/content/Context", new String[][] {{"startForegroundService", "(Landroid/content/Intent;)Landroid/content/ComponentName;"}}); ADD.put("android/app/NotificationManager", new String[][] {{"createNotificationChannel", "(Landroid/app/NotificationChannel;)V"}});
        ADD.put("android/app/Notification$Builder", new String[][] {{"<init>", "(Landroid/content/Context;Ljava/lang/String;)V"}, {"setForegroundServiceBehavior", "(I)Landroid/app/Notification$Builder;"}}); }
    static void method(ClassVisitor cw, String name, String desc) { MethodVisitor m = cw.visitMethod(ACC_PUBLIC, name, desc, null, null); m.visitCode(); m.visitTypeInsn(NEW, "java/lang/RuntimeException"); m.visitInsn(DUP); m.visitMethodInsn(INVOKESPECIAL, "java/lang/RuntimeException", "<init>", "()V", false); m.visitInsn(ATHROW); m.visitMaxs(9, 9); m.visitEnd(); }
    public static void main(String[] a) throws Exception {
        try (ZipFile in = new ZipFile(a[0]); ZipOutputStream out = new ZipOutputStream(new FileOutputStream(a[1]))) {
            for (Enumeration<? extends ZipEntry> e = in.entries(); e.hasMoreElements();) { ZipEntry z = e.nextElement(); if (!z.getName().endsWith(".class")) continue; byte[] b = in.getInputStream(z).readAllBytes(); String n = z.getName().replace(".class", "");
                if (ADD.containsKey(n)) { ClassWriter w = new ClassWriter(0); new ClassReader(b).accept(new ClassVisitor(ASM9, w) { @Override public void visitEnd() { for (String[] m : ADD.get(n)) method(this, m[0], m[1]); super.visitEnd(); } }, 0); b = w.toByteArray(); }
                out.putNextEntry(new ZipEntry(z.getName())); out.write(b); }
            ClassWriter w = new ClassWriter(0); w.visit(V1_8, ACC_PUBLIC | ACC_FINAL | ACC_SUPER, "android/app/NotificationChannel", null, "java/lang/Object", null); method(w, "<init>", "(Ljava/lang/String;Ljava/lang/CharSequence;I)V"); method(w, "setShowBadge", "(Z)V"); w.visitEnd(); out.putNextEntry(new ZipEntry("android/app/NotificationChannel.class")); out.write(w.toByteArray());
        }
    }
}
