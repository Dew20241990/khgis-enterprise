package dz.oures.tracking.core;

import java.util.List;
import java.util.Map;

/** The few database operations the queue needs. The phone uses its own SQLite, the tests another one, with the same statements. */
public interface Sql {
    void exec(String sql, Object... args);
    List<Map<String, Object>> rows(String sql, Object... args);
    /** All or nothing. */
    void atomic(Runnable work);
}
