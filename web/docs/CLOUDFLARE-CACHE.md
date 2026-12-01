# Cloudflare cache for public catalog endpoints

The [rule definitions](../docker/cloudflare-cache-rules.json) are opt-in for `dashboardicons.com`. They cover `/api/icons/search`, `/api/icons/search/compact-v1`, `/api/submissions/catalog` and the shipped social image `/og-image.png`. The first rule bypasses cache for these exact paths. The second makes a canonical HTTPS GET eligible when it has no query, cookies, authorization, Next.js router headers or other excluded request headers. Keep them in that order. [Rule priority](https://developers.cloudflare.com/cache/how-to/cache-rules/order/)

The eligible rule uses the default cache key and follows the origin's cache headers for both Cloudflare and browsers. The edge skips responses without cache directives. Origin Cache Control on Free honors `private` and `no-store` and bypasses responses that set cookies. The [response rule](../docker/cloudflare-cache-response-rule.json) adds `no-store` to responses other than `200` or `304`, including a missing social PNG that might otherwise inherit the generic image cache header. The search catalog sends `no-store` on stale snapshots. The submission catalog serves stale names with `no-store` and responds with `503` and `no-store` when it has no snapshot. [Cache settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/) · [Origin Cache Control](https://developers.cloudflare.com/cache/concepts/cache-control/) · [Responses with Set-Cookie](https://developers.cloudflare.com/cache/concepts/cache-behavior/#interaction-of-set-cookie-response-header-with-cache) · [Cache Response Rules](https://developers.cloudflare.com/cache/how-to/cache-response-rules/)

HTML, MCP, OAuth and private app routes are outside this policy. Next.js HTML advertises router-specific `Vary` headers, and some observed HTML 404s carry shared-cache directives. Cloudflare's default cache behavior ignores most `Vary` values. Per-icon social images have a separate opt-in policy below. [Cloudflare Vary behavior](https://developers.cloudflare.com/cache/concepts/cache-control/#other)

## Install

1. Use a Cloudflare-proxied DNS record and a zone role with permission to manage Cache Rules and Cache Response Rules. API installation requires authorized cache permissions, the zone ID and the entry-point ruleset IDs for `http_request_cache_settings` and `http_response_cache_settings`. The Free plan allows 10 rules per phase. The catalog and static image policy uses two request slots and one response slot. The optional per-icon policy uses two more request slots and one more response slot. Count existing rules and any HTML policy against the same budget. [Cache Rule availability](https://developers.cloudflare.com/cache/how-to/cache-rules/#availability) · [Cache Response Rule availability](https://developers.cloudflare.com/cache/how-to/cache-response-rules/#availability) · [API prerequisites](https://developers.cloudflare.com/cache/how-to/cache-rules/create-api/#required-api-token-permissions)
2. Review the zone's existing Cache Rules, Page Rules, URL and response rewrites, and Workers. Resolve any overlap that would rewrite request or response headers, alter the default cache key, impose a TTL or cache an excluded variant. An administrator can use the [Rules simulator](https://developers.cloudflare.com/rules/simulator/) to see what applies to the sample requests below.
3. Append the two request rules in file order and the response rule in its own phase. In the dashboard, use each object's expression and settings and place each rule last as you create it. For an existing ruleset, use a separate `POST /zones/{zone_id}/rulesets/{ruleset_id}/rules` for each object. Use `?dry_run=true` first to validate the expressions, settings and plan permissions without publishing. If a phase has no entry point yet, create it through the dashboard. The JSON sets all three rules disabled, and existing rules remain in place. [Append a rule](https://developers.cloudflare.com/ruleset-engine/rulesets-api/add-rule/) · [Validate before deployment](https://developers.cloudflare.com/ruleset-engine/rulesets-api/dry-run/)
4. Enable the response guard and request bypass before eligibility. Verify that the deployed origin includes [#3045](https://github.com/homarr-labs/dashboard-icons/pull/3045) and [#3046](https://github.com/homarr-labs/dashboard-icons/pull/3046) and returns compact JSON, a validator and positive cache directives for fresh snapshots. On staging, check that degraded snapshots return `no-store` without a validator. If the compact endpoint was reachable under an older edge policy, purge any cached 404 for that URL with the zone owner's authorization or wait out its previous TTL with the bypass active. Then enable eligibility and verify public behavior. To roll back, disable eligibility first and leave bypass active until old entries are gone.

## Optional per-icon social image policy

Deploy [#3048](https://github.com/homarr-labs/dashboard-icons/pull/3048) before enabling per-icon cache eligibility. Verify that successful native and external images return `200 image/png` with public cache directives and that missing or degraded images return `no-store` in both `Cache-Control` and `CDN-Cache-Control`.

1. Append the disabled [request rules](../docker/cloudflare-og-cache-rules.json) and [response rule](../docker/cloudflare-og-cache-response-rule.json) to their respective phases. Enable the bypass and response rules first. The response rule adds `no-store` to errors, redirects, and any `200` response that lacks the PNG content type.
2. Keep the bypass active while you verify the deployed origin. A response rule sees the origin response only when Cloudflare fetches it, so it cannot remove a previously cached 404. Have the zone owner authorize and purge the `dashboardicons.com/og/` prefix, or keep the bypass active until the previous entries expire. The prefix covers both URL forms and leaves the static `/og-image.png` path outside the purge. [Prefix purging](https://developers.cloudflare.com/cache/how-to/purge-cache/purge_by_prefix/)
3. Enable the eligible rule and repeat the probes. It covers clean anonymous requests for `/og/<icon>` and `/og/external/<source>/<slug>` from the existing three external sources. A single optional `.png` suffix remains eligible and keeps its own cache entry. Legacy redirects, unusual path shapes and request variants continue to bypass. To roll back, disable eligibility first and keep the bypass active if old entries may still exist.

## Verify over public HTTPS

Use GET and repeat on the same network, comparing the colo suffix of `CF-Ray`. A cold eligible request can show `MISS`, followed by `HIT` and an `Age` header. An already-warm URL can start at `HIT`. Use the same URL on both requests, since a cache-busting query selects bypass. Check the content type and origin directives alongside the cache status.

Repeat the probes on `www.dashboardicons.com`. These templates only affect the apex, and the application does not redirect `/api/` from `www`. Verify `www` independently for any existing rules that cache excluded requests or errors.

```sh
probe() {
  curl -sS -o /dev/null -D - -w 'ttfb_seconds: %{time_starttransfer}\n' "$@" |
    awk '
      tolower($0) ~ /^set-cookie:/ { print "Set-Cookie present"; next }
      tolower($0) ~ /^(http\/|cf-cache-status:|cf-ray:|age:|cache-control:|cdn-cache-control:|content-type:|vary:|ttfb_seconds:)/'
}

origin=https://dashboardicons.com
for path in /api/icons/search /api/icons/search/compact-v1 /api/submissions/catalog /og-image.png; do
  probe "$origin$path"
  probe "$origin$path"
done

probe "$origin/api/icons/search?_rsc=cache-probe"
probe "$origin/api/icons/search/compact-v1?cache-probe=1"
probe -H 'Cookie: cache-probe=1' "$origin/api/icons/search"
probe -H 'Authorization: Bearer cache-probe' "$origin/api/icons/search"
probe -H 'RSC: 1' "$origin/api/icons/search"
probe -H 'Accept: text/x-component' "$origin/api/icons/search"
probe -I "$origin/api/icons/search"
probe "$origin/dashboard"
```

The variant requests must stay outside the shared entry. Expect `DYNAMIC` or `BYPASS` with no cache `Age`. Verify outage behavior on a staging origin by taking the catalog upstream down and checking for `no-store` on cold errors and stale fallback responses. A previously cached healthy response can still be served during its origin-defined lifetime.

For per-icon cards, repeat GETs for a native and external image in both URL forms. Repeat a missing-card request to confirm the 404 never becomes a HIT. Check that a successful image with a cookie or query bypasses cache.

```sh
for path in /og/openai /og/openai.png /og/external/selfhst/immich /og/external/selfhst/immich.png /og/cache-probe-missing-icon.png; do
  probe "$origin$path"
  probe "$origin$path"
done
probe -H 'Cookie: cache-probe=1' "$origin/og/openai"
probe "$origin/og/openai.png?cache-probe=1"
```
