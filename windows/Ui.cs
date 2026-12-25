using System.Net.Http;
using System.Reflection;
using System.Text.Json;

namespace PSCorpDesktop;

/// <summary>UI lokal: diekstrak dari EXE, atau versi OTA terbaru dari GitHub Pages.</summary>
internal static class Ui
{
    static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PSCorpKeuangan", "ui");
    static string OtaDir => Path.Combine(Root, "ota");

    static long VersionOf(string dir)
    {
        try { return JsonDocument.Parse(File.ReadAllText(Path.Combine(dir, "version.json"))).RootElement.GetProperty("version").GetInt64(); }
        catch { return 0; }
    }

    static long EmbeddedVersion()
    {
        using var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("www/version.json");
        if (s == null) return 0;
        try { return JsonDocument.Parse(s).RootElement.GetProperty("version").GetInt64(); } catch { return 0; }
    }

    /// <summary>Folder UI yang dipakai sekarang.</summary>
    public static string Folder()
    {
        long bundled = EmbeddedVersion();
        if (VersionOf(OtaDir) > bundled && File.Exists(Path.Combine(OtaDir, "index.html"))) return OtaDir;
        var dir = Path.Combine(Root, "bundled-" + bundled);
        if (!File.Exists(Path.Combine(dir, "index.html")))
        {
            var asm = Assembly.GetExecutingAssembly();
            foreach (var name in asm.GetManifestResourceNames().Where(n => n.StartsWith("www/")))
            {
                var rel = name.Substring(4).Replace('\\', '/');
                var target = Path.Combine(dir, rel.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                using var src = asm.GetManifestResourceStream(name)!;
                using var dst = File.Create(target);
                src.CopyTo(dst);
            }
        }
        return dir;
    }

    public static long CurrentVersion() => Math.Max(EmbeddedVersion(), VersionOf(OtaDir));

    static bool busy;

    /// <summary>Unduh UI baru di belakang layar. true = UI baru sudah terpasang dan siap dimuat ulang.</summary>
    public static async Task<bool> CheckOtaAsync(HttpClient http)
    {
        var bas = AppConfig.PagesUrl.TrimEnd('/');
        if (string.IsNullOrEmpty(bas) || bas.StartsWith("__") || busy) return false;
        busy = true;
        try
        {
            var json = await http.GetStringAsync(bas + "/version.json?t=" + DateTimeOffset.UtcNow.ToUnixTimeSeconds());
            using var doc = JsonDocument.Parse(json);
            var ver = doc.RootElement.GetProperty("version").GetInt64();
            if (ver <= CurrentVersion()) return false;
            var tmp = Path.Combine(Root, "tmp");
            if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
            foreach (var f in doc.RootElement.GetProperty("files").EnumerateArray())
            {
                var rel = f.GetString()!;
                if (rel.Contains("..")) continue;
                var target = Path.Combine(tmp, rel.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(target)!);
                await File.WriteAllBytesAsync(target, await http.GetByteArrayAsync(bas + "/" + rel));
            }
            await File.WriteAllTextAsync(Path.Combine(tmp, "version.json"), json);
            var old = Path.Combine(Root, "old");
            if (Directory.Exists(old)) Directory.Delete(old, true);
            if (Directory.Exists(OtaDir)) Directory.Move(OtaDir, old);
            Directory.Move(tmp, OtaDir);
            try { Directory.Delete(old, true); } catch { }
            return true;
        }
        catch { return false; /* coba lagi lain kali */ }
        finally { busy = false; }
    }
}
