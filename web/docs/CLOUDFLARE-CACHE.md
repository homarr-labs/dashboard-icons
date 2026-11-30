# Cloudflare cache for public catalog endpoints

The [rule definitions](../docker/cloudflare-cache-rules.json) are opt-in for `dashboardicons.com`. They cover `/api/icons/search`, `/api/submissions/catalog` and the shipped social image `/og-image.png`. The first rule bypasses cache for those three paths. The second makes a canonical HTTPS GET eligible when it has no query, cookies, authorization, Next.js router headers or other excluded request headers. Keep them in that order. [Rule priority](https://developers.cloudflare.com/cache/how-to/cache-rules/order/)

The eligible rule uses the default cache key and follows the origin's cache headers for both Cloudflare and browsers. The edge skips responses without cache directives. Origin Cache Control on Free honors `private` and `no-store` and bypasses responses that set cookies. The [response rule](../docker/cloudflare-cache-response-rule.json) adds `no-store` to responses other than `200` or `304`, including a missing social PNG that might otherwise inherit the generic image cache header. The search catalog sends `no-store` on stale snapshots. The submission catalog serves stale names with `no-store` and responds with `503` and `no-store` when it has no snapshot. [Cache settings](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/) · [Origin Cache Control](https://developers.cloudflare.com/cache/concepts/cache-control/) · [Responses with Set-Cookie](https://developers.cloudflare.com/cache/concepts/cache-behavior/#interaction-of-set-cookie-response-header-with-cache) · [Cache Response Rules](https://developers.cloudflare.com/cache/how-to/cache-response-rules/)

HTML, per-icon OG images, MCP, OAuth and private app routes are outside this policy. Next.js HTML advertises router-specific `Vary` headers, and some observed HTML 404s carry shared-cache directives. Cloudflare's default cache behavior ignores most `Vary` values. Some deployed per-icon OG 404s have also been cached. Add the compact search endpoint or per-icon OG paths only after their origin releases are live and public successes, missing records and degraded upstream responses have been checked. Review HTML separately for its full-document and router representations and its origin failure behavior. [Cloudflare Vary behavior](https://developers.cloudflare.com/cache/concepts/cache-control/#other)

## Install

1. Deploy the origin changes and check both JSON routes. Use a Cloudflare-proxied DNS record and a zone role with permission to manage Cache Rules and Cache Response Rules. API installation requires authorized cache permissions, the zone ID and the entry-point ruleset IDs for `http_request_cache_settings` and `http_response_cache_settings`. The Free plan allows 10 rules per phase. This policy uses two request slots and one response slot. [Cache Rule availability](https://developers.cloudflare.com/cache/how-to/cache-rules/#availability) · [Cache Response Rule availability](https://developers.cloudflare.com/cache/how-to/cache-response-rules/#availability) · [API prerequisites](https://developers.cloudflare.com/cache/how-to/cache-rules/create-api/#required-api-token-permissions)
2. Review the zone's existing Cache Rules, Page Rules, URL and response rewrites, and Workers. Resolve any overlap that would rewrite request or response headers, alter the default cache key, impose a TTL or cache an excluded variant. An administrator can use the [Rules simulator](https://developers.cloudflare.com/rules/simulator/) to see what applies to the sample requests below.
3. Append the two request rules in file order and the response rule in its own phase. In the dashboard, use each object's expression and settings and place each rule last as you create it. For an existing ruleset, use a separate `POST /zones/{zone_id}/rulesets/{ruleset_id}/rules` for each object. Use `?dry_run=true` first to validate the expressions, settings and plan permissions without publishing. If a phase has no entry point yet, create it through the dashboard. The JSON sets all three rules disabled, and existing rules remain in place. [Append a rule](https://developers.cloudflare.com/ruleset-engine/rulesets-api/add-rule/) · [Validate before deployment](https://developers.cloudflare.com/ruleset-engine/rulesets-api/dry-run/)
4. Enable the bypass rule and the response rule before enabling the eligible rule. Verify the public behavior before treating the policy as live. To roll back, disable the eligible rule first, then disable the bypass and response rules to restore the prior policy.

## Verify over public HTTPS

Use GET and repeat on the same network, comparing the colo suffix of `CF-Ray`. A cold eligible request can show `MISS`, followed by `HIT` and an `Age` header. An already-warm URL can start at `HIT`. Use the same URL on both requests, since a cache-busting query selects bypass. Check the content type and origin directives alongside the cache status.

```sh
probe() {
  curl -sS -o /dev/null -D - -w 'ttfb_seconds: %{time_starttransfer}\n' "$@" |
    awk '
      tolower($0) ~ /^set-cookie:/ { print "Set-Cookie present"; next }
      tolower($0) ~ /^(http\/|cf-cache-status:|cf-ray:|age:|cache-control:|cdn-cache-control:|content-type:|vary:|ttfb_seconds:)/'
}

origin=https://dashboardicons.com
for path in /api/icons/search /api/submissions/catalog /og-image.png; do
  probe "$origin$path"
  probe "$origin$path"
done

probe "$origin/api/icons/search?_rsc=cache-probe"
probe -H 'Cookie: cache-probe=1' "$origin/api/icons/search"
probe -H 'Authorization: Bearer cache-probe' "$origin/api/icons/search"
probe -H 'RSC: 1' "$origin/api/icons/search"
probe -H 'Accept: text/x-component' "$origin/api/icons/search"
probe -I "$origin/api/icons/search"
probe "$origin/dashboard"
```

The variant requests must stay outside the shared entry. Expect `DYNAMIC` or `BYPASS` with no cache `Age`. Verify outage behavior on a staging origin by taking the catalog upstream down and checking for `no-store` on cold errors and stale fallback responses. A previously cached healthy response can still be served during its origin-defined lifetime.
