import { createServer, connect } from "node:net";
import { once } from "node:events";
import { pathToFileURL } from "node:url";

// One backend per TCP connection, including HTTP keep-alive and WS upgrades.
export async function balance(ports, port = 0) {
  const host = "127.0.0.1";
  const active = new Set(),
    counts = new Map(ports.map((p) => [p, 0]));
  let next = 0,
    healthy = [],
    timer,
    closed = false;
  async function probe() {
    const results = await Promise.all(
      ports.map(async (p) => {
        try {
          const r = await fetch("http://" + host + ":" + p + "/api/ready", {
            signal: AbortSignal.timeout(1800),
          });
          return r.ok && (await r.json()).status === "ready";
        } catch {
          return false;
        }
      }),
    );
    healthy = ports.filter((_, i) => results[i]);
    if (!closed) timer = setTimeout(probe, 400);
  }
  const server = createServer((client) => {
    if (!healthy.length) {
      client.end(
        "HTTP/1.1 503 Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
      return;
    }
    const target = healthy[next++ % healthy.length];
    counts.set(target, counts.get(target) + 1);
    const upstream = connect(target, host);
    for (const s of [upstream, client]) {
      active.add(s);
      s.on("error", () => s.destroy());
      s.on("close", () => {
        active.delete(s);
        client.destroy();
        upstream.destroy();
      });
    }
    upstream.setTimeout(65000, () => upstream.destroy());
    client.pipe(upstream).pipe(client);
  });
  server.listen(port, host);
  await once(server, "listening");
  void probe();
  return {
    port: server.address().port,
    counts,
    get healthy() {
      return healthy;
    },
    close() {
      closed = true;
      clearTimeout(timer);
      server.close();
      for (const s of active) s.destroy();
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const proxy = await balance([4000, 4001], 4100);
  console.log("Local HTTP and WebSocket ingress on 127.0.0.1:" + proxy.port);
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => proxy.close());
}
