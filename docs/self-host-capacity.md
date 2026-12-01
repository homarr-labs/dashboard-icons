# Comparing web replicas on one VPS

The harness starts one PocketBase, one Caddy proxy, and either one or three production Next.js standalones on loopback. Pin every server process to the same CPU set and run the request generator on another physical core. This keeps the total CPU available to the server constant when the replica count changes. [Capacity harness](../scripts/bench-capacity.mjs)

## Run the comparison

Use Linux with Node.js 24, `taskset`, the production standalone and its static files, and a Caddy binary. Download the repository's pinned PocketBase binary. Supply the matching checkout for native artwork and metadata, and an anonymous `/api/icons/search` JSON snapshot with external records. The benchmark seeds a fresh PocketBase database from the public records. It keeps the database and service logs under `TMPDIR` and prints one JSON object per measurement. Point `--app` to the directory that contains `server.js`. For a local standalone build, copy `web/.next/static` to `.next/static` inside the standalone and copy `web/public` to `public` inside it.

```bash
node web/scripts/download-pocketbase.mjs --output /tmp/capacity-pocketbase
taskset -c 10 node scripts/bench-capacity.mjs \
  --app /path/to/standalone/app \
  --assets /path/to/matching/dashboard-icons-checkout \
  --pocketbase /tmp/capacity-pocketbase \
  --caddy /path/to/caddy \
  --catalogue /path/to/search-snapshot.json \
  --cpu 8 > capacity.incomplete.jsonl &&
  mv capacity.incomplete.jsonl capacity.jsonl
```

Choose the CPU IDs with `lscpu -e=CPU,CORE`. Use the same total CPU set on the VPS for each topology. Run the comparison on a separate machine or staging copy during a quiet period. For a target with a hard memory limit, set the same limit across the complete server group and compare swap and out-of-memory events as well.

Use results only if the harness exits successfully. A failed run can leave partial or invalid measurements in `capacity.incomplete.jsonl`.

Each sample starts fresh web and Caddy processes so requests that timed out on the client cannot consume render CPU during the next sample. Each route is warmed on every replica before timing. Measured share cards use distinct native slugs excluded from warmup; both topologies use the same cohort for each rate and mix. Caddy distributes requests round-robin and negotiates gzip. The generator schedules requests at fixed rates even when earlier requests are pending. This makes queueing show up in latency. It records elapsed request time, completed throughput, errors, server CPU, and sampled aggregate RSS and PSS. A small indexed PocketBase read each second tracks database latency under the same CPU budget. PSS divides shared pages among processes, so it is the more useful starting point for the VPS memory estimate.

Both mixes include 18% external detail, 17% browse and directory, 9% homepage, and 16% full search responses. The first mix includes 38% native detail and 2% uncached share images. The second has 30% native detail and 10% uncached share images. Requests use the actual application routes and local PocketBase records. GitHub metadata and CDN artwork are served from local fixtures. The harness uses 12 seconds at each of 4, 10, and 20 origin requests per second by default and runs one, three, three, and one replicas in order.

## Read the numbers

A pageview is distinct from an origin request. Browser pageviews omit crawler traffic, and a full search response or share image can be served at an edge without reaching the VPS. Measure your own origin route counts and cache-miss fractions before mapping these results to a live service. Assets, browser rendering, authenticated calls, public network time, TLS and host memory pressure are outside the benchmark.

For sizing, look at the highest offered rate where throughput keeps pace and every route meets your latency target. An aggregate p95 can hide slow share images when their share of traffic is small. Check the per-route p95 and sample counts. Repeat for longer and with your typical URL diversity before choosing a replica count or memory limit. Track swap and actual proxy and PocketBase latency on the intended host.

## November 2026 baseline

The run used the published Linux amd64 build from commit `8c880e68`, build ID `_AQjjbWE6pAGEzShuhrF7`, with native metadata and artwork from `3ddc5fe5`. It predates the rendered share-card cache and reused web processes between samples. The public search snapshot seeded 6,262 external records. The measured search response contained 9,768 records and sent about 411 kB of gzip. The server processes shared one logical CPU of an Intel Core i5-13500. The generator used a different physical core. Versions were Node.js 24.22.3, Next.js 16.4.6, Caddy 2.11.2, and PocketBase 0.40.5. [Published image](https://github.com/homarr-labs/dashboard-icons/actions/runs/46432087339)

The table shows ranges across two rounds per replica count. The latency columns use successful responses. Browser includes the search API. Throughput includes queue drain time and timeouts have a 10-second request deadline. The light mix has one to five share responses per round at the tested rates, so its share p95 is descriptive.

| Cold share requests | Offered per second | Web replicas | Successful per second | Browser p95 (ms) | Share p95 (ms) | Errors / offered | Peak total PSS (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2% | 4 | 1 | 4.0 | 87–117 | 646–1,031 | 0/96 | 590–1,222 |
| 2% | 4 | 3 | 4.0 | 95–99 | 696–712 | 0/96 | 1,256–1,813 |
| 2% | 10 | 1 | 10.0 | 43–97 | 750–1,371 | 0/240 | 647–800 |
| 2% | 10 | 3 | 10.0 | 94–97 | 774–776 | 0/240 | 1,054–1,711 |
| 2% | 20 | 1 | 20.0 | 74–117 | 918–987 | 0/480 | 647–863 |
| 2% | 20 | 3 | 20.0 | 133–146 | 1,084–1,119 | 0/480 | 1,117–1,786 |
| 10% | 4 | 1 | 3.9–4.0 | 72–95 | 644–800 | 0/96 | 603–609 |
| 10% | 4 | 3 | 3.9–4.0 | 91–98 | 683–868 | 0/96 | 1,162–1,276 |
| 10% | 10 | 1 | 9.6 | 97–100 | 822–1,214 | 0/240 | 646–713 |
| 10% | 10 | 3 | 9.5–9.6 | 142–148 | 876–1,235 | 0/240 | 1,138–1,190 |
| 10% | 20 | 1 | 9.6–11.4 | 8,985–9,638 | 6,735–8,059 | 84/480 | 1,155–1,222 |
| 10% | 20 | 3 | 11.2–12.0 | 8,309–8,895 | 9,837–9,928 | 16/480 | 1,748–1,809 |

At 20 requests per second in the 2% mix, both configurations returned every response. One replica had a lower browser p95 and used less memory. The one-replica group used 51–61% of the logical CPU and the three-replica group used 61–69%. This rate was the top of the test for this mix.

At 10 requests per second in the 10% mix, both configurations returned every response. At 20 requests per second, both used the entire logical CPU. Three replicas timed out fewer requests and still had browser p95 above eight seconds. Their completed share requests also had a higher p95. Reducing uncached share work or adding CPU is a better next comparison for this workload than adding more replicas to the same CPU.

The 304 PocketBase read probes succeeded and their p95 across individual rounds ranged from 5.6 to 20.2 ms. At the heaviest setting, summed process RSS was 1,183–1,250 MiB for one replica and 1,896–1,950 MiB for three. Earlier overload raised the memory peak of some later rounds. The host had memory headroom, and the processes showed no sampled swap use. The run used CPU affinity and measured memory use without an enforced memory cap. Leave room for the OS and for application peaks when comparing these totals with a VPS plan.

Use one replica as the baseline to test for a single-CPU VPS. Measure the actual share-card miss rate and keep the production replica decision tied to those observations and the required availability. The two share-card percentages are stress mixes. Neither represents measured production traffic.
