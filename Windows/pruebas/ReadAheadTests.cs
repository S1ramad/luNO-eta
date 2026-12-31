using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using Luneta;

class ReadAheadTests {
    static void Check(bool ok, string name) { if (!ok) throw new Exception(name); }
    static async Task Main() {
        const int mib = 1024 * 1024;
        Check(ReadAheadPolicy.Seconds(null) == 90 && ReadAheadPolicy.Seconds("900") == 120, "seconds");
        Check(ReadAheadPolicy.Cap("999") == 512L * mib, "cap");
        Check(ReadAheadPolicy.Target(1000L * mib, 1000, 90, 320L * mib) == 90L * mib, "duration target");
        Check(ReadAheadPolicy.Target(100000L * mib, 1000, 120, 320L * mib) <= 316L * mib, "byte cap");
        Check(ReadAheadPolicy.Seek(10L * mib, 0) && !ReadAheadPolicy.Seek(0, mib), "seek");
        var listener = new TcpListener(IPAddress.Loopback, 0); listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;
        const int length = 16 * mib;
        var server = Task.Run(async () => {
            try {
                while (true) {
                    var client = await listener.AcceptTcpClientAsync();
                    _ = Task.Run(async () => {
                        using (client) try {
                            var stream = client.GetStream(); var reader = new StreamReader(stream, Encoding.ASCII, false, 1024, true);
                            string line; long start = 0, end = length - 1;
                            while (!string.IsNullOrEmpty(line = await reader.ReadLineAsync())) {
                                var m = Regex.Match(line, @"^Range: bytes=(\d+)-(\d+)", RegexOptions.IgnoreCase);
                                if (m.Success) { start = long.Parse(m.Groups[1].Value); end = Math.Min(long.Parse(m.Groups[2].Value), length - 1); }
                            }
                            var header = Encoding.ASCII.GetBytes("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes " + start + "-" + end + "/" + length + "\r\nContent-Length: " + (end-start+1) + "\r\nConnection: close\r\n\r\n");
                            await stream.WriteAsync(header, 0, header.Length);
                            var data = new byte[end-start+1]; for (int i=0;i<data.Length;i++) data[i] = (byte)((start+i) % 251);
                            await stream.WriteAsync(data, 0, data.Length);
                        } catch (IOException) { } catch (SocketException) { }
                    });
                }
            } catch (SocketException) { } catch (ObjectDisposedException) { }
        });
        try {
            using (var proxy = new StreamReadAhead("http://127.0.0.1:" + port + "/video"))
            using (var http = new HttpClient { Timeout = TimeSpan.FromSeconds(20) }) {
                proxy.SetDuration(600);
                foreach (int start in new[] { 0, 12 * mib, 2 * mib }) {
                    using (var req = new HttpRequestMessage(HttpMethod.Get, proxy.Url)) {
                        req.Headers.Range = new RangeHeaderValue(start, start + 4095);
                        using (var response = await http.SendAsync(req)) {
                            Check(response.StatusCode == HttpStatusCode.PartialContent, "range status");
                            var data = await response.Content.ReadAsByteArrayAsync();
                            Check(data.Length == 4096 && data[0] == (byte)(start % 251), "range content");
                        }
                    }
                }
            }
        } finally { listener.Stop(); await server; }
        Console.WriteLine("Read-ahead policy and loopback range proxy passed.");
    }
}
