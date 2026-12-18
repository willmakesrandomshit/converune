# Benchmarks (measured, not projected)

`npm run bench` (`scripts/bench.ts`). One Node process, in-process server + load generator on the **same Apple-silicon Mac over loopback**, SQLite on local disk, Node 24.15. N WebSocket listeners join one channel; one client posts sequentially via REST; latency = time from just before the POST until each listener receives the `message.create`. Each listener presents a distinct client IP through the trusted-proxy path (the server caps sockets per IP). This is an upper bound: no TLS, no Cloudflare, no real network, and the load generator competes for the same CPU.

| Listeners | Messages | Deliveries (received / expected) | Send rate | p50 | p95 | p99 | max | RSS |
|---|---|---|---|---|---|---|---|---|
| 200 | 200 | 40,000 / 40,000 | 416 msg/s | 1.9 ms | 2.6 ms | 3.0 ms | 3.6 ms | 264 MB |
| 1,000 | 100 | 100,000 / 100,000 | 85 msg/s | 9.4 ms | 12.9 ms | 14.7 ms | 16.5 ms | 360 MB |

**What this does and doesn't show:** a single process fans a message out to 1,000 connected sockets with no loss in ~10 ms on this hardware. It does **not** show behaviour with many *channels* active at once, large histories, voice load, real-world network latency, or multi-node scaling. There is none of the last: the design is one process and one SQLite file.
