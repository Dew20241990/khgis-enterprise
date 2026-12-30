package dz.oures.tracking.core;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** A real SQLite file for the tests, so that a restart of the application can be reproduced. */
final class JdbcSql implements Sql {
    final Connection c;
    JdbcSql(String file) { try { Class.forName("org.sqlite.JDBC"); c = DriverManager.getConnection("jdbc:sqlite:" + file); } catch (SQLException | ClassNotFoundException e) { throw new IllegalStateException(e); } }
    private PreparedStatement bind(String sql, Object... a) throws SQLException { PreparedStatement s = c.prepareStatement(sql); for (int i = 0; i < a.length; i++) s.setObject(i + 1, a[i]); return s; }
    @Override public void exec(String sql, Object... a) { try (PreparedStatement s = bind(sql, a)) { s.execute(); } catch (SQLException e) { throw new IllegalStateException(e); } }
    @Override public List<Map<String, Object>> rows(String sql, Object... a) {
        try (PreparedStatement s = bind(sql, a); ResultSet r = s.executeQuery()) { List<Map<String, Object>> out = new ArrayList<>(); while (r.next()) { Map<String, Object> m = new LinkedHashMap<>(); for (int i = 1; i <= r.getMetaData().getColumnCount(); i++) m.put(r.getMetaData().getColumnLabel(i), r.getObject(i)); out.add(m); } return out; } catch (SQLException e) { throw new IllegalStateException(e); }
    }
    @Override public void atomic(Runnable w) { try { c.setAutoCommit(false); try { w.run(); c.commit(); } catch (RuntimeException e) { c.rollback(); throw e; } finally { c.setAutoCommit(true); } } catch (SQLException e) { throw new IllegalStateException(e); } }
}
