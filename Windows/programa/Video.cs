// El video: VLC adentro de un panel. Todas las órdenes van en fila, en su propio hilo, para que la ventana nunca se trabe.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Threading; using Timer = System.Threading.Timer;
using System.Windows.Forms;
using LibVLCSharp.Shared;

namespace Luneta {
class Video {
    readonly Panel panel; readonly Action<object> tell; readonly BlockingCollection<Action> line = new BlockingCollection<Action>(); LibVLC vlc; MediaPlayer player; Media media;
    StreamReadAhead readAhead; bool directOnly;
    volatile int now = -1; volatile bool live, fill, waiting; long last = -1; string known = ""; Size size; readonly IntPtr handle; bool failed;

    public Video(Panel p, Action<object> t) { panel = p; tell = t; handle = p.Handle; new Thread(() => { foreach (var a in line.GetConsumingEnumerable()) try { a(); } catch (Exception e) { Program.Note(e); } }) { IsBackground = true, Name = "video" }.Start(); }
    /// Se carga desde que abre Luneta: así el primer video no espera.
    public void Warm() => line.Add(() => { try { Start(); } catch (Exception e) { failed = true; Program.Note(e); } });
    void Start() {
        if (vlc != null) return; Core.Initialize(Path.Combine(Program.Here, "vlc"));
        var o = new List<string> { "--no-video-title-show", "--no-osd", "--no-snapshot-preview", "--no-sub-autodetect-file", "--quiet", "--network-caching=4000", "--file-caching=3000", "--freetype-font=Segoe UI Semibold", "--freetype-outline-thickness=0", "--freetype-shadow-opacity=0", "--freetype-background-opacity=128", "--freetype-background-color=0" }; var extra = Environment.GetEnvironmentVariable("LUNETA_VLC"); if (!string.IsNullOrEmpty(extra)) o.AddRange(extra.Split(' '));
        vlc = new LibVLC(o.ToArray()); vlc.SetUserAgent("Luneta", "Luneta/0.9 (Windows)"); player = new MediaPlayer(vlc) { Hwnd = handle, EnableHardwareDecoding = true, EnableKeyInput = false, EnableMouseInput = false };
        player.TimeChanged += (s, e) => { if (jump > 0) { if (e.Time > 0) { var j = jump; jump = 0; line.Add(() => { last = -1; player.Time = (long)(j * 1000); }); } return; } Live(); if (Math.Abs(e.Time - last) < 220) return; last = e.Time; Say(null, null, e.Time / 1000.0, null); if (Environment.TickCount - statsAt > 2000) { statsAt = Environment.TickCount; line.Add(() => Stats(e.Time)); } };
        player.LengthChanged += (s, e) => Say(null, null, null, null, e.Length / 1000.0);
        player.Playing += (s, e) => { Say(null, null, null, true); Tracks(); Look(now); Listen(now); }; player.Paused += (s, e) => Say(null, null, null, false); player.Vout += (s, e) => { if (jump <= 0) Live(); Tracks(); line.Add(() => { if (media != null && e.Count > 0) Program.Note("Video " + Kind()); }); };
        player.ESAdded += (s, e) => Tracks(); player.ESDeleted += (s, e) => Tracks();
        player.Buffering += (s, e) => { var w = e.Cache < 100; if ((int)e.Cache / 5 != bufferStep) { bufferStep = (int)e.Cache / 5; Say("buffer", e.Cache, null, null); } if (w == waiting) return; waiting = w; if (w) { if (live) stalls++; Say("espera", true, null, false); } else line.Add(() => { if (!waiting) Say("espera", false, null, player.IsPlaying); }); };
        player.EndReached += (s, e) => Say("fin", null, null, false); player.EncounteredError += (s, e) => line.Add(() => {
            if (readAhead != null && !directOnly && player != null && media != null) {
                directOnly = true; Open(Math.Max(0, player.Time / 1000.0)); return;
            }
            Say("error", "No se pudo abrir el video.", null, false);
        });
    }
    int statsAt, bufferStep = -1, stalls, readBytes, demuxBytes;
    long statsTime = -1, sampleTime;
    int displayedAt;
    void Stats(long time) {
        if (media == null) return;
        readAhead?.SetDuration(Math.Max(0, player.Length) / 1000.0);
        var s = media.Statistics; var now = DateTime.UtcNow.Ticks / TimeSpan.TicksPerMillisecond;
        double elapsed = now - sampleTime, mediaElapsed = time - statsTime;
        uint readDelta = unchecked((uint)(s.ReadBytes - readBytes)), demuxDelta = unchecked((uint)(s.DemuxReadBytes - demuxBytes));
        double throughput = sampleTime > 0 && elapsed > 0 && readDelta < 536870912 ? readDelta * 8.0 / elapsed / 1000 : 0;
        double bitrate = statsTime >= 0 && mediaElapsed > 0 && mediaElapsed < 10000 && demuxDelta < 536870912 ? demuxDelta * 8.0 / mediaElapsed / 1000 : 0;
        readBytes = s.ReadBytes; demuxBytes = s.DemuxReadBytes; sampleTime = now; statsTime = time;
        string codec = null; int channels = 0;
        foreach (var t in media.Tracks.Where(t => t.TrackType == TrackType.Audio && t.Id == player.AudioTrack)) {
            codec = new string(BitConverter.GetBytes(t.Codec).Select(b => (char)b).ToArray()).Trim(); channels = (int)t.Data.Audio.Channels; break;
        }
        double renderedFps = elapsed > 0 && displayedAt > 0 ? (s.DisplayedPictures - displayedAt) * 1000.0 / elapsed : 0;
        displayedAt = s.DisplayedPictures;
        double expectedFps = 0;
        foreach (var t in media.Tracks.Where(t => t.TrackType == TrackType.Video)) {
            if (t.Data.Video.FrameRateDen > 0) expectedFps = (double)t.Data.Video.FrameRateNum / t.Data.Video.FrameRateDen;
            break;
        }
        Say("stats", new { throughput, bitrate, dropped = s.LostPictures, total = s.DisplayedPictures + s.LostPictures,
            displayed = s.DisplayedPictures, renderedFps, expectedFps, stalls, codec, channels, cache = readAhead?.Snapshot() }, null, null);
    }
    string Kind() { var t = media.Tracks.FirstOrDefault(x => x.TrackType == TrackType.Video); return $"{new string(BitConverter.GetBytes(t.Codec).Select(b => (char)b).ToArray())} {t.Data.Video.Width}x{t.Data.Video.Height}" + (plain ? " sin la tarjeta" : "") + " audio " + string.Join(",", media.Tracks.Where(x => x.TrackType == TrackType.Audio).Select(x => new string(BitConverter.GetBytes(x.Codec).Select(b => (char)b).ToArray()) + x.Data.Audio.Channels)); }
    /// Si a los nueve segundos hay sonido pero no salió la imagen, se vuelve a abrir en el mismo minuto sin usar la tarjeta de video.
    void Look(int n) { var mine = media; if (looked == mine) return; looked = mine; new Timer(x => line.Add(() => { if (n != now || media != mine || plain || player == null || media == null || !player.IsPlaying || player.VoutCount > 0 || !media.Tracks.Any(k => k.TrackType == TrackType.Video)) return; Program.Note("Sin imagen: " + Kind()); plain = true; Open(player.Time / 1000.0); }), null, 9000, Timeout.Infinite); }
    /// A los ocho segundos se revisa que el audio de verdad se esté abriendo. Si no se pudo, la página pide la versión convertida.
    void Listen(int n) { var mine = media; if (heard == mine) return; heard = mine; new Timer(x => line.Add(() => {
        if (n != now || media != mine || player == null || media == null || !player.IsPlaying) return; var s = media.Statistics; var any = media.Tracks.Any(k => k.TrackType == TrackType.Audio); Program.Note($"Audio pista {player.AudioTrack} abierto {s.DecodedAudio} tocado {s.PlayedAudioBuffers} perdido {s.LostAudioBuffers} volumen {player.Volume}{(player.Mute ? " en silencio" : "")}");
        if (any && player.AudioTrack >= 0 && s.DecodedAudio == 0) Say("mudo", null, null, null);
    }), null, 8000, Timeout.Infinite); }
    string link; double letter; bool plain; Media looked, heard; double jump; // en HLS, VLC no hace caso de start-time: se brinca al arrancar
    void Open(double start) {
        var old = media; var oldCache = readAhead; readAhead = null;
        if (!directOnly && Uri.TryCreate(link, UriKind.Absolute, out var uri) && (uri.Scheme == "https" || uri.Scheme == "http") && !uri.AbsolutePath.EndsWith(".m3u8", StringComparison.OrdinalIgnoreCase)) {
            try { readAhead = new StreamReadAhead(link); } catch { }
        }
        known = ""; last = -1; statsAt = 0; statsTime = -1; sampleTime = 0; displayedAt = 0; bufferStep = -1; stalls = 0; media = new Media(vlc, new Uri(readAhead?.Url ?? link)); media.AddOption(":http-reconnect"); if (plain) media.AddOption(":avcodec-hw=none"); jump = start > 1 && link.Contains(".m3u8") ? start : 0; if (start > 1 && jump == 0) media.AddOption(FormattableString.Invariant($":start-time={start:0.0}")); if (letter > 0) media.AddOption($":sub-text-scale={(int)(letter / 26 * 100)}");
        player.EnableHardwareDecoding = !plain; if (!player.Play(media)) Say("error", "No se pudo abrir el video.", null, false); old?.Dispose(); oldCache?.Dispose();
    }
    void Live() { if (live) return; live = true; Say("listo", null, null, null); }
    void Say(string kind, object value, double? t, bool? moving, double? d = null) {
        var o = new Dictionary<string, object> { ["que"] = "video", ["n"] = now }; if (kind != null) o["tipo"] = kind; if (value != null) o["valor"] = value; if (t != null) o["t"] = t; if (moving != null) o["moving"] = moving; if (d != null) o["d"] = d; tell(o);
    }
    void Tracks() => line.Add(() => {
        if (media == null) return; var l = media.Tracks.Where(t => t.TrackType == TrackType.Audio || t.TrackType == TrackType.Text).Select(t => new { id = t.Id, type = t.TrackType == TrackType.Audio ? "AUDIO" : "TEXT", name = t.Description ?? "", code = t.Language ?? "" }).ToArray();
        var k = string.Join("|", l.Select(t => t.id + t.type + t.name + t.code)); if (l.Length == 0 || k == known) return; known = k; Say("pistas", l, null, null);
    });

