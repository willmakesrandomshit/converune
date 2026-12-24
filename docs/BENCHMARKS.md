# Benchmarks (measured, not projected)

`npm run bench` (`scripts/bench.ts`). One Node process, in-process server + load generator on the **same Apple-silicon Mac over loopback**, SQLite on local disk, Node 24.15. N WebSocket listeners join one channel; one client posts sequentially via REST; latency = time from just before the POST until each listener receives the `message.create`. Each listener presents a distinct client IP through the trusted-proxy path (the server caps sockets per IP). This is an upper bound: no TLS, no Cloudflare, no real network, and the load generator competes for the same CPU.

| Listeners | Messages | Deliveries (received / expected) | Send rate | p50 | p95 | p99 | max | RSS |
|---|---|---|---|---|---|---|---|---|
| 200 | 200 | 40,000 / 40,000 | 416 msg/s | 1.9 ms | 2.6 ms | 3.0 ms | 3.6 ms | 264 MB |
| 1,000 | 100 | 100,000 / 100,000 | 85 msg/s | 9.4 ms | 12.9 ms | 14.7 ms | 16.5 ms | 360 MB |

**What this does and doesn't show:** a single process fans a message out to 1,000 connected sockets with no loss in ~10 ms on this hardware. It does **not** show behaviour with many *channels* active at once, large histories, voice load, real-world network latency, or multi-node scaling. There is none of the last: the design is one process and one SQLite file.

## Next release against the version before it (24 December 2026)
Same Mac, one after the other, twice each; Node 24.24. No message was lost in any run.

| | Before | After |
|---|---|---|
| 200 listeners, half / 99% within | 1.3 / 2.4 ms | 1.3 / 2.4 to 2.5 ms |
| 1,000 listeners, half / 99% within | 5.5 to 5.6 / 9.6 to 9.7 ms | 5.6 to 5.7 / 10.2 ms |
| 1,000 listeners, sent each second | 125 to 126 | 122 to 123 |

About 3% slower in the largest case. `node scripts/bench-home.ts` measures the new pages on 200 people, 60 channels, 100,000 messages and 200 guides: Home 11.5 ms, guide search 6.2 ms, View as 3.5 ms, who can open a channel 8.9 ms (half within; 95% within 15.7 ms for all). One request at a time, no network in between.
