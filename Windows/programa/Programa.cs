// Luneta para Windows. Son dos ventanas que se mueven juntas: la de abajo tiene el marco y el video de VLC; la de encima, sin marco, las pantallas, que son una página transparente (carpeta app).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace Luneta {
static class Program {
    public static readonly string Home = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Luneta"), Here = AppDomain.CurrentDomain.BaseDirectory;
    public static readonly int Show = Win.RegisterWindowMessage("Luneta.Mostrar");

    [STAThread] static void Main() {
        using (new Mutex(true, "Local\\Luneta.UnaSola", out var first)) {
            if (!first) { Win.PostMessage(Win.Everyone, Show, IntPtr.Zero, IntPtr.Zero); return; } // ya está abierta: que se ponga enfrente
            Directory.CreateDirectory(Home); Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false);
            Application.ThreadException += (s, e) => Note(e.Exception); AppDomain.CurrentDomain.UnhandledException += (s, e) => Note(e.ExceptionObject as Exception);
            Application.Run(new Window());
        }
        Environment.Exit(0); // VLC puede dejar hilos bajando video
    }
    /// Deja escrito qué falló, sin direcciones: los links llevan el acceso de cada quien.
    public static void Note(object what) {
        try { var f = Path.Combine(Home, "registro.txt"); if (File.Exists(f) && new FileInfo(f).Length > 200000) File.Delete(f); File.AppendAllText(f, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + System.Text.RegularExpressions.Regex.Replace(what + "", @"\w+://\S+", "(link)") + "\r\n"); } catch { }
    }
}

/// Lo que se guarda en la computadora: la sesión y el link van cifrados con el usuario de Windows.
static class Vault {
    static readonly string File_ = Path.Combine(Program.Home, "llaves.bin"); static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 8 << 20 }; static Dictionary<string, object> kept;
    public static Dictionary<string, object> All { get { if (kept == null) try { kept = Json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(File_), null, DataProtectionScope.CurrentUser))); } catch { kept = new Dictionary<string, object>(); } return kept; } }
    public static Dictionary<string, object> Public => new Dictionary<string, object>(System.Linq.Enumerable.ToDictionary(
        System.Linq.Enumerable.Where(All, x => !x.Key.StartsWith("stremio:", StringComparison.Ordinal)), x => x.Key, x => x.Value));
    public static object ReadStremio(string profile) => All.TryGetValue("stremio:" + profile, out var v) ? v : null;
    public static void WriteStremio(string profile, string value) {
        var key = "stremio:" + profile; var had = All.TryGetValue(key, out var old);
        if (value == null) All.Remove(key); else All[key] = value;
        try {
            var t = File_ + ".nuevo";
            File.WriteAllBytes(t, ProtectedData.Protect(Encoding.UTF8.GetBytes(Json.Serialize(All)), null, DataProtectionScope.CurrentUser));
            if (File.Exists(File_)) File.Replace(t, File_, null); else File.Move(t, File_);
        } catch { if (had) All[key] = old; else All.Remove(key); throw; }
    }
    public static void Set(string k, string v) {
        if (v == null) All.Remove(k); else All[k] = v;
        try { var t = File_ + ".nuevo"; File.WriteAllBytes(t, ProtectedData.Protect(Encoding.UTF8.GetBytes(Json.Serialize(All)), null, DataProtectionScope.CurrentUser)); if (File.Exists(File_)) File.Replace(t, File_, null); else File.Move(t, File_); } catch (Exception e) { Program.Note(e); }
    }
}

