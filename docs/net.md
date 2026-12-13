# Networking: Standard.Net (0.19.0)

`use "Standard.Net"` gives TCP, UDP, an HTTP client and an HTTP server. It works the same in the PVM (`coyote run`) and in native programs (`coyote-llvm`). Part of the `Standard` umbrella.
Programs that use it need the **net** permission (host functions `net.*`, `http.*`). Tests: `tests/cases/net_tcp_udp.coy`, `tests/net/` (server + client, download manager).

All calls are blocking with a timeout in milliseconds; `Net.LastStatus()` says why a call returned nothing: `Net.Ok()` 0, `Timeout()` 1, `Closed()` 2, `Failed()` 3 (`Net.LastError()` has the text).

## TCP and UDP
```
use "Standard.Net"
var srv = TcpListener.Start("127.0.0.1", 0)           # port 0 = any free port; srv!.Port tells which
var c = TcpClient.Connect("127.0.0.1", srv!.Port, 2000)
var s = srv!.Accept(2000)                              # null on timeout
c!.Send("hello\n"); string line = s!.ReadLine(2000)    # also Receive(max, ms), SendBytes, ReceiveBytes
var u = UdpClient.Open("127.0.0.1", 0)
u!.Send("127.0.0.1", port, "ping"); var m = u!.Receive(1000)   # UdpMessage: Data, From
```
"UDL" in the first request was read as **UDP**. Datagrams are at most 65507 bytes; one receive reads at most 1 MiB.

## HttpClient
```
var http = new HttpClient()
var r = http.Get("http://127.0.0.1:8080/hello")       # HttpResponse: Status, Body, Headers (from Standard.Http)
var j = http.PostJson(url, "{\"a\":1}")
var t = http.NewDownload(url, "file.bin", true)        # resume with a Range request when file.bin exists
while (t.Step() == 0) { ... t.Received, t.Total ... }  # Step: 0 running, 1 done, 2 failed; t.Cancel()
```
Redirects (up to `MaxRedirects`), chunked bodies and `Content-Length` are handled. Responses in memory are limited to 16 MiB; use `Download` for big files.
**https:** `Get/Post/Send` use the Windows system library when the plain path cannot (PVM on Windows); **downloads and native programs are `http://` only** (native returns the error "HTTPS is not available in native programs yet").

## HttpListener
```
var web = HttpListener.Start("127.0.0.1", 8080)
while (true) {
    var req = web!.GetRequest(1000)                    # null on timeout
    if (req == null) { continue }
    if (req!.Path == "/hello") { req!.Respond(200, "hi " + req!.QueryValue("name"), "text/plain") }
    else { req!.Respond(404, "not found", "text/plain") }   # also RespondFile, RespondBytes, Redirect
}
```
One request at a time (no threads): keep handlers short. Bad requests get `400` automatically.

## Limits
Windows sockets are written but **not run on Windows yet**. No TLS server, no IPv6 name rules beyond what the system resolver gives, no multicast.
