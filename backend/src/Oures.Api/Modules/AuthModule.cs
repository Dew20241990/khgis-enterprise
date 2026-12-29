using Oures.Api.Data;
using Oures.Api.Infrastructure;

namespace Oures.Api.Modules;

public static class AuthModule
{
    private const string Cookie = "oures_refresh";
    private const int MaxFailures = 5;
    public sealed record LoginRequest(string? Username, string? Password);
    public sealed record PasswordRequest(string? CurrentPassword, string? NewPassword);
    public sealed record UserCreate(string? Username, string? DisplayName, string? Password, string[]? Roles, Guid? EmployeeId);
    public sealed record UserUpdate(string? DisplayName, bool? IsActive, string[]? Roles);
    public sealed record ResetRequest(string? Password);
    public sealed record PermissionsUpdate(string[]? Permissions);

    public static void Map(RouteGroupBuilder api)
    {
        var a = api.MapGroup("/auth");
        a.MapPost("/login", (LoginRequest r, HttpContext c, Db db, Tokens t) =>
        {
            var name = (r.Username ?? "").Trim().ToLowerInvariant();
            // Failures are committed too, so the outcome is returned instead of thrown inside the transaction.
            var (error, session) = db.Run<(string?, object?)>(null, c.Ip(), c.TraceIdentifier, tx =>
            {
                tx.Set("ops.username", name.Length > 40 ? name[..40] : name);
                var u = tx.One("SELECT *, locked_until > now() AS locked FROM auth.users WHERE lower(username) = $1 FOR UPDATE", name);
                var ok = Passwords.Verify(u?["password_hash"], r.Password ?? "");
                if (u is null) { tx.Exec("SELECT audit.write('login_failed', 'users', '', 'unknown account')"); return ("INVALID_CREDENTIALS", null); }
                if (u["locked"] == "t") return ("ACCOUNT_LOCKED", null);
                if (!ok || !u.Bool("is_active"))
                {
                    tx.Exec("UPDATE auth.users SET failed_logins = CASE WHEN failed_logins + 1 >= $2::int THEN 0 ELSE failed_logins + 1 END, locked_until = CASE WHEN failed_logins + 1 >= $2::int THEN now() + interval '15 minutes' END WHERE id = $1", u["id"], MaxFailures);
                    tx.Exec("SELECT audit.write('login_failed', 'users', $1, $2)", u["id"], name);
                    return ("INVALID_CREDENTIALS", null);
                }
                tx.Exec("UPDATE auth.users SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = $1", u["id"]);
                tx.Set("ops.user_id", u["id"]);
                tx.Exec("SELECT audit.write('login', 'users', $1, $2)", u["id"], name);
                return (null, Open(c, tx, t, u.Id("id"), u.Id("security_stamp"), Guid.NewGuid()));
            });
            return error is null ? Results.Ok(session) : throw new OpsException(error);
        }).AllowAnonymous().RequireRateLimiting("login");

        a.MapPost("/refresh", (HttpContext c, Db db, Tokens t) =>
        {
            if (c.Request.Headers["X-Requested-With"] != "oures" || c.Request.Cookies[Cookie] is not { Length: > 0 } token) throw new OpsException("UNAUTHENTICATED");
            var session = db.Run<object?>(null, c.Ip(), c.TraceIdentifier, tx =>
            {
                var r = tx.One("SELECT r.*, u.security_stamp, r.expires_at > now() AND r.revoked_at IS NULL AND u.is_active AS valid, r.rotated_at < now() - interval '15 seconds' AS replayed FROM auth.refresh_tokens r JOIN auth.users u ON u.id = r.user_id WHERE token_sha256 = $1::bytea FOR UPDATE OF r", Tokens.Hash(token));
                if (r is null || !r.Bool("valid")) return null;
                if (r["replayed"] == "t")
                {
                    // An already exchanged token came back: someone copied it. Every session of the family ends.
                    tx.Exec("UPDATE auth.refresh_tokens SET revoked_at = now() WHERE family_id = $1 AND revoked_at IS NULL", r["family_id"]);
                    tx.Exec("SELECT audit.write('token_reuse', 'users', $1, '')", r["user_id"]);
                    return null;
                }
                tx.Exec("UPDATE auth.refresh_tokens SET rotated_at = coalesce(rotated_at, now()) WHERE id = $1", r["id"]);
                return Open(c, tx, t, r.Id("user_id"), r.Id("security_stamp"), r.Id("family_id"));
            });
            if (session is null) { Forget(c); throw new OpsException("UNAUTHENTICATED"); }
            return Results.Ok(session);
        }).AllowAnonymous();

        a.MapPost("/logout", (HttpContext c, Db db) =>
        {
            if (c.Request.Cookies[Cookie] is { Length: > 0 } token)
                db.Run(null, c.Ip(), null, tx => tx.Exec("UPDATE auth.refresh_tokens SET revoked_at = now() WHERE revoked_at IS NULL AND family_id = (SELECT family_id FROM auth.refresh_tokens WHERE token_sha256 = $1::bytea)", Tokens.Hash(token)));
            Forget(c);
            return Results.NoContent();
        }).AllowAnonymous();

        a.MapGet("/me", (HttpContext c, Db db) => Results.Ok(db.Run(null, null, null, tx => Profile(tx, c.Me()))));

        a.MapPost("/password", (PasswordRequest r, HttpContext c, Db db, Tokens t) =>
        {
            var me = c.Me();
            return Results.Ok(db.Run(me, c.Ip(), c.TraceIdentifier, tx =>
            {
                var u = tx.One("SELECT password_hash FROM auth.users WHERE id = $1 FOR UPDATE", me.Id)!;
                if (!Passwords.Verify(u["password_hash"], r.CurrentPassword ?? "")) throw new OpsException("PASSWORD_WRONG");
                Passwords.Check(r.NewPassword, me.Username);
                if (r.NewPassword == r.CurrentPassword) throw new OpsException("PASSWORD_WEAK");
                var stamp = Guid.NewGuid();
                tx.Exec("UPDATE auth.users SET password_hash = $2, security_stamp = $3, must_change_password = false, updated_at = now() WHERE id = $1", me.Id, Passwords.Hash(r.NewPassword!), stamp);
                tx.Exec("UPDATE auth.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", me.Id);
                tx.Exec("SELECT audit.write('password', 'users', $1, $2)", me.Id, me.Username);
                return Open(c, tx, t, me.Id, stamp, Guid.NewGuid());
            }));
        });

        api.MapPost("/users", (UserCreate r, HttpContext c) => c.Command("user.manage", "create", tx =>
        {
            var name = (r.Username ?? "").Trim().ToLowerInvariant();
            Passwords.Check(r.Password, name);
            var id = Create(tx, name, Check.Text(r.DisplayName, "displayName", 120), r.Password!, true);
            SetRoles(tx, id, r.Roles);
            if (r.EmployeeId is { } e && tx.Exec("UPDATE ops.employees SET user_id = $1 WHERE id = $2 AND user_id IS NULL", id, e) == 0) throw new OpsException("INVALID_REFERENCE");
            tx.Exec("SELECT audit.write('create', 'users', $1, $2)", id, name);
            return tx.Doc("users", id);
        }));
        api.MapPut("/users/{id:guid}", (Guid id, UserUpdate r, HttpContext c) => c.Command("user.manage", "update", tx =>
        {
            var u = tx.One("SELECT * FROM auth.users WHERE id = $1 FOR UPDATE", id) ?? throw new OpsException("NOT_FOUND");
            if (id == tx.Me.Id && (r.IsActive == false || r.Roles is not null)) throw new OpsException("SELF_LOCKOUT");
            // A new stamp ends the current sessions of a person whose access changes.
            tx.Exec("UPDATE auth.users SET display_name = $2, is_active = $3, security_stamp = gen_random_uuid(), failed_logins = 0, locked_until = NULL, updated_at = now() WHERE id = $1", id, r.DisplayName is null ? u["display_name"] : Check.Text(r.DisplayName, "displayName", 120), r.IsActive ?? u.Bool("is_active"));
            if (r.Roles is not null) SetRoles(tx, id, r.Roles);
            if (r.IsActive == false) tx.Exec("UPDATE auth.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", id);
            tx.Exec("SELECT audit.write($1, 'users', $2, $3, jsonb_build_object('roles', $4::text[]))", r.IsActive == false ? "deactivate" : "update", id, u["username"], r.Roles ?? []);
            return tx.Doc("users", id);
        }));
        api.MapPost("/users/{id:guid}/reset-password", (Guid id, ResetRequest r, HttpContext c) => c.Command("user.manage", "password", tx =>
        {
            var u = tx.One("SELECT username FROM auth.users WHERE id = $1 FOR UPDATE", id) ?? throw new OpsException("NOT_FOUND");
            Passwords.Check(r.Password, u.Str("username"));
            tx.Exec("UPDATE auth.users SET password_hash = $2, must_change_password = true, security_stamp = gen_random_uuid(), failed_logins = 0, locked_until = NULL, updated_at = now() WHERE id = $1", id, Passwords.Hash(r.Password!));
            tx.Exec("UPDATE auth.refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", id);
            tx.Exec("SELECT audit.write('password', 'users', $1, $2)", id, u["username"]);
            return tx.Doc("users", id);
        }));
        api.MapPut("/roles/{code}/permissions", (string code, PermissionsUpdate r, HttpContext c) => c.Command("user.manage", "update", tx =>
        {
            if (code == "SYSTEM_ADMIN") throw new OpsException("SELF_LOCKOUT");
            if (!tx.Is("SELECT EXISTS (SELECT 1 FROM auth.roles WHERE code = $1)", code)) throw new OpsException("NOT_FOUND");
            tx.Exec("DELETE FROM auth.role_permissions WHERE role_code = $1", code);
            tx.Exec("INSERT INTO auth.role_permissions SELECT $1, unnest($2::text[])", code, (r.Permissions ?? []).Distinct());
            tx.Exec("SELECT audit.write('update', 'roles', $1, $1, jsonb_build_object('permissions', $2::text[]))", code, r.Permissions ?? []);
            return tx.Doc("roles", code);
        }));
    }