/// La ventana de las pantallas. Va aparte porque una página transparente no deja ver lo que haya en su misma ventana, y sí lo que hay en la de atrás.
class Layer : Form {
    public Layer() { Text = "luNO-eta"; FormBorderStyle = FormBorderStyle.None; ShowInTaskbar = false; ControlBox = false; StartPosition = FormStartPosition.Manual; AutoScaleMode = AutoScaleMode.None; }
    protected override bool ShowWithoutActivation => true;
    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e); var none = Win.CreateRectRgn(0, 0, -1, -1); int edge = unchecked((int)0xFFFFFFFE);
        try { var b = new Win.Blur { flags = 3, on = true, region = none }; Win.DwmEnableBlurBehindWindow(Handle, ref b); Win.DwmSetWindowAttribute(Handle, 34, ref edge, 4); } catch (Exception x) { Program.Note(x); } finally { Win.DeleteObject(none); }
    }
    /// Lo negro de GDI, para Windows, es transparente en una ventana así.
    protected override void OnPaintBackground(PaintEventArgs e) { var h = e.Graphics.GetHdc(); var r = new Win.Rect { right = ClientSize.Width, bottom = ClientSize.Height }; Win.FillRect(h, ref r, Win.GetStockObject(4)); e.Graphics.ReleaseHdc(h); }
    public void Round(bool on) { int v = on ? 2 : 1; try { Win.DwmSetWindowAttribute(Handle, 33, ref v, 4); } catch { } }
}

