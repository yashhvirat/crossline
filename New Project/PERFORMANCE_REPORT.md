# Performance report

The workload uses eight parallel Python HTTP clients for a private Red versus Blue match, with movement and intermittent fire. The program counts response-body bytes and measures loopback round-trip latency. CPU time covers the single benchmark process, including the service and load generator. These figures exclude HTTP headers, TLS overhead, Render proxy overhead, and client graphics.

| Transport | Requests/s | Mean body bytes | Body KiB/s | Median RTT | p95 RTT |
| --- | ---: | ---: | ---: | ---: | ---: |
| Original baseline | 154.8 | 3,365 | 508.8 | 2.58 ms | 9.30 ms |
| Compact, before gzip | 157.5 | 1,296 | 199.4 | 1.21 ms | 3.14 ms |
| Compact plus gzip | 158.2 | 833 | 128.7 | 1.32 ms | 3.32 ms |
| Armory update, compact plus gzip | 157.8 | 920 | 141.8 | 1.83 ms | 5.96 ms |

The Armory run measured 952 requests in about six seconds and 1.88 combined CPU seconds. It used eight synthetic HTTP clients and no bots. The additional combat and pose fields increased the compressed body by 87 bytes on average. Local Chrome checks exercised one human with two server bots.

The compact and updated legacy checks ran concurrently in a separate short measurement, so compare the payload sizes rather than inferring a production latency improvement. Run `python -B tools/benchmark.py --seconds 8 --compact --gzip` for the current transport. Use `python -B tools/benchmark.py --seconds 8` to test the current legacy path.

The gzip run handled 1,272 requests in about eight seconds and used 1.8 combined CPU seconds. Mean response-body size was about 75% lower than the original baseline. Extrapolating the measured body rate gives roughly 452 MiB per hour for this continuously active eight-player workload. Real traffic varies with fire rates, network conditions, protocol overhead, and the proxy. Check usage in Render before longer sessions.

Loopback is a functional load test, not a Render capacity measurement. Live Render CPU/RAM and WAN latency, sustained mobile FPS, and an eight-browser WAN match still need verification. The bundled JPEG texture set totals approximately 1.11 MB before other page resources.
