using System.Runtime.InteropServices;
using System.Text;

namespace Oures.Api.Data;

/// <summary>
/// Thin binding to libpq, PostgreSQL's own client library (package libpq5). Every value travels as a bound parameter,
/// never inside the SQL text. Only this file and Db.cs know which driver is used.
/// </summary>
internal static class LibPq
{
    private const string Lib = "libpq.so.5";
    [DllImport(Lib)] public static extern IntPtr PQconnectdb([MarshalAs(UnmanagedType.LPUTF8Str)] string conninfo);
    [DllImport(Lib)] public static extern int PQstatus(IntPtr conn);
    [DllImport(Lib)] public static extern void PQfinish(IntPtr conn);
    [DllImport(Lib)] public static extern IntPtr PQerrorMessage(IntPtr conn);
    [DllImport(Lib)] public static extern int PQtransactionStatus(IntPtr conn);
    [DllImport(Lib)] public static extern IntPtr PQexecParams(IntPtr conn, [MarshalAs(UnmanagedType.LPUTF8Str)] string command, int nParams, IntPtr paramTypes, IntPtr[]? values, IntPtr lengths, IntPtr formats, int resultFormat);
    [DllImport(Lib)] public static extern int PQresultStatus(IntPtr res);
    [DllImport(Lib)] public static extern IntPtr PQresultErrorField(IntPtr res, int field);
    [DllImport(Lib)] public static extern int PQntuples(IntPtr res);
    [DllImport(Lib)] public static extern int PQnfields(IntPtr res);
    [DllImport(Lib)] public static extern IntPtr PQfname(IntPtr res, int col);
    [DllImport(Lib)] public static extern IntPtr PQgetvalue(IntPtr res, int row, int col);
    [DllImport(Lib)] public static extern int PQgetlength(IntPtr res, int row, int col);
    [DllImport(Lib)] public static extern int PQgetisnull(IntPtr res, int row, int col);
    [DllImport(Lib)] public static extern IntPtr PQcmdTuples(IntPtr res);
    [DllImport(Lib)] public static extern void PQclear(IntPtr res);

    public static string Text(IntPtr p) => p == IntPtr.Zero ? "" : Marshal.PtrToStringUTF8(p) ?? "";
    public static string Text(IntPtr p, int bytes) => Marshal.PtrToStringUTF8(p, bytes);
}

public sealed class PgException(string sqlState, string message, string constraint) : Exception(message)
{
    public string SqlState { get; } = sqlState;
    public string Constraint { get; } = constraint;
}

public sealed class Row(Dictionary<string, int> columns, string?[] values)
{
    public string? this[string name] => values[columns[name]];
    public string? this[int i] => values[i];
    public string Str(string name) => this[name] ?? "";
    public Guid Id(string name) => Guid.Parse(this[name]!);
    public Guid? MaybeId(string name) => this[name] is { } v ? Guid.Parse(v) : null;
    public int Int(string name) => int.Parse(this[name]!);
    public bool Bool(string name) => this[name] == "t";
}

internal sealed class PgConnection : IDisposable
{
    private IntPtr _conn;
    public PgConnection(string conninfo)
    {
        _conn = LibPq.PQconnectdb(conninfo);
        if (LibPq.PQstatus(_conn) == 0) return;
        var message = LibPq.Text(LibPq.PQerrorMessage(_conn)).Trim();
        Dispose();
        throw new PgException("08001", message, "");
    }
    public bool Healthy => _conn != IntPtr.Zero && LibPq.PQstatus(_conn) == 0 && LibPq.PQtransactionStatus(_conn) == 0;

    public (List<Row> Rows, int Affected) Execute(string sql, params object?[] args)
    {
        var values = new IntPtr[args.Length];
        IntPtr res = IntPtr.Zero;
        try
        {
            for (var i = 0; i < args.Length; i++) values[i] = Marshal.StringToCoTaskMemUTF8(PgText.Of(args[i]));
            res = LibPq.PQexecParams(_conn, sql, args.Length, IntPtr.Zero, args.Length == 0 ? null : values, IntPtr.Zero, IntPtr.Zero, 0);
            var status = LibPq.PQresultStatus(res);
            if (status is not (1 or 2))
            {
                var state = LibPq.Text(LibPq.PQresultErrorField(res, 'C'));
                throw new PgException(state == "" ? "08006" : state, LibPq.Text(LibPq.PQresultErrorField(res, 'M')), LibPq.Text(LibPq.PQresultErrorField(res, 'n')));
            }
            var fields = LibPq.PQnfields(res);
            var columns = new Dictionary<string, int>(fields);
            for (var c = 0; c < fields; c++) columns[LibPq.Text(LibPq.PQfname(res, c))] = c;
            var rows = new List<Row>(LibPq.PQntuples(res));
            for (var r = 0; r < rows.Capacity; r++)
            {
                var cells = new string?[fields];
                for (var c = 0; c < fields; c++) if (LibPq.PQgetisnull(res, r, c) == 0) cells[c] = LibPq.Text(LibPq.PQgetvalue(res, r, c), LibPq.PQgetlength(res, r, c));
                rows.Add(new Row(columns, cells));
            }
            _ = int.TryParse(LibPq.Text(LibPq.PQcmdTuples(res)), out var affected);
            return (rows, affected);
        }
        finally
        {
            foreach (var p in values) Marshal.FreeCoTaskMem(p);
            if (res != IntPtr.Zero) LibPq.PQclear(res);
        }
    }
    public void Dispose() { if (_conn != IntPtr.Zero) { LibPq.PQfinish(_conn); _conn = IntPtr.Zero; } }
}

internal static class PgText
{
    public static string? Of(object? v) => v switch
    {
        null => null,
        string s => s.Contains('\0') ? throw new PgException("22021", "NUL character", "") : s,
        bool b => b ? "true" : "false",
        byte[] b => "\\x" + Convert.ToHexString(b),
        DateTimeOffset d => d.ToUniversalTime().ToString("O"),
        DateOnly d => d.ToString("yyyy-MM-dd"),
        IFormattable f and not System.Collections.IEnumerable => f.ToString(null, System.Globalization.CultureInfo.InvariantCulture),
        System.Collections.IEnumerable list => Array(list),
        _ => v.ToString(),
    };
    private static string Array(System.Collections.IEnumerable list)
    {
        var sb = new StringBuilder("{");
        foreach (var item in list)
        {
            if (sb.Length > 1) sb.Append(',');
            sb.Append('"').Append((Of(item) ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"")).Append('"');
        }
        return sb.Append('}').ToString();
    }
}