    public void Do(string what, int n, string url, Func<string, double> num, Func<string, bool> yes) {
        if (what == "abrir") {
            now = n; double start = num("start"), size_ = num("size"); live = waiting = false; line.Add(() => {
                if (now != n) return; if (failed || player == null) { Say("error", "El reproductor no pudo arrancar. Vuelve a instalar Luneta.", null, false); return; }
                fill = false; directOnly = false; player.CropGeometry = null; link = url; letter = size_; plain = false; Open(start);
            }); return;
        }
        if (n != now) return; // de un video que ya se cambió
        if (what == "cerrar") { Close(n); return; }
        double t = num("t"), v = num("v"); int id = (int)num("id"); var on = yes("v");
        line.Add(() => {
            if (n != now || player == null) return;
            switch (what) {
                case "seguir": player.SetPause(false); break;
                case "pausa": player.SetPause(true); break;
                case "ir": last = -1; player.Time = (long)(t * 1000); break;
                case "volumen": player.Volume = (int)Math.Round(v * 100); break;
                case "velocidad": player.SetRate((float)v); break;
                case "audio": player.SetAudioTrack(id); break;
                case "retraso": player.SetAudioDelay((long)(v * 1000000)); break;
                case "texto": player.SetSpu(id); break;
                case "llenar": fill = on; Crop(); break;
            }
        });
    }
    /// Llenar la pantalla: se recorta a la forma de la ventana.
    void Crop() { var s = size; player.CropGeometry = fill && s.Width > 0 && s.Height > 0 ? s.Width + ":" + s.Height : null; }
    public void Resized() { if (size == panel.Size) return; size = panel.Size; if (fill) line.Add(Crop); }
    /// Con -1 se cierra lo que haya.
    public void Close(int n) { if (n >= 0 && n != now) return; now = -1; line.Add(() => { if (player == null || now != -1) return; player.Stop(); media?.Dispose(); media = null; readAhead?.Dispose(); readAhead = null; }); }
}
}
