# Dashboard Icons MCP Server

Connect AI assistants to [dashboardicons.com](https://dashboardicons.com) via the Model Context Protocol (MCP).

## Endpoint

```
https://dashboardicons.com/api/mcp
```

Local development:

```
http://localhost:3005/api/mcp
```

## ChatGPT

Open the [Dashboard Icons plugin in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6adb7403f24881918e4a466aaafac771) to add it to your conversations. On dashboardicons.com, **Use with AI** opens the setup panel with this link and guides for other MCP clients.

The ChatGPT plugin uses `https://dashboardicons.com/api/mcp/public` without authentication. It exposes six read-only icon tools; account and submission tools remain on `/api/mcp`. See [OpenAI release and qualification](OPENAI-MARKETPLACE.md) for release details.

## Raycast

The community [Dashboard Icons extension for Raycast](https://github.com/macx/raycast-dashboard-icons) searches the public MCP endpoint without an account or API key. Install it from the [Raycast Store](https://www.raycast.com/macx/dashboard-icons).

## Claude Code

```bash
claude mcp add --transport http dashboard-icons https://dashboardicons.com/api/mcp
```

## Codex

```bash
codex mcp add dashboard-icons --url https://dashboardicons.com/api/mcp
```

This writes the server to `~/.codex/config.toml`, shared by the Codex CLI and app.

## Hermes Agent

Add to `~/.hermes/config.yaml`, then restart Hermes:

```yaml
mcp_servers:
  dashboard-icons:
    url: "https://dashboardicons.com/api/mcp"
```

## OpenClaw

Run these with the gateway stopped, then start it again:

```bash
openclaw mcp add dashboard-icons --url https://dashboardicons.com/api/mcp --transport streamable-http
openclaw mcp doctor dashboard-icons --probe
```

## VS Code

`.vscode/mcp.json`:

```json
{
  "servers": {
    "dashboard-icons": {
      "type": "http",
      "url": "https://dashboardicons.com/api/mcp"
    }
  }
}
```

## Cursor configuration

```json
{
  "mcpServers": {
    "dashboard-icons": {
      "url": "https://dashboardicons.com/api/mcp"
    }
  }
}
```

### Stdio-only clients

Use [mcp-remote](https://www.npmjs.com/package/mcp-remote):

```json
{
  "mcpServers": {
    "dashboard-icons": {
      "command": "npx",
      "args": ["-y", "mcp-remote@0.15.1", "https://dashboardicons.com/api/mcp"]
    }
  }
}
```

## Tools

The six public tools read from one catalog: dashboardicons.com icons (`native`) plus the selfh.st (`selfhst`), LobeHub (`lobehub`) and Simple Icons (`simpleicons`) catalogs. Native icons win ties. All public tools are read-only and return `structuredContent` (matching their `outputSchema`) plus the same data as compact JSON text. When an external source cannot be loaded, results carry `degraded_sources`. Three account tools are also registered, for nine application tools total; the analytics SDK adds `get_more_tools`.

Typical flow: `match_icons` for a list of services (or `search_icons` for one vague name), then `get_icon` for every URL and the license, or `get_icon_svg` for inline SVG markup.

### `match_icons`

Best icon for each of up to 50 service names in one call. Names, slugs and aliases match ignoring case, spaces and punctuation (`Pi-hole` = `pihole`); otherwise it falls back to fuzzy search, then to typo distance.

| Parameter  | Type     | Default     | Max                 |
| ---------- | -------- | ----------- | ------------------- |
| `services` | string[] | required    | 50 items, 100 chars |
| `sources`  | source[] | all sources |                     |

Returns `matches: [{ service, best, alternatives }]`; `best` is `null` when nothing matched.

### `search_icons`

Fuzzy search by name, alias or category.

| Parameter  | Type     | Default     | Max       |
| ---------- | -------- | ----------- | --------- |
| `query`    | string   | required    | 100 chars |
| `sources`  | source[] | all sources |           |
| `category` | string   | optional    | 50 chars  |
| `limit`    | number   | 10          | 50        |

### `get_icon`

Full details for one icon: CDN URLs for every available format (`svg`, `png`, `webp`) and theme (`default`, `light`, `dark`), aliases, categories, and license/attribution for external icons. Loose names resolve (`lm-studio` → `lmstudio`, reported as `resolved_from`). Unknown names return `found: false` with `did_you_mean`, not an error.

| Parameter | Type   | Default                         |
| --------- | ------ | ------------------------------- |
| `name`    | string | required (80 chars)             |
| `source`  | source | native, then the external order |

### `get_icon_svg`

Raw SVG markup for one icon; the text result is the markup itself. When no SVG exists, `reason` is `no_svg`, `no_variant` or `fetch_failed`.

| Parameter | Type                           | Default   |
| --------- | ------------------------------ | --------- |
| `name`    | string                         | required  |
| `source`  | source                         | optional  |
| `theme`   | `default` \| `light` \| `dark` | `default` |

### `browse_icons`

Page through icons without a query.

| Parameter  | Type                       | Default        | Max      |
| ---------- | -------------------------- | -------------- | -------- |
| `category` | string                     | optional       | 50 chars |
| `source`   | source                     | all sources    |          |
| `sort`     | `alphabetical` \| `newest` | `alphabetical` |          |
| `limit`    | number                     | 50             | 100      |
| `cursor`   | string (`next_cursor`)     | first page     |          |

### `list_categories`

Categories with icon counts, largest first. Optional `source`.

### Account tools

These act on your dashboardicons.com account. They are listed for every client; calling one without signing in returns HTTP `401` with a `WWW-Authenticate` challenge, which makes Claude Code, Cursor and VS Code open the sign-in page. Sign-in is documented in [MCP-AUTH.md](./MCP-AUTH.md). Each call re-checks the PocketBase session, so signing out everywhere or changing the password stops them immediately. An expired session returns a tool error asking to reconnect.

#### `submit_icon`

Submits a new Icon as the signed-in user. It becomes a pending community Submission in the normal review queue, with the same files and Variant metadata as the website's submit form. To resubmit your own rejected Submission, use the same slug and include the full set of files to keep.

| Parameter     | Type     | Default  | Max                                                                |
| ------------- | -------- | -------- | ------------------------------------------------------------------ |
| `name`        | string   | required | 80 chars, kebab-case slug (`my-app`)                               |
| `svg`         | string   | optional | 48 KiB inline Base SVG; supply `svg` or `png_url`, not both        |
| `png_url`     | string   | optional | Direct public URL of the Base PNG                                  |
| `variants`    | object   | optional | Well-known or Custom Variants (inline SVG or `{ "png_url": "…" }`) |
| `aliases`     | string[] | `[]`     | 20 items                                                           |
| `categories`  | enum[]   | `[]`     | the website's submission categories (`media`, `tools`…)            |
| `description` | string   | `""`     | 2000 chars                                                         |

For an existing Icon, use `propose_icon_update`. Duplicate-name errors give the target `name` and, for a community Icon, its `submission_id`. Submission pauses if the native catalog cannot be checked for duplicates. A successful call returns `id`, `status`, `url` (the public submission page) and `dashboard_url`.

Both write tools accept PNGs from direct HTTPS `.png` URLs on `upload.wikimedia.org`, `cdn.wikimg.net` and `raw.githubusercontent.com`. Pass one `png_url` for Base and, for example, `variants.custom.japanese: { "png_url": "…" }` for a localized Variant. URLs must not redirect or contain credentials, a query or a fragment. A signed-in call may import up to 8 PNGs and 16 MiB combined. Each PNG may be up to 5 MiB, 16,777,216 pixels in total and 16,383 pixels on either side. A Submission is written only after every file downloads and validates successfully. Local PNGs and other hosts still use the [website submission form](https://dashboardicons.com/submit). Inline SVGs cannot embed raster images.

#### `propose_icon_update`

The tool files one Update proposal for an existing published or pending/approved community Icon, for maintainer review rather than direct publication. Its success schema is the same as `submit_icon`: `id`, `name`, `status`, `url` (the proposal Submission page) and `dashboard_url`.

| Parameter         | Type     | Meaning                                                                                                                                                                                            |
| ----------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`            | string   | Required exact target slug, at most 80 chars; find published Icons with `search_icons`                                                                                                             |
| `submission_id`   | string   | Optional 15-character community Submission id; must match the target slug                                                                                                                          |
| `svg` / `png_url` | string   | Optional replacement Base as inline SVG or a supported PNG URL; omit both to preserve Base, which cannot be removed                                                                                |
| `variants`        | object   | Additions/replacements only, same shape as `submit_icon`: `light`, `dark`, `wordmark`, `wordmark_light`, `wordmark_dark`, `custom: { "4k": "<svg ...>...</svg>" }`                                 |
| `remove`          | object[] | Explicit `{ key, note? }` removals, e.g. `[{ "key": "custom:4k", "note": "Obsolete artwork" }]`; optional keys are `light`, `dark`, `wordmark`, `wordmark_light`, `wordmark_dark`, `custom:<name>` |
| `aliases`         | string[] | Final desired list, at most 20 items; omit to preserve, `[]` to clear                                                                                                                              |
| `categories`      | enum[]   | Final desired list using submission categories; omit to preserve, `[]` to clear                                                                                                                    |
| `description`     | string   | Reviewer explanation, at most 2000 chars                                                                                                                                                           |

Omitted Variants are preserved, unlike full-file-set rejected resubmissions in `submit_icon`. Each removal accepts an optional reviewer reason in `note`. List each removed key once, never Base, and do not also supply its SVG. Removal objects reject `file`, `destination` and `action`: the server resolves the actual existing file. Custom names follow the shared lowercase kebab-case rules (at most 32 chars, no well-known names). Every supplied SVG passes the same 48 KiB UTF-8 safety check as `submit_icon`, including rejection of embedded raster images. The existing verified-account route permits at most 512 KiB for the complete encoded JSON body, including escaping and MCP fields; unverified callers do not get the higher cap.

The tool loads the target through the shared update service as the signed-in user, pins the proposal to the target's current revision, preserves omitted alias/category lists, and files the delta through the same service as the website's Edit mode. `remove` is forwarded as `removeVariants: { key, note? }[]` (multipart `remove_variants`); the service is authoritative for Base, duplicate or conflicting removals, collisions and no-op rejection. Unknown targets, missing Variants and stale revisions (the target changed meanwhile: retry) return actionable errors and store nothing. After a maintainer rejects your proposal for an Icon, calling the tool again for the same Icon resubmits it in place and replaces the whole rejected proposal with the new call's changes. No privileged token or direct MCP `submissions.create` is involved.

#### `list_my_submissions`

Your submissions, newest first: `id`, `name`, `status` (`pending`, `approved`, `rejected`, `added_to_collection`), `admin_comment`, `created`, `updated`, `url`, plus `total`.

| Parameter | Type   | Default    | Max |
| --------- | ------ | ---------- | --- |
| `status`  | enum   | all states |     |
| `limit`   | number | 20         | 50  |

## Resources and prompts

- Resource template `dashboard-icons://icons/{name}` returns the icon's SVG (`image/svg+xml`), with name completion. Resources are read-only; proposed native Icon changes use the signed-in `propose_icon_update` tool.
- Prompt `icons_for_dashboard` (`services`, `dashboard`: `homarr` | `homepage` | `dashy` | `generic`) asks the model to call `match_icons` once and write a config snippet with the CDN URLs.

## Rate limits

| Scope                     | Limit                |
| ------------------------- | -------------------- |
| All MCP requests          | 60 per minute per IP |
| Tool calls (`tools/call`) | 30 per minute per IP |

When exceeded, the server returns HTTP `429` with a `Retry-After` header.

## Environment variables

| Variable                        | Description                                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `MCP_RATE_LIMIT_ENABLED`        | Set to `false` to disable rate limiting (local dev only)                                                  |
| `MCP_VERBOSE_LOGS`              | Set to `true` for verbose MCP handler logs                                                                |
| `MCP_WARM_CACHE`                | Set to `true` to preload metadata on server start                                                         |
| `DASHBOARD_ICONS_METADATA_PATH` | Local `metadata.json` path (development only; blocked in production)                                      |
| `NEXT_PUBLIC_POSTHOG_KEY`       | Enables PostHog MCP analytics using the existing project key                                              |
| `NEXT_PUBLIC_POSTHOG_HOST`      | Client-side PostHog ingestion host (e.g. `https://hog.homarr.dev`)                                        |
| `NEXT_PUBLIC_DISABLE_POSTHOG`   | Set to `true` to disable all PostHog capture                                                              |
| `MCP_OAUTH_SECRET`              | Enables sign-in and account tools; at least 32 bytes (`openssl rand -hex 48`). Set in production          |
| `MCP_OAUTH_REPLAY_SECRET`       | Distinct server-only secret (at least 32 bytes), identical on Next.js and PocketBase; required with OAuth |
| `PB_URL`                        | Shared server-reachable PocketBase origin with persistent replay storage                                  |
| `MCP_OAUTH_ISSUER`              | Public origin, e.g. `https://dashboardicons.com`. Set in production                                       |

Before enabling OAuth, deploy the replay migration and hook, apply migrations, and start PocketBase before Next.js. Upgrading from memory-only guards requires stopping old replicas and rotating `MCP_OAUTH_SECRET`. See [replay storage and rollout](./MCP-AUTH.md#replay-storage-and-rollout).

When enabled, the official `@posthog/mcp` SDK captures MCP lifecycle events, tool calls, latency, responses, and errors. Analytics are flushed after each serverless invocation.

## Scope

Native icons come from `metadata.json`; selfh.st, LobeHub and Simple Icons come from PocketBase. When PocketBase is unreachable, the tools still answer from native icons and report the missing sources in `degraded_sources`.
