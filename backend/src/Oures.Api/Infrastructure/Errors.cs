using System.Text.RegularExpressions;
using Oures.Api.Data;

namespace Oures.Api.Infrastructure;

/// <summary>A refusal with a stable code that the interface translates.</summary>
public sealed class OpsException(string code, params (string Key, object? Value)[] p) : Exception(code)
{
    public string Code { get; } = code;
    public Dictionary<string, object?> Params { get; } = p.ToDictionary(x => x.Key, x => x.Value);
}

public static partial class Errors
{
    private static readonly Dictionary<string, string> Constraints = new()
    {
        ["assignment_conflict"] = "ASSIGNMENT_CONFLICT", ["teams_leader_is_member"] = "LEADER_NOT_MEMBER", ["tracking_employee_active"] = "TRACK_ALREADY_ACTIVE", ["tracking_vehicle_active"] = "TRACK_ALREADY_ACTIVE", ["tour_vehicle_busy"] = "VEHICLE_BUSY", ["tour_driver_busy"] = "DRIVER_BUSY",
        ["tour_crew_complete"] = "TOUR_NOT_READY", ["tour_no_self_approval"] = "SELF_APPROVAL", ["intervention_no_self_approval"] = "SELF_APPROVAL", ["order_no_self_approval"] = "SELF_APPROVAL",
        ["tour_target_once"] = "POINT_ALREADY_RECORDED", ["interventions_client_key_key"] = "DUPLICATE_SUBMISSION", ["waste_no_self_approval"] = "SELF_APPROVAL", ["correction_no_self_approval"] = "SELF_APPROVAL", ["correction_one_pending"] = "CORRECTION_PENDING", ["evidence_same_image"] = "PHOTO_SAME",
        ["intervention_evidence_file_id_key"] = "PHOTO_SAME", ["order_duplicate_open"] = "DUPLICATE_OPEN_ORDER", ["container_in_service_is_proven"] = "LOCATION_REQUIRED", ["qr_codes_pkey"] = "QR_EXISTS",
        ["qr_codes_container_id_key"] = "QR_EXISTS", ["qr_codes_lighting_id_key"] = "QR_EXISTS", ["qr_codes_green_id_key"] = "QR_EXISTS",
    };
    [GeneratedRegex("^([A-Z_]{4,})(?:: (.*))?$")] private static partial Regex Raised();

    public static OpsException? From(PgException e)
    {
        if (Constraints.TryGetValue(e.Constraint, out var known)) return new OpsException(known);
        if (e.SqlState == "P0001" && Raised().Match(e.Message) is { Success: true } m)
            return new OpsException(m.Groups[1].Value, ("ref", m.Groups[2].Value), ("sectors", m.Groups[2].Value));
        return e.SqlState switch
        {
            "23505" => new OpsException("DUPLICATE_CODE", ("code", "")),
            "23503" => new OpsException("INVALID_REFERENCE"),
            "23502" => new OpsException("REQUIRED", ("field", "")),
            "40001" or "40P01" or "55P03" => new OpsException("STORAGE_CONFLICT"),
            "42501" => new OpsException("FORBIDDEN"),
            "XX000" => new OpsException("GEOM_INVALID"),
            ['2', '2', ..] or "23514" => new OpsException("INVALID_VALUE", ("field", "")),
            _ => null, // unknown failures are logged in full and reported without detail
        };
    }

    public static int Status(string code) => code switch
    {
        "UNAUTHENTICATED" or "INVALID_CREDENTIALS" => 401,
        "FORBIDDEN" or "SELF_APPROVAL" or "NOT_ASSIGNED_TEAM" or "TRACK_NOT_IN_TOUR" or "PASSWORD_CHANGE_REQUIRED" => 403,
        "NOT_FOUND" => 404,
        "ACCOUNT_LOCKED" => 423,
        "TOO_MANY_REQUESTS" => 429,
        "SERVER_BUSY" or "DATABASE_UNAVAILABLE" => 503,
        "UNEXPECTED" => 500,
        "STORAGE_CONFLICT" or "STALE_RECORD" or "STALE_GEOMETRY" or "INVALID_TRANSITION" or "ALREADY_CLOSED" or "DUPLICATE_CODE" or "DUPLICATE_SUBMISSION" or "DUPLICATE_OPEN_ORDER" or "POINT_ALREADY_RECORDED"
            or "WASTE_DUPLICATE" or "CORRECTION_PENDING" or "CORRECTION_DECIDED" or "CORRECTION_REQUIRED" or "WASTE_LOCKED" or "TRACK_ALREADY_ACTIVE" or "ASSET_IN_USE" or "RECORD_ARCHIVED" or "QR_EXISTS" or "VEHICLE_BUSY" or "DRIVER_BUSY" or "ASSIGNMENT_CONFLICT" or "VEHICLE_CONFLICT" or "EMPLOYEE_CONFLICT" or "GEOM_OVERLAP" => 409,
        _ => 422,
    };

    /// <summary>Turns every failure into the same JSON shape, and keeps internal details in the server log only.</summary>
    public static async Task Handle(HttpContext ctx, RequestDelegate next)
    {
        try { await next(ctx); }
        catch (Exception raw) when (!ctx.Response.HasStarted)
        {
            OpsException? e = raw switch
            {
                OpsException o => o,
                PgException p => From(p),
                BadHttpRequestException { StatusCode: 413 } => new OpsException("PHOTO_INVALID"),
                BadHttpRequestException => new OpsException("INVALID_VALUE", ("field", "body")),
                _ => null,
            };
            if (e is null)
            {
                ctx.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger("Oures.Api").LogError(raw, "Unhandled error {Trace}", ctx.TraceIdentifier);
                e = new OpsException("UNEXPECTED");
            }
            ctx.Response.StatusCode = Status(e.Code);
            await ctx.Response.WriteAsJsonAsync(new { code = e.Code, @params = e.Params, traceId = ctx.TraceIdentifier });
        }
    }
}
