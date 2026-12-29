using System.Security.Cryptography;

namespace Oures.Api.Infrastructure;

/// <summary>Photographs and documents on disk under random names. The type is decided from the content, never from the name or header.</summary>
public sealed class FileStore
{
    public const int MaxBytes = 20 * 1024 * 1024;
    private readonly string _root;
    public FileStore(string root) { _root = Path.GetFullPath(root); Directory.CreateDirectory(_root); }

    private static (string Media, string Ext)? Sniff(ReadOnlySpan<byte> b) =>
        b.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF]) ? ("image/jpeg", "jpg")
        : b.StartsWith((ReadOnlySpan<byte>)[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) ? ("image/png", "png")
        : b.Length > 12 && b[..4].SequenceEqual("RIFF"u8) && b[8..12].SequenceEqual("WEBP"u8) ? ("image/webp", "webp")
        : b.StartsWith("%PDF-"u8) ? ("application/pdf", "pdf") : null;

    public async Task<(string Key, string Media, int Bytes, byte[] Sha)> Save(Stream body, bool allowPdf, CancellationToken ct)
    {
        using var ms = new MemoryStream();
        var buffer = new byte[81920]; int n;
        while ((n = await body.ReadAsync(buffer, ct)) > 0) { ms.Write(buffer, 0, n); if (ms.Length > MaxBytes) throw new OpsException("PHOTO_INVALID"); }
        var data = ms.ToArray();
        if (Sniff(data) is not { } kind || (kind.Ext == "pdf" && !allowPdf)) throw new OpsException("PHOTO_INVALID");
        var name = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        var key = $"{name[..2]}/{name}.{kind.Ext}";
        var path = Path.Combine(_root, key);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        await using (var f = new FileStream(path + ".tmp", FileMode.CreateNew)) { await f.WriteAsync(data, ct); f.Flush(true); }
        File.Move(path + ".tmp", path);
        return (key, kind.Media, data.Length, SHA256.HashData(data));
    }
    public string? Find(string key) { var p = Path.GetFullPath(Path.Combine(_root, key)); return p.StartsWith(_root + Path.DirectorySeparatorChar, StringComparison.Ordinal) && File.Exists(p) ? p : null; }
    public void Discard(string key) { if (Find(key) is { } p) File.Delete(p); }
    public bool Writable() { try { var p = Path.Combine(_root, ".health"); File.WriteAllText(p, ""); return true; } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { return false; } }
}
