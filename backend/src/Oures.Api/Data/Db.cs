using System.Collections.Concurrent;
using Oures.Api.Infrastructure;

namespace Oures.Api.Data;

/// <summary>The signed-in person, rebuilt from the database for each request.</summary>
public sealed record Caller(Guid Id, string Username, IReadOnlySet<string> Permissions, IReadOnlyList<string> Roles, Guid? EmployeeId, bool MustChangePassword)
{
    public bool Can(string permission) => Permissions.Contains(permission);
    public void Require(string permission) { if (!Can(permission)) throw new OpsException("FORBIDDEN"); }
}

/// <summary>One database transaction. Business code only sees this class, not the driver.</summary>
public sealed class Tx
{
    private readonly PgConnection _c;
    internal Tx(PgConnection c, Caller? caller) { _c = c; Caller = caller; }
    public Caller? Caller { get; }
    public Caller Me => Caller ?? throw new OpsException("UNAUTHENTICATED");
    public List<Row> Many(string sql, params object?[] args) => _c.Execute(sql, args).Rows;
    public Row? One(string sql, params object?[] args) => _c.Execute(sql, args).Rows.FirstOrDefault();
    public string? Scalar(string sql, params object?[] args) => One(sql, args)?[0];
    public bool Is(string sql, params object?[] args) => Scalar(sql, args) == "t";
    public int Exec(string sql, params object?[] args) => _c.Execute(sql, args).Affected;
    /// <summary>Locks a record for the rest of the transaction, or refuses when it does not exist.</summary>
    public Row Lock(string table, Guid id) => One($"SELECT * FROM ops.{table} WHERE id = $1 FOR UPDATE", id) ?? throw new OpsException("NOT_FOUND");
    public string Doc(string resource, object id) => Scalar($"SELECT doc FROM api.\"{resource}\" WHERE id = $1", id.ToString()) ?? throw new OpsException("NOT_FOUND");
    public string Ref(string prefix, int pad) => Scalar("SELECT ops.next_ref($1, $2::int)", prefix, pad)!;
    public void Set(string name, string? value) => Exec("SELECT set_config($1, $2, true)", name, value ?? "");
    /// <summary>Name of the action recorded in the audit journal for the following writes.</summary>
    public void Action(string action) => Set("ops.action", action);
}

public sealed class Db(string connectionString, ILogger<Db> log) : IDisposable
{
    private readonly ConcurrentBag<PgConnection> _idle = [];
    private readonly SemaphoreSlim _slots = new(20);

    public T Run<T>(Caller? caller, string? ip, string? trace, Func<Tx, T> work)
    {
        if (!_slots.Wait(TimeSpan.FromSeconds(10))) throw new OpsException("SERVER_BUSY");
        PgConnection? c = null;
        try
        {
            while (_idle.TryTake(out c) && !c.Healthy) { c.Dispose(); c = null; }
            c ??= new PgConnection(connectionString + " client_encoding=UTF8 application_name=oures-api");
            c.Execute("BEGIN");
            var tx = new Tx(c, caller);
            tx.Exec("SELECT set_config('ops.user_id', $1, true), set_config('ops.username', $2, true), set_config('ops.ip', $3, true), set_config('ops.trace', $4, true), set_config('statement_timeout', '20s', true), set_config('TimeZone', 'Africa/Algiers', true)",
                caller?.Id.ToString() ?? "", caller?.Username ?? "", ip ?? "", trace ?? "");
            var result = work(tx);
            c.Execute("COMMIT");
            return result;
        }
        catch (Exception e)
        {
            try { c?.Execute("ROLLBACK"); } catch (PgException) { /* the connection is discarded below */ }
            if (e is PgException { SqlState: ['0', '8', ..] } p) { log.LogError("Database unavailable: {Message}", p.Message); throw new OpsException("DATABASE_UNAVAILABLE"); }
            throw;
        }
        finally
        {
            if (c is { Healthy: true }) _idle.Add(c); else c?.Dispose();
            _slots.Release();
        }
    }
    public void Dispose() { while (_idle.TryTake(out var c)) c.Dispose(); }
}
