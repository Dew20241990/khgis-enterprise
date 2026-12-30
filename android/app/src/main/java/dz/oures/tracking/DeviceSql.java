package dz.oures.tracking;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteProgram;
import android.database.sqlite.SQLiteCursor;
import android.database.sqlite.SQLiteCursorDriver;
import android.database.sqlite.SQLiteQuery;
import dz.oures.tracking.core.Sql;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** The phone's SQLite, in the application's private folder. Every write reaches the storage before it is counted. */
final class DeviceSql implements Sql {
    private final SQLiteDatabase db;
    DeviceSql(Context c) {
        db = new SQLiteOpenHelper(c, "tracking.db", null, 1) { @Override public void onCreate(SQLiteDatabase d) { } @Override public void onUpgrade(SQLiteDatabase d, int a, int b) { } }.getWritableDatabase();
        db.enableWriteAheadLogging(); try (Cursor x = db.rawQuery("PRAGMA synchronous = FULL", null)) { x.moveToFirst(); }
    }
    @Override public void exec(String sql, Object... a) { db.execSQL(sql, a); }
    @Override public List<Map<String, Object>> rows(String sql, final Object... a) {
        List<Map<String, Object>> out = new ArrayList<Map<String, Object>>();
        // rawQuery binds only text, which would not compare equal to numbers: the values are bound with their own type.
        try (Cursor c = db.rawQueryWithFactory(new SQLiteDatabase.CursorFactory() { @Override public Cursor newCursor(SQLiteDatabase d, SQLiteCursorDriver driver, String table, SQLiteQuery q) { bind(q, a); return new SQLiteCursor(driver, table, q); } }, sql, null, "")) {
            while (c.moveToNext()) {
                Map<String, Object> m = new HashMap<String, Object>();
                for (int i = 0; i < c.getColumnCount(); i++) switch (c.getType(i)) {
                    case Cursor.FIELD_TYPE_INTEGER: m.put(c.getColumnName(i), c.getLong(i)); break; case Cursor.FIELD_TYPE_FLOAT: m.put(c.getColumnName(i), c.getDouble(i)); break;
                    case Cursor.FIELD_TYPE_BLOB: m.put(c.getColumnName(i), c.getBlob(i)); break; case Cursor.FIELD_TYPE_STRING: m.put(c.getColumnName(i), c.getString(i)); break; default: m.put(c.getColumnName(i), null);
                }
                out.add(m);
            }
        }
        return out;
    }
    private static void bind(SQLiteProgram q, Object[] a) { for (int i = 0; i < a.length; i++) { Object v = a[i]; if (v instanceof Number) q.bindLong(i + 1, ((Number) v).longValue()); else if (v instanceof byte[]) q.bindBlob(i + 1, (byte[]) v); else q.bindString(i + 1, String.valueOf(v)); } }
    @Override public void atomic(Runnable w) { db.beginTransaction(); try { w.run(); db.setTransactionSuccessful(); } finally { db.endTransaction(); } }
}
