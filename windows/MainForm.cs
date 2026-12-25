using System.Diagnostics;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Microsoft.Win32;

namespace PSCorpDesktop;

public class MainForm : Form
{
    private readonly WebView2 web = new() { Dock = DockStyle.Fill };
    private readonly NotifyIcon tray = new();
    private readonly System.Windows.Forms.Timer pollTimer = new();
    private readonly HttpClient http = new() { Timeout = TimeSpan.FromMinutes(3) };
    private readonly string dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "PSCorpKeuangan");
    private readonly string deviceId;
    private readonly bool startHidden;
    private long since, lastV;
    private bool exiting, polling, initialized, pageReady;
    private string lastLink = "notif";
    private string uiFolder;
    private bool uiPending;
    private int otaTicks;
    private EventWaitHandle showSignal;

    public MainForm(bool startHidden)
    {
        this.startHidden = startHidden;
        Directory.CreateDirectory(dataDir);
        deviceId = LoadOrCreate("device.txt", () => "windows-" + Guid.NewGuid().ToString("N"));
        long.TryParse(ReadFile("since.txt"), out since);
        Text = AppConfig.AppName;
        Width = 1360; Height = 860; MinimumSize = new Size(420, 600);
        StartPosition = FormStartPosition.CenterScreen;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { Icon = SystemIcons.Application; }
        // Splash native: putih + logo di tengah, sampai halaman web tergambar → bumper web melanjutkan (tanpa kedip putih)
        BackColor = Color.White;
        web.DefaultBackgroundColor = Color.White;
        Controls.Add(web);
        AddSplash();
        BuildTray();
        pollTimer.Interval = 60_000;
        pollTimer.Tick += async (_, _) => { if (++otaTicks >= 30) { otaTicks = 0; _ = CheckUiAsync(); } await PollAsync(); };
        showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, NativeSignal.Name);
        new Thread(() => { while (true) { showSignal.WaitOne(); try { BeginInvoke(new Action(ShowWindow)); } catch { } } }) { IsBackground = true }.Start();
        Load += async (_, _) => await InitAsync();
        FormClosing += OnClosing;
    }

    protected override void SetVisibleCore(bool value)
    {
        if (startHidden && !IsHandleCreated) { CreateHandle(); value = false; OnLoad(EventArgs.Empty); }
        base.SetVisibleCore(value);
    }

    private async Task InitAsync()
    {
        if (initialized) return;
        initialized = true;
        pollTimer.Start();
        _ = PollAsync();
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PSCorpKeuangan", "WebView2"));
            await web.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex)
        {
            if (MessageBox.Show("WebView2 Runtime tidak ditemukan.\n\n" + ex.Message + "\n\nUnduh WebView2 Runtime (gratis) sekarang?", AppConfig.AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Error) == DialogResult.Yes)
                OpenExternal("https://developer.microsoft.com/microsoft-edge/webview2/");
            return;
        }
        var core = web.CoreWebView2;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;   // kunci zoom Ctrl+roda / Ctrl +/-
        core.Settings.IsPinchZoomEnabled = false;     // kunci zoom cubit (touchpad/layar sentuh)
        core.Settings.AreBrowserAcceleratorKeysEnabled = false; // F5/Ctrl+R ditangani aplikasi (segarkan data), bukan reload browser
        core.Settings.UserAgent += " KeuanganPSCorpWindows/" + Application.ProductVersion;
        uiFolder = Ui.Folder();
        core.SetVirtualHostNameToFolderMapping(AppConfig.Host, uiFolder, CoreWebView2HostResourceAccessKind.Allow);
        core.NewWindowRequested += (_, e) => { e.Handled = true; OpenExternal(e.Uri); };
        core.NavigationStarting += (_, e) => { if (!e.Uri.StartsWith("https://" + AppConfig.Host + "/")) { e.Cancel = true; OpenExternal(e.Uri); } };
        core.NavigationCompleted += (_, _) => { pageReady = true; RemoveSplash(); };
        core.WebMessageReceived += OnWebMessage;
        core.Navigate("https://" + AppConfig.Host + "/index.html");
        _ = CheckUiAsync();
    }

    /* ---------------- pembaruan tampilan tanpa keluar aplikasi ---------------- */
    /// <summary>Cek tampilan baru (saat dibuka lalu tiap 30 menit). Tersembunyi di tray → langsung dimuat ulang;
    /// sedang dipakai → web menawarkan "Muat ulang" agar isian tidak hilang.</summary>
    private async Task CheckUiAsync()
    {
        if (!await Ui.CheckOtaAsync(http)) return;
        if (!Visible || WindowState == FormWindowState.Minimized) await ApplyUiAsync();
        else { uiPending = true; Emit("uiUpdate"); }
    }

    private async Task ApplyUiAsync()
    {
        var core = web.CoreWebView2;
        if (core == null) return;
        uiPending = false;
        var f = Ui.Folder();
        if (f != uiFolder)
        {
            core.ClearVirtualHostNameToFolderMapping(AppConfig.Host);
            core.SetVirtualHostNameToFolderMapping(AppConfig.Host, f, CoreWebView2HostResourceAccessKind.Allow);
            uiFolder = f;
        }
        try { await core.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache); } catch { }
        var src = core.Source ?? "";
        var i = src.IndexOf('#');
        core.Navigate("https://" + AppConfig.Host + "/index.html" + (i >= 0 ? src.Substring(i) : ""));
    }

    /* ---------------- splash ---------------- */
    private PictureBox splash;
    private void AddSplash()
    {
        try
        {
            var asm = typeof(MainForm).Assembly;
            var res = asm.GetManifestResourceNames().FirstOrDefault(n => n.Replace('\\', '/') == "www/img/logo.png");
            if (res == null) return;
            using var st = asm.GetManifestResourceStream(res);
            if (st == null) return;
            var img = new Bitmap(Image.FromStream(st));
            splash = new PictureBox { Image = img, SizeMode = PictureBoxSizeMode.Zoom, BackColor = Color.White };
            var host = new Panel { Dock = DockStyle.Fill, BackColor = Color.White };
            host.Controls.Add(splash);
            void place()
            {
                var k = host.DeviceDpi / 96f;
                int w = (int)(118 * k), h = (int)(118 * k * img.Height / img.Width);
                splash.SetBounds((host.ClientSize.Width - w) / 2, (host.ClientSize.Height - h) / 2, w, h);
            }
            host.Resize += (_, _) => place();
            Controls.Add(host);
            host.BringToFront();
            place();
            splash.Tag = host;
            // cadangan: jangan menutupi aplikasi lebih dari 6 detik
            var t = new System.Windows.Forms.Timer { Interval = 6000 };
            t.Tick += (_, _) => { t.Stop(); t.Dispose(); RemoveSplash(); };
            t.Start();
        }
        catch { }
    }
    private void RemoveSplash()
    {
        void rm()
        {
            if (splash?.Tag is not Panel host) return;
            splash = null;
            Controls.Remove(host);
            host.Dispose();
        }
        if (InvokeRequired) BeginInvoke(new Action(rm)); else rm();
    }

    /* ---------------- jembatan JS ↔ native ---------------- */
    private void Reply(int id, JsonNode result) => Post(new JsonObject { ["id"] = id, ["ok"] = true, ["result"] = result });
    private void Fail(int id, string msg) => Post(new JsonObject { ["id"] = id, ["ok"] = false, ["error"] = msg });
    private void Progress(int id, double p) => Post(new JsonObject { ["id"] = id, ["progress"] = p });
    private void Emit(string ev, JsonObject extra = null)
    {
        var o = extra ?? new JsonObject(); o["event"] = ev; Post(o);
    }
    private void Post(JsonObject o)
    {
        var s = o.ToJsonString();
        void send() { try { web.CoreWebView2?.PostWebMessageAsString(s); } catch { } }
        if (InvokeRequired) BeginInvoke(new Action(send)); else send();
    }

    private async void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonNode m;
        try { m = JsonNode.Parse(e.TryGetWebMessageAsString()); } catch { return; }
        int id = m["id"]?.GetValue<int>() ?? 0;
        var a = m["args"] as JsonObject ?? new JsonObject();
        try
        {
            switch (m["cmd"]?.GetValue<string>())
            {
                case "info":
                    Reply(id, new JsonObject { ["platform"] = "windows", ["version"] = Application.ProductVersion, ["deviceId"] = deviceId, ["fcm"] = "", ["ui"] = Ui.CurrentVersion() });
                    break;
                case "token.get": Reply(id, new JsonObject { ["token"] = LoadToken() }); break;
                case "token.set": SaveToken(a["token"]?.GetValue<string>()); Reply(id, true); break;
                case "token.clear": SaveToken(null); Reply(id, true); break;
                case "pickFiles":
                {
                    using var dlg = new OpenFileDialog { Multiselect = a["multiple"]?.GetValue<bool>() ?? false, Title = "Pilih dokumen" };
                    var arr = new JsonArray();
                    if (dlg.ShowDialog(this) == DialogResult.OK)
                        foreach (var f in dlg.FileNames) arr.Add(new JsonObject { ["ref"] = f, ["name"] = Path.GetFileName(f), ["size"] = new FileInfo(f).Length, ["mime"] = Mime(f) });
                    Reply(id, arr);
                    break;
                }
                case "upload": Reply(id, new JsonObject { ["fileId"] = await UploadAsync(id, a) }); break;
                case "stage":
                {
                    // salinan file unggahan di folder aplikasi, agar tetap bisa diunggah walau file asli dipindah
                    var safe = new string((a["id"]!.GetValue<string>()).Where(char.IsLetterOrDigit).ToArray());
                    var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PSCorpKeuangan", "outbox");
                    Directory.CreateDirectory(dir);
                    var dst = Path.Combine(dir, safe);
                    await Task.Run(() => File.Copy(a["ref"]!.GetValue<string>(), dst, true));
                    Reply(id, new JsonObject { ["ref"] = dst });
                    break;
                }
                case "unstage":
                {
                    var safe = new string((a["id"]?.GetValue<string>() ?? "").Where(char.IsLetterOrDigit).ToArray());
                    if (safe.Length > 0) try { File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PSCorpKeuangan", "outbox", safe)); } catch { }
                    Reply(id, true);
                    break;
                }
                case "saveFile": Reply(id, SaveFile(a)); break;
                case "openExternal": OpenExternal(a["url"]?.GetValue<string>()); Reply(id, true); break;
                case "reloadUi": Reply(id, true); _ = ApplyUiAsync(); break;
                default: Fail(id, "Perintah tidak dikenal"); break;
            }
        }
        catch (Exception ex) { Fail(id, ex.Message); }
    }

    /// <summary>Unggah langsung ke sesi resumable Google Drive (file tidak melewati GAS).</summary>
    private async Task<string> UploadAsync(int id, JsonObject a)
    {
        var path = a["ref"]!.GetValue<string>();
        var session = a["session"]!.GetValue<string>();
        long total = a["size"]!.GetValue<long>();
        int chunk = a["chunk"]?.GetValue<int>() ?? 4 * 1024 * 1024;
        var mime = a["mime"]?.GetValue<string>() ?? "application/octet-stream";
        long offset = 0;
        if (a["resume"]?.GetValue<bool>() == true)
        {
            // lanjutkan dari byte terakhir yang diterima Drive (sinyal sempat putus)
            using var probe = new ByteArrayContent(Array.Empty<byte>());
            probe.Headers.ContentRange = new ContentRangeHeaderValue(total);
            using var st = await http.PutAsync(session, probe);
            var sc = (int)st.StatusCode;
            if (sc == 200 || sc == 201)
            {
                Progress(id, 1);
                using var d0 = JsonDocument.Parse(await st.Content.ReadAsStringAsync());
                return d0.RootElement.GetProperty("id").GetString();
            }
            if (sc == 308)
            {
                if (st.Headers.TryGetValues("Range", out var rv))
                {
                    var r0 = rv.FirstOrDefault() ?? "";
                    if (long.TryParse(r0.Substring(r0.LastIndexOf('-') + 1), out var last)) offset = last + 1;
                }
            }
            else throw new Exception("HTTP " + sc);
        }
        using var fs = File.OpenRead(path);
        fs.Seek(offset, SeekOrigin.Begin);
        var buf = new byte[chunk];
        while (offset < total)
        {
            int n = 0, r;
            while (n < chunk && (r = await fs.ReadAsync(buf.AsMemory(n, chunk - n))) > 0) n += r;
            if (n == 0) break;
            long end = offset + n - 1;
            for (int attempt = 1; ; attempt++)
            {
                try
                {
                    using var content = new ByteArrayContent(buf, 0, n);
                    content.Headers.ContentType = new MediaTypeHeaderValue(mime);
                    content.Headers.ContentRange = new ContentRangeHeaderValue(offset, end, total);
                    using var res = await http.PutAsync(session, content);
                    var code = (int)res.StatusCode;
                    if (code == 200 || code == 201)
                    {
                        Progress(id, 1);
                        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
                        return doc.RootElement.GetProperty("id").GetString();
                    }
                    if (code == 308) break;
                    throw new Exception("HTTP " + code);
                }
                catch when (attempt < 4) { await Task.Delay(1500 * attempt); }
            }
            offset = end + 1;
            Progress(id, (double)offset / total);
        }
        throw new Exception("Unggah tidak selesai");
    }

    private JsonNode SaveFile(JsonObject a)
    {
        var name = string.Join("_", (a["name"]?.GetValue<string>() ?? "dokumen").Split(Path.GetInvalidFileNameChars()));
        using var dlg = new SaveFileDialog { FileName = name, InitialDirectory = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads") };
        if (dlg.ShowDialog(this) != DialogResult.OK) throw new Exception("Dibatalkan");
        using (var fs = File.Create(dlg.FileName))
            foreach (var p in a["parts"]!.AsArray()) { var b = Convert.FromBase64String(p!.GetValue<string>()); fs.Write(b, 0, b.Length); }
        OpenExternal(dlg.FileName);
        return dlg.FileName;
    }

    private static string Mime(string f) => Path.GetExtension(f).ToLowerInvariant() switch
    {
        ".pdf" => "application/pdf", ".jpg" or ".jpeg" => "image/jpeg", ".png" => "image/png", ".doc" => "application/msword",
        ".docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".xls" => "application/vnd.ms-excel",
        ".xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".zip" => "application/zip", _ => "application/octet-stream"
    };

    /* ---------------- login permanen (DPAPI) ---------------- */
    private string TokenPath => Path.Combine(dataDir, "token.bin");
    private string LoadToken()
    {
        try { return File.Exists(TokenPath) ? Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(TokenPath), null, DataProtectionScope.CurrentUser)) : null; }
        catch { return null; }
    }
    private void SaveToken(string t)
    {
        if (string.IsNullOrEmpty(t)) { try { File.Delete(TokenPath); } catch { } return; }
        File.WriteAllBytes(TokenPath, ProtectedData.Protect(Encoding.UTF8.GetBytes(t), null, DataProtectionScope.CurrentUser));
    }

    /* ---------------- tray & notifikasi ---------------- */
    private void BuildTray()
    {
        var menu = new ContextMenuStrip();
        menu.Items.Add("Buka " + AppConfig.AppName, null, (_, _) => ShowWindow());
        menu.Items.Add("Notifikasi", null, (_, _) => { ShowWindow(); Emit("go", new JsonObject { ["link"] = "notif" }); });
        menu.Items.Add("Muat ulang", null, (_, _) => web.CoreWebView2?.Reload());
        var auto = new ToolStripMenuItem("Jalankan saat Windows mulai") { Checked = IsAutoStart(), CheckOnClick = true };
        auto.CheckedChanged += (_, _) => SetAutoStart(auto.Checked);
        menu.Items.Add(auto);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Keluar", null, (_, _) => { exiting = true; Close(); });
        tray.Icon = Icon ?? SystemIcons.Application;
        tray.Text = AppConfig.AppName;
        tray.ContextMenuStrip = menu;
        tray.Visible = true;
        tray.DoubleClick += (_, _) => ShowWindow();
        tray.BalloonTipClicked += (_, _) => { ShowWindow(); Emit("go", new JsonObject { ["link"] = lastLink }); };
    }

    private void ShowWindow()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate(); BringToFront();
        Emit("resume");
        if (uiPending) Emit("uiUpdate");
    }

    private void OnClosing(object sender, FormClosingEventArgs e)
    {
        if (!exiting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true; Hide();
            if (uiPending) _ = ApplyUiAsync();   // pembaruan yang ditunda ("Nanti") dipasang saat jendela disembunyikan
            if (ReadFile("tray_hint.txt") == null)
            {
                tray.ShowBalloonTip(4000, AppConfig.AppName, "Keuangan PSCorp tetap berjalan di tray dan memberi tahu tagihan/invoice baru.", ToolTipIcon.Info);
                WriteFile("tray_hint.txt", "1");
            }
            return;
        }
        pollTimer.Stop(); tray.Visible = false; tray.Dispose();
    }

    /// <summary>Cek notifikasi baru & versi data (ringan, dari cache GAS) setiap 60 detik.</summary>
    private async Task PollAsync()
    {
        if (polling || AppConfig.GasUrl.StartsWith("__")) return;
        polling = true;
        try
        {
            var json = await http.GetStringAsync($"{AppConfig.GasUrl}?api=poll&device={Uri.EscapeDataString(deviceId)}&since={since}");
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (!root.TryGetProperty("ok", out var ok) || !ok.GetBoolean()) return;
            long now = root.GetProperty("now").GetInt64();
            if (root.TryGetProperty("v", out var v) && v.GetInt64() > lastV) { if (lastV > 0 && pageReady) Emit("push"); lastV = v.GetInt64(); }
            if (since > 0 && root.TryGetProperty("items", out var items) && items.GetArrayLength() > 0)
            {
                var list = items.EnumerateArray().ToList();
                var last = list[^1];
                lastLink = list.Count == 1 && last.TryGetProperty("link", out var l) ? (l.GetString() ?? "notif") : "notif";
                if (list.Count == 1) tray.ShowBalloonTip(6000, last.GetProperty("title").GetString(), last.GetProperty("body").GetString() ?? "", ToolTipIcon.Info);
                else tray.ShowBalloonTip(6000, $"{list.Count} notifikasi baru", last.GetProperty("title").GetString(), ToolTipIcon.Info);
                System.Media.SystemSounds.Asterisk.Play();
            }
            since = now; WriteFile("since.txt", since.ToString());
        }
        catch { }
        finally { polling = false; }
    }

    /* ---------------- utilitas ---------------- */
    private string LoadOrCreate(string file, Func<string> make) { var v = ReadFile(file)?.Trim(); if (string.IsNullOrEmpty(v)) { v = make(); WriteFile(file, v); } return v; }
    private string ReadFile(string n) { var p = Path.Combine(dataDir, n); return File.Exists(p) ? File.ReadAllText(p) : null; }
    private void WriteFile(string n, string c) { try { File.WriteAllText(Path.Combine(dataDir, n), c); } catch { } }
    private static void OpenExternal(string url) { if (string.IsNullOrEmpty(url)) return; try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { } }
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private static bool IsAutoStart() { using var k = Registry.CurrentUser.OpenSubKey(RunKey); return k?.GetValue("PSCorpKeuangan") != null; }
    private static void SetAutoStart(bool on)
    {
        using var k = Registry.CurrentUser.OpenSubKey(RunKey, true) ?? Registry.CurrentUser.CreateSubKey(RunKey);
        if (on) k.SetValue("PSCorpKeuangan", $"\"{Environment.ProcessPath}\" --tray"); else k.DeleteValue("PSCorpKeuangan", false);
    }
}
