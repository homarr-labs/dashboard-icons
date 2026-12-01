# Measure the public Cloudflare cache

Run the read-only report before and after a cache or rendering change. It uses Node.js 22 or later and Cloudflare's GraphQL Analytics API. Supply the site's zone ID in `CLOUDFLARE_ZONE_ID` and a token scoped to that zone with **Zone Analytics Read** in `CLOUDFLARE_API_TOKEN`. The report reads traffic for dashboardicons.com and www.dashboardicons.com.

```sh
node scripts/report-cloudflare-cache.mjs
node scripts/report-cloudflare-cache.mjs 2026-11-29
```

The default window is the previous complete UTC day. Use the same weekdays and a comparable deployment when comparing changes. To investigate a change in traffic mix, compare each route family's results separately.

| Output | Interpretation |
| --- | --- |
| `requests`, `edgeBytes` | Requests and bytes served to visitors, including bots. Workers subrequests and other internal requests are excluded. |
| `cacheStatuses` | Cloudflare's distribution of cache statuses. Divide `hit` by `requests` for the explicit hit rate. Revalidations have their own status. |
| `hitBytes` | Bytes sent on explicit cache hits. |
| `originResponses`, `origin2xx` | Requests for which Cloudflare recorded a nonzero HTTP status from the origin, and the subset with a successful status. This counts responses, so an origin connection failure can be absent. |
| `hitsOn4xxOr5xx` | Cached client or server error responses served as hits. An increase can reveal outdated negative caching. |

`all` covers both hosts. The other rows cover selected paths, including both search representations and all URLs under `/icons/` and `/og/`. Within `iconPages`, `singleSegmentIcons` covers one nonempty segment under `/icons/` and excludes the reserved `directory` and `external` segments. `directoryPages` covers one nonempty segment under `/icons/directory/`. These groups match the cache rule's path scope and include every response status and request variant on those paths.

Query strings, identities and individual paths are never returned. Cloudflare's adaptive dataset may estimate counts. The report exits with an error if Cloudflare rejects a query or the group limit could truncate results. [Cloudflare Analytics documentation](https://developers.cloudflare.com/analytics/graphql-api/migration-guides/graphql-api-analytics/)