class Window : Form {
    new const string Site = "https://luneta.example/";
    static readonly Color Ground = Color.FromArgb(11, 13, 20);
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 8 << 20 };
    readonly Panel screen = new Panel { BackColor = Color.Black, Visible = false, Dock = DockStyle.None };
    readonly string place = Path.Combine(Program.Home, "ventana.json"); readonly Video video; readonly Layer layer = new Layer();
    CoreWebView2Environment env; CoreWebView2Controller web; string script; bool full, wasMax, leaving, gone; Rectangle before; int crashes;

    public Window() {
        Text = "luNO-eta"; BackColor = Ground; MinimumSize = new Size(900, 580); StartPosition = FormStartPosition.Manual; Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); AutoScaleMode = AutoScaleMode.None; Controls.Add(screen); Restore();
        layer.Activated += (s, e) => Win.SendMessage(Handle, 0x86, new IntPtr(1), IntPtr.Zero); layer.Deactivate += (s, e) => { if (!IsDisposed) Win.SendMessage(Handle, 0x86, new IntPtr(ActiveForm == this ? 1 : 0), IntPtr.Zero); }; // el marco se ve activo aunque el teclado esté en la de encima
        layer.FormClosing += (s, e) => { if (e.CloseReason == CloseReason.UserClosing) { e.Cancel = true; BeginInvoke(new Action(Close)); } };
        video = new Video(screen, o => Tell(o)); var w = screen.Handle;
    }
    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e); int dark = 1, back = 0x140D0B, ink = 0xFFFFFF;
        try { Win.DwmSetWindowAttribute(Handle, 20, ref dark, 4); Win.DwmSetWindowAttribute(Handle, 35, ref back, 4); Win.DwmSetWindowAttribute(Handle, 36, ref ink, 4); } catch { }
    }
    protected override async void OnShown(EventArgs e) { base.OnShown(e); Fit(); layer.Show(this); video.Warm(); await Open(); }

    async Task Open() {
        try {
            // Los servidores de video y de subtítulos no dan permiso a páginas de otro sitio; esta página solo carga lo que viene en la carpeta app
            var o = new CoreWebView2EnvironmentOptions("--disable-web-security --allow-running-insecure-content --autoplay-policy=no-user-gesture-required --disable-features=msSmartScreenProtection,LocalNetworkAccessChecks,OverscrollHistoryNavigation " + Environment.GetEnvironmentVariable("LUNETA_PANTALLAS")) { Language = "es-MX" };
            env = env ?? await CoreWebView2Environment.CreateAsync(Environment.GetEnvironmentVariable("LUNETA_WEBVIEW"), Path.Combine(Program.Home, "pantallas"), o);
            var c = await env.CreateCoreWebView2ControllerAsync(layer.Handle); if (IsDisposed) { c.Close(); return; }
            web = c; c.DefaultBackgroundColor = Color.Transparent; c.AllowExternalDrop = false; Fit();
            var v = c.CoreWebView2; var s = v.Settings; s.AreDevToolsEnabled = false; s.IsStatusBarEnabled = false; s.AreBrowserAcceleratorKeysEnabled = false; s.IsZoomControlEnabled = false; s.IsPinchZoomEnabled = false; s.IsSwipeNavigationEnabled = false; s.IsPasswordAutosaveEnabled = false; s.IsGeneralAutofillEnabled = false; s.IsBuiltInErrorPageEnabled = false; s.AreHostObjectsAllowed = false;
            v.SetVirtualHostNameToFolderMapping("luneta.example", Path.Combine(Program.Here, "app"), CoreWebView2HostResourceAccessKind.DenyCors);
            v.NavigationStarting += (x, a) => { if (!a.Uri.StartsWith(Site)) a.Cancel = true; }; v.NewWindowRequested += (x, a) => a.Handled = true; v.DownloadStarting += (x, a) => a.Cancel = true; v.PermissionRequested += (x, a) => a.State = CoreWebView2PermissionState.Deny;
            v.WebMessageReceived += (x, a) => { if (!a.Source.StartsWith(Site)) return; try { Heard(json.Deserialize<Dictionary<string, object>>(a.WebMessageAsJson)); } catch (Exception e) { Program.Note(e); } };
            v.ProcessFailed += (x, a) => { Program.Note("Se cayó " + a.ProcessFailedKind); if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.BrowserProcessExited) { web = null; env = null; if (++crashes < 4) BeginInvoke(new Action(async () => await Open())); } else if (a.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited && ++crashes < 4) BeginInvoke(new Action(async () => await Go())); };
            c.AcceleratorKeyPressed += (x, a) => { if (a.KeyEventKind == CoreWebView2KeyEventKind.SystemKeyDown && a.VirtualKey == (uint)Keys.F4) { a.Handled = true; BeginInvoke(new Action(Close)); } };
            await Go(); if (ActiveForm != null) Keys_();
        } catch (WebView2RuntimeNotFoundException) { Missing(); } catch (Exception e) { Program.Note(e); MessageBox.Show(this, "luNO-eta no pudo abrir sus pantallas. Reinicia la computadora e intenta de nuevo.\n\n" + e.Message, "Luneta", MessageBoxButtons.OK, MessageBoxIcon.Warning); Close(); }
    }
    async Task Go() {
        video.Close(-1); Watching(false, null); var v = web.CoreWebView2; if (script != null) v.RemoveScriptToExecuteOnDocumentCreated(script);
        script = await v.AddScriptToExecuteOnDocumentCreatedAsync("window.INICIO=" + json.Serialize(new { llaves = Vault.Public, sistema = SystemName() })); v.Navigate(Site + "index.html");
    }
    void Missing() {
        var f = Path.Combine(Program.Here, "MicrosoftEdgeWebview2Setup.exe"); var r = MessageBox.Show(this, "A esta computadora le falta WebView2, una pieza gratis de Microsoft que luNO-eta usa para sus pantallas. ¿La instalo ahora?", "luNO-eta", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
        if (r != DialogResult.Yes) { Close(); return; }
        try { if (File.Exists(f)) { using (var p = Process.Start(new ProcessStartInfo(f, "/silent /install") { UseShellExecute = true })) p.WaitForExit(); Application.Restart(); } else Process.Start(new ProcessStartInfo("https://go.microsoft.com/fwlink/p/?LinkId=2124703") { UseShellExecute = true }); } catch (Exception e) { Program.Note(e); }
        Close();
    }
    static string SystemName() { try { using (var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion")) return int.Parse(k.GetValue("CurrentBuild") + "") >= 22000 ? "Windows 11" : "Windows 10"; } catch { return "Windows"; } }

    public void Tell(object o) { if (IsDisposed || gone) return; if (InvokeRequired) { try { BeginInvoke(new Action(() => Tell(o))); } catch { } return; } try { web?.CoreWebView2.PostWebMessageAsJson(json.Serialize(o)); } catch { } }
    void Heard(Dictionary<string, object> m) {
        string S(string k) => m.TryGetValue(k, out var x) ? x as string : null; bool B(string k) => m.TryGetValue(k, out var x) && x is bool b && b; double N(string k) => m.TryGetValue(k, out var x) && x != null ? Convert.ToDouble(x) : 0;
        switch (S("que")) {
            case "openRelease":
                var tag = S("tag");
                if (tag != null && System.Text.RegularExpressions.Regex.IsMatch(tag, @"^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$"))
                    Process.Start(new ProcessStartInfo("https://github.com/S1ramad/luNO-eta/releases/tag/" + tag) { UseShellExecute = true });
                break;
            case "openStremioLink":
                var address = S("url");
                if (Uri.TryCreate(address, UriKind.Absolute, out var link) && link.Scheme == "https" && link.Host == "link.stremio.com")
                    Process.Start(new ProcessStartInfo(link.AbsoluteUri) { UseShellExecute = true });
                break;
            case "stremioVault":
                var profile = S("profile"); var ok = Guid.TryParse(profile, out _); object value = null;
                if (ok) try {
                    if (S("action") == "get") value = Vault.ReadStremio(profile);
                    else if (S("action") == "set") Vault.WriteStremio(profile, S("value"));
                    else ok = false;
                } catch { ok = false; }
                Tell(new { que = "stremioVault", id = N("id"), ok, value }); break;
            case "llave": Vault.Set(S("k"), S("v")); break;
            case "video": video.Do(S("orden"), (int)N("n"), S("url"), k => N(k), k => B(k)); break;
            case "viendo": Watching(B("on"), S("titulo")); break;
            case "pantalla": Full(B("on")); break;
            case "cerrar": Close(); break;
            case "cerrado": gone = true; Close(); break;
        }
    }
    /// Mientras ves algo la computadora no se duerme.
    void Watching(bool on, string title) { screen.Visible = on; BackColor = on ? Color.Black : Ground; Invalidate(); Text = on && !string.IsNullOrEmpty(title) ? title : "luNO-eta"; Win.SetThreadExecutionState(on ? 0x80000003 : 0x80000000); if (!on) Full(false); }
    void Full(bool on) {
        if (on != full) {
            full = on; SuspendLayout();
            if (on) { wasMax = WindowState == FormWindowState.Maximized; if (wasMax) WindowState = FormWindowState.Normal; before = Bounds; FormBorderStyle = FormBorderStyle.None; Bounds = Screen.FromControl(this).Bounds; }
            else { FormBorderStyle = FormBorderStyle.Sizable; Bounds = before; if (wasMax) WindowState = FormWindowState.Maximized; }
            ResumeLayout(); Fit();
        }
        Tell(new { que = "pantalla", on = full });
    }
    void Fit() {
        var r = ClientRectangle; if (r.Width < 1 || r.Height < 1 || WindowState == FormWindowState.Minimized) return; screen.Bounds = r; video?.Resized();
        layer.Bounds = RectangleToScreen(r); layer.Round(!full && WindowState == FormWindowState.Normal); if (web != null) web.Bounds = new Rectangle(Point.Empty, r.Size);
    }
    /// El teclado siempre va a las pantallas; mientras se arrastra la ventana, hasta que la suelten.
    void Keys_() { if (web == null || leaving || !layer.Visible || MouseButtons != MouseButtons.None || WindowState == FormWindowState.Minimized) return; try { layer.Activate(); web.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); } catch { } }
    protected override void OnResizeEnd(EventArgs e) { base.OnResizeEnd(e); Keys_(); }
    protected override void OnResize(EventArgs e) { base.OnResize(e); if (web != null) web.IsVisible = WindowState != FormWindowState.Minimized; Fit(); if (WindowState != was) { was = WindowState; if (IsHandleCreated) BeginInvoke(new Action(Keys_)); } }
    FormWindowState was;
    protected override void OnMove(EventArgs e) { base.OnMove(e); Fit(); web?.NotifyParentWindowPositionChanged(); }
    protected override void OnActivated(EventArgs e) { base.OnActivated(e); if (IsHandleCreated) BeginInvoke(new Action(Keys_)); }
    protected override void WndProc(ref Message m) { if (m.Msg == Program.Show) { if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal; Win.SetForegroundWindow(Handle); Activate(); } base.WndProc(ref m); }

    void Restore() {
        Rectangle area = Screen.PrimaryScreen.WorkingArea, r = new Rectangle(0, 0, Math.Min(area.Width, Math.Max(960, area.Width * 4 / 5)), Math.Min(area.Height, Math.Max(620, area.Height * 21 / 25))); r.X = area.X + (area.Width - r.Width) / 2; r.Y = area.Y + (area.Height - r.Height) / 2;
        try { var o = json.Deserialize<int[]>(File.ReadAllText(place)); var k = new Rectangle(o[0], o[1], o[2], o[3]); var seen = Rectangle.Intersect(Screen.FromRectangle(k).WorkingArea, k); if (k.Width > 400 && seen.Width > 200 && seen.Height > 150) r = k; if (o[4] == 1) WindowState = FormWindowState.Maximized; } catch { }
        Bounds = r;
    }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        if (!leaving) {
            leaving = true; try { var b = full ? before : WindowState == FormWindowState.Normal ? Bounds : RestoreBounds; File.WriteAllText(place, json.Serialize(new[] { b.X, b.Y, b.Width, b.Height, (full ? wasMax : WindowState == FormWindowState.Maximized) ? 1 : 0 })); } catch { }
            if (web != null && !gone && e.CloseReason != CloseReason.WindowsShutDown) { Tell(new { que = "cerrando" }); layer.Hide(); Hide(); var t = new System.Windows.Forms.Timer { Interval = 3000, Enabled = true }; t.Tick += (s, a) => { gone = true; Close(); }; } // la página guarda en qué minuto vas y avisa
            else gone = true;
        }
        e.Cancel = !gone; base.OnFormClosing(e);
    }
    protected override void OnFormClosed(FormClosedEventArgs e) { Win.SetThreadExecutionState(0x80000000); try { web?.Close(); } catch { } base.OnFormClosed(e); }
}

static class Win {
    public static readonly IntPtr Everyone = new IntPtr(0xFFFF);
    [StructLayout(LayoutKind.Sequential)] public struct Blur { public int flags; public bool on; public IntPtr region; public bool max; }
    [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
    [DllImport("user32", CharSet = CharSet.Unicode)] public static extern int RegisterWindowMessage(string s);
    [DllImport("user32")] public static extern bool PostMessage(IntPtr w, int m, IntPtr a, IntPtr b);
    [DllImport("user32")] public static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32")] public static extern IntPtr SendMessage(IntPtr w, int m, IntPtr a, IntPtr b);
    [DllImport("user32")] public static extern int FillRect(IntPtr dc, ref Rect r, IntPtr brush);
    [DllImport("gdi32")] public static extern IntPtr GetStockObject(int i);
    [DllImport("gdi32")] public static extern IntPtr CreateRectRgn(int a, int b, int c, int d);
    [DllImport("gdi32")] public static extern bool DeleteObject(IntPtr o);
    [DllImport("dwmapi")] public static extern int DwmEnableBlurBehindWindow(IntPtr w, ref Blur b);
    [DllImport("dwmapi")] public static extern int DwmSetWindowAttribute(IntPtr w, int what, ref int v, int size);
    [DllImport("kernel32")] public static extern uint SetThreadExecutionState(uint f);
}
}
