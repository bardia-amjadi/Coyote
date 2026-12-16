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

## WebSocket (1.15.0)
```
var srv = WebSocketListener.Start("127.0.0.1", 0)            # server: Accept(ms) returns a WebSocket after the upgrade handshake
var ws = WebSocket.Connect("ws://127.0.0.1:" + srv!.Port + "/chat", 2000)   # client; null when it fails
ws!.Send("hello")                                            # also SendBytes(array<byte>), Ping()
var m = ws!.Receive(2000)                                    # WebSocketMessage (IsText, Text, Data) or null on timeout / close (check IsOpen)
ws!.Close(1000, "bye")                                       # CloseCode / CloseReason are set on the side that received the close frame
```
Written in Coyote (`stdlib/Standard.Net/src/websocket.coy`), so the PVM and native programs behave the same. RFC 6455: masked client frames, 16- and 64-bit lengths (messages up to 16 MiB), fragmentation, ping/pong, close codes.
`ws://` only: **no `wss://`** (no TLS). Everything blocks with a timeout like the rest of `Standard.Net`; one thread means a client and a server in the same program must interleave:
`WebSocket.Begin(url, ms)` sends the upgrade request, `listener.Accept(ms)` answers it, then `ws.Complete(ms)` reads the answer (this is what `tests/cases/net_websocket.coy` does). Includes `WebSocketCrypto.Sha1/Base64/AcceptKey`.


## Router (1.20.0)

`Router` sends `HttpListener` requests to handlers by verb and path pattern. Handlers are `fn(HttpRequest, RouteParams) : RouteResult`.

```
var router = new Router()
router.Get("/hello/:name", (HttpRequest r, RouteParams p) : RouteResult => RouteResult.Text("Hello " + p.Get("name")))
router.Post("/items", (HttpRequest r, RouteParams p) : RouteResult => RouteResult.Make(201, r.Body, "text/plain"))
router.Get("/files/*", (HttpRequest r, RouteParams p) : RouteResult => RouteResult.Text(p.Get("*")))
router.Serve(server, 1000, 0)     # answers requests until one wait of 1000 ms ends without a request; (…, 1000, 5) stops after 5 answers
```

`:name` matches one segment, a trailing `*` everything after it. An unknown path answers 404, a known path with another verb 405 with an `Allow` header, a handler that throws 500. `router.Dispatch(request)` returns the `RouteResult` without a socket (useful in tests). `RouteResult.Make(status, body, contentType)`, `.Text`, `.Json`; extra header lines in `Headers`. Handlers are lambdas (method references do not exist in the language yet).