    public static Guid Create(Tx tx, string username, string display, string password, bool mustChange) =>
        Guid.Parse(tx.Scalar("INSERT INTO auth.users (username, display_name, password_hash, must_change_password) VALUES ($1, $2, $3, $4) RETURNING id", username, display, Passwords.Hash(password), mustChange)!);
    public static void SetRoles(Tx tx, Guid id, string[]? roles)
    {
        if (roles is not { Length: > 0 }) throw new OpsException("REQUIRED", ("field", "roles"));
        tx.Exec("DELETE FROM auth.user_roles WHERE user_id = $1", id);
        tx.Exec("INSERT INTO auth.user_roles SELECT $1, unnest($2::text[])", id, roles.Distinct());
    }
    private static object Open(HttpContext c, Tx tx, Tokens t, Guid user, Guid stamp, Guid family)
    {
        var (token, hash) = Tokens.NewRefresh();
        tx.Exec("DELETE FROM auth.refresh_tokens WHERE user_id = $1 AND expires_at < now()", user);
        tx.Exec("INSERT INTO auth.refresh_tokens (user_id, family_id, token_sha256, expires_at, user_agent, ip) VALUES ($1, $2, $3::bytea, $4, $5, $6::inet)", user, family, hash, DateTimeOffset.UtcNow.Add(Tokens.RefreshLife), c.Request.Headers.UserAgent.ToString() is { Length: > 200 } ua ? ua[..200] : c.Request.Headers.UserAgent.ToString(), c.Ip());
        c.Response.Cookies.Append(Cookie, token, Options(Tokens.RefreshLife));
        return new { accessToken = t.Issue(user, stamp), expiresIn = (int)Tokens.AccessLife.TotalSeconds, user = Profile(tx, BearerHandler.Load(tx, user, null)!) };
    }
    private static object Profile(Tx tx, Caller m) => new { id = m.Id, username = m.Username, displayName = tx.Scalar("SELECT display_name FROM auth.users WHERE id = $1", m.Id), roles = m.Roles, permissions = m.Permissions, employeeId = m.EmployeeId, mustChangePassword = m.MustChangePassword };
    private static CookieOptions Options(TimeSpan life) => new() { HttpOnly = true, Secure = true, SameSite = SameSiteMode.Strict, Path = "/api/v1/auth", MaxAge = life };
    private static void Forget(HttpContext c) => c.Response.Cookies.Append(Cookie, "", Options(TimeSpan.Zero));
}
