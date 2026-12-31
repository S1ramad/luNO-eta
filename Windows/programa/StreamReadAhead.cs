using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace Luneta {
// The byte budget covers cached blocks. In-flight reads and socket buffers are additional.
internal static class ReadAheadPolicy {
    internal const int Block = 1024 * 1024;
    internal static long Target(long total, double duration, int seconds, long cap) {
        if (total <= 0 || duration <= 0 || double.IsNaN(duration) || double.IsInfinity(duration)) return Math.Min(cap - 4L * Block, 64L * Block);
        return Math.Min(cap - 4L * Block, Math.Max(Block, (long)Math.Ceiling(total / duration * seconds)));
    }
    internal static int Seconds(string value) => int.TryParse(value, out var n) ? Math.Max(60, Math.Min(120, n)) : 90;
    internal static long Cap(string value) => (long)(int.TryParse(value, out var n) ? Math.Max(64, Math.Min(512, n)) : 320) * Block;
    internal static bool Seek(long cursor, long start) => start < cursor - 2L * Block || start > cursor + 8L * Block;
}

// One unguessable loopback endpoint per progressive stream. No URL is accepted by the listener.
internal sealed class StreamReadAhead : IDisposable {
    static readonly HttpClient Http = new HttpClient(new HttpClientHandler { MaxConnectionsPerServer = 8, AutomaticDecompression = DecompressionMethods.None }) {
        Timeout = Timeout.InfiniteTimeSpan
    };
    readonly Uri source;
    readonly TcpListener listener;
    readonly string token;
    readonly int seconds;
    readonly long cap;
    readonly object gate = new object();
    readonly CancellationTokenSource lifetime = new CancellationTokenSource();
    CancellationTokenSource generation;
    readonly Dictionary<long, byte[]> blocks = new Dictionary<long, byte[]>();
    readonly Dictionary<long, Task<byte[]>> pending = new Dictionary<long, Task<byte[]>>();
    long total, cursor, bytes, target;
    double duration, throughput;
    bool warming, disposed;
    int version;
    internal string Url { get; }

    internal StreamReadAhead(string url) {
        source = new Uri(url);
        if (source.Scheme != "https" && source.Scheme != "http") throw new ArgumentException("HTTP required");
        seconds = ReadAheadPolicy.Seconds(Environment.GetEnvironmentVariable("LUNETA_BUFFER_SECONDS"));
        cap = ReadAheadPolicy.Cap(Environment.GetEnvironmentVariable("LUNETA_BUFFER_MB"));
        target = ReadAheadPolicy.Target(0, 0, seconds, cap);
        byte[] secret = new byte[32]; using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(secret);
        token = BitConverter.ToString(secret).Replace("-", "").ToLowerInvariant();
        generation = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
        listener = new TcpListener(IPAddress.Loopback, 0); listener.Start(8);
        Url = "http://127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port + "/" + token;
        _ = Accept();
    }
    internal void SetDuration(double value) {
        lock (gate) { duration = value; target = ReadAheadPolicy.Target(total, duration, seconds, cap); }
    }
    internal object Snapshot() {
        lock (gate) {
            long ahead = AheadLocked();
            double rate = duration > 0 && total > 0 ? total / duration : 0;
            return new { cacheBytes = ahead, aheadSeconds = rate > 0 ? Math.Min(seconds, ahead / rate) : 0,
                targetSeconds = seconds, cacheLimit = cap, throughputMbps = throughput };
        }
    }
    long AheadLocked() {
        long pos = cursor;
        while (blocks.TryGetValue(pos / ReadAheadPolicy.Block, out var b)) {
            long end = (pos / ReadAheadPolicy.Block) * ReadAheadPolicy.Block + b.Length;
            if (end <= pos) break;
            pos = end;
        }
        return pos - cursor;
    }
    void Begin(long start) {
        lock (gate) {
            if (ReadAheadPolicy.Seek(cursor, start)) {
                generation.Cancel(); generation.Dispose();
                generation = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
                version++; blocks.Clear(); pending.Clear(); bytes = 0; warming = false;
            }
            cursor = start;
        }
    }
    async Task<byte[]> Get(long index, int v, CancellationToken ct) {
        Task<byte[]> task;
        lock (gate) {
            if (v != version || ct.IsCancellationRequested) throw new OperationCanceledException();
            if (blocks.TryGetValue(index, out var b)) return b;
            if (!pending.TryGetValue(index, out task)) {
                task = Fetch(index, v, ct); pending[index] = task;
            }
        }
        try { return await task.ConfigureAwait(false); }
        finally { lock (gate) { if (v == version && pending.TryGetValue(index, out var p) && p == task) pending.Remove(index); } }
    }
    async Task<byte[]> Fetch(long index, int v, CancellationToken ct) {
        long start = index * ReadAheadPolicy.Block, end = start + ReadAheadPolicy.Block - 1;
        var watch = System.Diagnostics.Stopwatch.StartNew();
        using (var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct))
        using (var request = new HttpRequestMessage(HttpMethod.Get, source)) {
            timeout.CancelAfter(TimeSpan.FromSeconds(45)); ct = timeout.Token;
            request.Headers.Range = new RangeHeaderValue(start, end);
            using (var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false)) {
                var range = response.Content.Headers.ContentRange;
                if (response.StatusCode != HttpStatusCode.PartialContent || range?.Length == null || range.From != start ||
                    range.To == null || range.To > end || range.To != Math.Min(end, range.Length.Value - 1))
                    throw new IOException("Upstream does not support byte ranges");
                int count = checked((int)(range.To.Value - start + 1));
                if (count <= 0 || count > ReadAheadPolicy.Block) throw new IOException("Invalid range");
                byte[] data = new byte[count];
                using (var stream = await response.Content.ReadAsStreamAsync().ConfigureAwait(false)) {
                    for (int p = 0; p < count;) {
                        int n = await stream.ReadAsync(data, p, count - p, ct).ConfigureAwait(false);
                        if (n == 0) throw new EndOfStreamException(); p += n;
                    }
                }
                lock (gate) {
                    if (v != version || ct.IsCancellationRequested) throw new OperationCanceledException();
                    total = range.Length.Value; target = ReadAheadPolicy.Target(total, duration, seconds, cap);
                    double rate = data.Length * 8.0 / Math.Max(1, watch.Elapsed.TotalMilliseconds) / 1000;
                    throughput = throughput == 0 ? rate : throughput * .7 + rate * .3;
                    while (bytes + data.Length > cap && blocks.Count > 0) {
                        long victim = blocks.Keys.OrderBy(k => k * ReadAheadPolicy.Block < cursor - 2L * ReadAheadPolicy.Block ? 0 : 1)
                            .ThenByDescending(k => Math.Abs(k * ReadAheadPolicy.Block - cursor)).First();
                        bytes -= blocks[victim].Length; blocks.Remove(victim);
                    }
                    if (!blocks.ContainsKey(index)) { blocks[index] = data; bytes += data.Length; }
                }
                return data;
            }
        }
    }
    void Warm() {
        int v; CancellationToken ct;
        lock (gate) {
            if (warming || disposed) return;
            warming = true; v = version; ct = generation.Token;
        }
        _ = Task.Run(async () => {
            try {
                while (!ct.IsCancellationRequested) {
                    long index;
                    lock (gate) {
                        long pos = cursor + AheadLocked();
                        if (v != version || pos >= cursor + target || total > 0 && pos >= total) break;
                        index = pos / ReadAheadPolicy.Block;
                    }
                    await Get(index, v, ct).ConfigureAwait(false);
                }
            } catch (OperationCanceledException) { } catch (IOException) { } catch (HttpRequestException) { }
            finally { lock (gate) { if (v == version) warming = false; } }
        });
    }
    async Task Accept() {
        while (!lifetime.IsCancellationRequested) {
            TcpClient client;
            try { client = await listener.AcceptTcpClientAsync().ConfigureAwait(false); }
            catch (ObjectDisposedException) { break; } catch (SocketException) { if (lifetime.IsCancellationRequested) break; continue; }
            _ = Serve(client);
        }
    }
    async Task Serve(TcpClient client) {
        using (client)
        using (var close = lifetime.Token.Register(() => { try { client.Close(); } catch { } })) {
            try {
                var stream = client.GetStream(); client.SendTimeout = 30000; client.ReceiveTimeout = 10000;
                var header = new List<byte>(); var one = new byte[1];
                while (header.Count < 16384) {
                    if (await stream.ReadAsync(one, 0, 1, lifetime.Token).ConfigureAwait(false) == 0) return;
                    header.Add(one[0]);
                    int n = header.Count;
                    if (n >= 4 && header[n-4] == 13 && header[n-3] == 10 && header[n-2] == 13 && header[n-1] == 10) break;
                }
                var lines = Encoding.ASCII.GetString(header.ToArray()).Split(new[] { "\r\n" }, StringSplitOptions.None);
                var first = lines[0].Split(' ');
                if (first.Length != 3 || first[1] != "/" + token || first[0] != "GET" && first[0] != "HEAD") return;
                string range = lines.FirstOrDefault(x => x.StartsWith("Range:", StringComparison.OrdinalIgnoreCase))?.Substring(6).Trim();
                var match = range == null ? null : Regex.Match(range, @"^bytes=(\d+)-(\d*)$");
                if (range != null && !match.Success) { await Header(stream, "416 Range Not Satisfiable", 0); return; }
                long start = 0, end = long.MaxValue;
                if (match != null && (!long.TryParse(match.Groups[1].Value, out start) ||
                    match.Groups[2].Length > 0 && !long.TryParse(match.Groups[2].Value, out end))) return;
                int v; CancellationToken ct; bool needsLength;
                lock (gate) { v = version; ct = generation.Token; needsLength = total == 0; }
                if (needsLength) await Get(0, v, ct).ConfigureAwait(false);
                lock (gate) { if (start >= total || end < start) { end = -1; } else end = Math.Min(end, total - 1); }
                if (end < start) { await Header(stream, "416 Range Not Satisfiable", 0, "Content-Range: bytes */" + total + "\r\n"); return; }
                if (first[0] == "HEAD") { await Header(stream, "200 OK", total); return; }
                Begin(start);
                lock (gate) { v = version; ct = generation.Token; }
                using (ct.Register(() => { try { client.Close(); } catch { } })) {
                    await Header(stream, range == null ? "200 OK" : "206 Partial Content", end - start + 1,
                        range == null ? "" : "Content-Range: bytes " + start + "-" + end + "/" + total + "\r\n");
                    for (long pos = start; pos <= end;) {
                        var data = await Get(pos / ReadAheadPolicy.Block, v, ct).ConfigureAwait(false);
                        int offset = (int)(pos % ReadAheadPolicy.Block), count = (int)Math.Min(data.Length - offset, end - pos + 1);
                        if (count <= 0) throw new IOException("Incomplete block");
                        await stream.WriteAsync(data, offset, count, ct).ConfigureAwait(false); pos += count;
                        lock (gate) { if (v == version) cursor = Math.Max(cursor, pos); }
                        Warm();
                    }
                }
            } catch (OperationCanceledException) { } catch (IOException) { } catch (SocketException) { }
              catch (HttpRequestException) { } catch (ObjectDisposedException) { }
        }
    }
    static Task Header(Stream stream, string status, long length, string extra = "") {
        var data = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: application/octet-stream\r\nAccept-Ranges: bytes\r\nConnection: close\r\nContent-Length: " + length + "\r\n" + extra + "\r\n");
        return stream.WriteAsync(data, 0, data.Length);
    }
    public void Dispose() {
        lock (gate) { if (disposed) return; disposed = true; lifetime.Cancel(); listener.Stop(); generation.Cancel(); blocks.Clear(); pending.Clear(); bytes = 0; }
    }
}
}
