# Dashboard Icons Web App

A web application to browse, search, and download icons from the
[Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) collection.

## Features

- Browse through a curated collection of beautiful dashboard icons
- Search icons by name, aliases, or categories
- View icon details including author, formats, and variants
- Download icons in different formats (SVG, PNG, WebP)
- Copy icon URLs directly to your clipboard
- Responsive design that works on mobile, tablet, and desktop
- Dark mode support
- **User authentication** - Sign in with email/password or GitHub OAuth
- **Submit icons** - Authenticated users can submit new icons to the collection
- **Admin dashboard** - Admins can approve, reject, and manage icon submissions
- **MCP server** - HTTP MCP endpoint for AI assistants to search icons, fetch metadata, and resolve CDN URLs

## Tech Stack

- **Next.js 16** - React framework with App Router
- **TypeScript v5** - Type-safe JavaScript
- **Tailwind CSS** - Utility-first CSS framework
- **Shadcn UI** - Reusable components built with Radix UI and Tailwind
- **PocketBase** - Backend for authentication and data storage
- **PostHog** - Product analytics and user tracking
- **MCP (Model Context Protocol)** - Streamable HTTP transport via `@modelcontextprotocol/server` for AI tool integrations

## Project Structure

```
src/
├── app/                      # Next.js App Router
│   ├── api/                  # API routes
│   │   ├── icons/            # Icon search API
│   │   └── mcp/              # MCP HTTP endpoint
│   ├── icons/                # Icons browsing and detail pages
│   │   ├── [icon]/           # Dynamic icon detail page
│   │   └── page.tsx          # Icons browse page
│   ├── globals.css           # Global styles
│   ├── layout.tsx            # Root layout
│   └── page.tsx              # Homepage
├── components/               # Shared components
├── lib/
│   ├── api.ts                # App-level icon API helpers
│   ├── icon-url.ts           # Icon URL resolution
│   └── icons/                # Icon service, search, validation, rate limiting
├── mcp/                      # MCP handler and tool registration
└── types/                    # TypeScript type definitions
```

## MCP Server

The app exposes a native-icons MCP server over HTTP at `/api/mcp`. AI clients can search the collection, fetch icon metadata, and resolve CDN URLs without scraping the website.
See [docs/MCP.md](./docs/MCP.md) for endpoints, client setup, tool schemas, environment variables, analytics, and rate limits.

## Native Icon file availability

Native Icon pages, image metadata and the image sitemap use the shared Variant resolver,
filtered by `src/lib/icons/native-icon-files.json`. This compact manifest records only
formats that exist in the repository, including Wordmarks and Custom variants. It checks
SVG markup, PNG signatures and WebP RIFF headers against each extension, allowing XML
prologs, comments, document type declarations and a BOM before SVG markup. Incompatible
assets are excluded, while valid formats of the same stem remain available. The generator warns with each skipped
path, its expected format and its detected type; it never converts or changes artwork.
This keeps missing or mislabeled files out of the page and sitemap without probing the
CDN at runtime.

After changing files in the repository's `svg/`, `png/` or `webp/` directories, run this
from `web/` and commit the updated manifest:

```bash
bun run generate:icon-files
```

The deployment workflow refreshes it before building the Docker image. The checked-in
manifest also supports local development and builds with only the `web/` directory.

## Development

### Prerequisites

- Node.js 22.22+
- Bun 1.3.14
- `unzip` (for the pinned PocketBase development download)

### Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   bun install --frozen-lockfile
   ```
   Download the PocketBase server for your platform:
   ```bash
   bun run backend:download
   ```
   The download uses the pinned version and verified release checksums from
   `backend/pocketbase-release.json`. Linux and macOS on AMD64 and ARM64 are supported.
3. Create a `.env` file with the following variables:
   ```
   GITHUB_TOKEN=your_github_token
   NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:8090
   ```
4. **Configure GitHub OAuth (Optional):**

   To enable GitHub OAuth login, you need to create a GitHub OAuth App and
   configure it in PocketBase:

   a. Create a GitHub OAuth App:
   - Go to GitHub Settings → Developer settings → OAuth Apps → New OAuth App
   - Set Application name: "Dashboard Icons" (or your preferred name)
   - Set Homepage URL: `http://localhost:3000` (for development)
   - Set Authorization callback URL: `http://localhost:8090/api/oauth2-redirect`
   - After creation, note the **Client ID** and generate a **Client Secret**

   b. Configure PocketBase OAuth:
   - Start PocketBase: `bun run backend:start`
   - Open PocketBase admin UI at `http://127.0.0.1:8090/_/`
   - Navigate to Settings → Auth providers
   - Enable GitHub provider and enter your Client ID and Client Secret
   - Save the settings

   c. For production deployment:
   - Update the Authorization callback URL to:
     `https://dashboardicons.com/pb/api/oauth2-redirect`
   - Configure the same OAuth settings in your production PocketBase instance

5. Start the development server:
   ```bash
   bun run dev
   ```

### Build

```bash
bun run build
```

Builds use Turborepo to restore `.next` output when source files and build settings
match. `bun run build --force` forces recompilation. Production Turbopack filesystem
caching is enabled, so changed-source builds can reuse `.next/cache` too.

CI builds AMD64 and ARM64 on native runners. Bun downloads on the runner and the Next.js/Turborepo
compiler cache mounts persist through GitHub Actions cache; Docker layers use a separate
cache per architecture. Generated assets and image digests pass between jobs as
short-lived artifacts. Public environment variables and the native metadata digest
invalidate compilation output; deployment revision labels do not.

To verify a build without publishing or deploying, run **Main CI** on a branch with
`build_only` enabled. Pull requests that change build inputs run it automatically.

### PocketBase deployment

The Docker image pins PocketBase by release tag and immutable multi-platform digest.
The startup script checks the server version against `backend/pocketbase-release.json`
and applies migrations before accepting backend requests. Hooks and migrations are
packaged in the image at `/pb/pb_hooks` and `/pb/pb_migrations`; persist only
`/pb/pb_data`, so old mounted files cannot mask newly deployed migrations.

`SERVICE_MODE=backend` starts only PocketBase on port 8090 with those checks.
`SERVICE_MODE=web` runs the stateless frontend against `PB_URL`.
The default `SERVICE_MODE=all` runs the combined deployment on port 8080.
Main CI publishes `ghcr.io/homarr-labs/dashboard-icons:latest`, but deploys both
services using the immutable digest returned by that build. Both services need a deployment after publishing an
image; updating only the frontend leaves the backend's code and migrations behind.
The application tag is independent of the PocketBase binary's pinned release.

Main CI serializes deployment runs, creates a verified PocketBase backup, deploys
the separate backend using the build digest, waits for Swarm convergence, verifies that every
packaged migration is recorded in `_migrations` and checks the proposal schema,
then deploys the frontend and waits for all replicas to run the same digest.
Both application configurations are preflighted before the backend update: the
frontend must target exactly three replicas and the backend exactly one.
Paused or rolled-back updates fail the workflow, even if Dokploy reports its deployment job done.
Configure the repository variables `DOKPLOY_POCKETBASE_APPLICATION_ID` and
`DOKPLOY_FRONTEND_APPLICATION_ID`
alongside the existing `DOKPLOY_URL`, `DOKPLOY_API_KEY`, and PocketBase admin secrets.
Production publication and deployment (including manual dispatch) are restricted
to `main`. The workflow's `verify_only` dispatch option performs read-only deployment/schema
inspection without building or deploying an image. It fails if any packaged
migration is missing, including migrations added after the proposal feature.
The deploy script requires `DEPLOY_IMAGE=ghcr.io/homarr-labs/dashboard-icons@sha256:…`
and `EXPECTED_REVISION` (the image's 40-character Git revision) for deployment;
`--frontend` selects the frontend application. `--inspect` never mutates Dokploy.
CI stamps the checked-out Git revision into the image's OCI revision label and
`MCP_SERVER_BUILD`. Rollout verification checks the service and every running task
against that build's immutable digest, which identifies the image content. The
expected revision is passed and logged for traceability, not independently read
from the running image: Swarm service/task inspection does not expose baked OCI
labels, and task labels are not image labels.

Main CI also checks the public `/icons` release marker and its linked JavaScript
and stylesheets on both production hostnames. Traefik currently prefers the
separately managed Brainzilla frontend and uses the Dokploy frontend as failover.
Update Brainzilla to the same immutable digest after Dokploy converges, then run
`EXPECTED_WEB_RELEASE=<release-id> node scripts/verify-web-release.mjs` from `web/`.
A healthy Swarm rollout alone does not update the public primary.

Dashboard publication runs `Add Icon to Collection`, followed by `Update Icons
and Resources`. When the resource workflow succeeds on `main`, Main CI builds
and pushes the updated image, verifies the backend, and deploys the frontend through
the Dokploy API at that exact digest. This completion trigger is
required because commits pushed by `GITHUB_TOKEN` do not trigger other push workflows.

After frontend convergence, `scripts/ping-indexnow.mjs` compares `metadata.json` at the
last successfully deployed commit with the current one, waits until the site serves the
new deployment, and posts the changed `/icons/<slug>` URLs to IndexNow (Bing and other
participating engines; Google keeps using the sitemap). The public IndexNow key is the file
name and content of `public/<key>.txt`, served from the site root, and must match `KEY` in
the script. A failed ping marks its step as failed without failing the deployment.

If post-backend schema verification fails, the frontend rollout stops and the old
frontend remains active against the updated backend. Treat that deployment as
incomplete; the workflow emits an error annotation and recovery summary for operators.
Inspect the failing job and PocketBase startup logs, then prefer a forward fix and
rerun the verified deployment. If rollback is necessary, use the verified
pre-deployment backup with its matching previous image. A logical `migrate down`
requires duplicate proposal names to be resolved first because restoring the old
unique-name index is transactional; do not discard proposals to force a downgrade.

Operator checklist:

- Before rollout, pin PocketBase's node-local `dashboardicons_pb_data` volume to
  its current data node using `placementSwarm.Constraints: ["node.id==<current-node-id>"]`.
  Confirm the running task and volume are on that node; an identically named volume
  on another node is not the same database. CI refuses to roll out an unpinned backend.
  Production pinning is a separate operator operation, not performed by this script.
- Check both application IDs/API read access and preserve the previous image digest,
  revision, and verified backup name. Do not mount over packaged migrations or hooks.
- Keep migrations additive and compatible with the old frontend. Review the backend
  startup log, full `_migrations` check, and every frontend replica's digest before
  treating a deployment as complete. A webhook acknowledgement is not completion.
- On failure, stop frontend retries until backend state is understood. Prefer a
  forward fix; never automatically run `migrate down` or restore a backup while writes
  continue. A required restore needs a maintenance window, the matching old image,
  and an explicit decision about writes since the backup. Recheck schema, health,
  and all replica images after recovery. Swarm image rollback does not undo migrations.

When updating PocketBase, update the Docker image tag/digest and the version/checksums
in `backend/pocketbase-release.json` together. The JavaScript SDK version is independent
of the server version.

## Third-party sources: selfh.st

Dashboard Icons can display external icon metadata from
[selfh.st/icons](https://selfh.st/icons/) without copying icon files into the
native collection. The `external_icons` PocketBase collection stores slugs,
names, categories, available formats, variant metadata, jsDelivr URL templates,
and license attribution.

External icon files stay on jsDelivr using this pattern:

```txt
https://cdn.jsdelivr.net/gh/selfhst/icons/<format>/<slug>.<format>
```

The imported records are public-read only. PocketBase rules are `listRule: ""`
and `viewRule: ""`, while create/update/delete are superuser-only. Every
external icon card and detail page must display
`Icons by selfh.st/icons (CC BY 4.0)`.

If the collection does not exist yet, import
`data/sources/selfhst/external_icons.collection.json` in the PocketBase admin UI
under Collections before running the importer. The JSON defines the
`external_icons` fields, public list/view rules, disabled public writes, and the
unique `(source, slug)` index.

To refresh local metadata and import it into PocketBase:

```bash
mkdir -p data/sources/selfhst
curl -fsSL https://raw.githubusercontent.com/selfhst/icons/main/index.json -o data/sources/selfhst/index.json
curl -fsSL https://raw.githubusercontent.com/selfhst/icons/main/index-consolidated.json -o data/sources/selfhst/index-consolidated.json
curl -fsSL https://raw.githubusercontent.com/selfhst/icons/main/tags.json -o data/sources/selfhst/tags.json

PB_ADMIN=admin@example.com PB_ADMIN_PASS=your-password \
NEXT_PUBLIC_POCKETBASE_URL=http://127.0.0.1:8090 \
bun run scripts/import-selfhst.ts
```

## Third-party source: Simple Icons

The external catalogue also includes unique brands from
[Simple Icons](https://simpleicons.org/). A weekly Monday sync resolves the
latest published npm release, imports its version-pinned metadata, and skips
slugs already owned by Dashboard Icons or another external source.

Every imported record preserves the official slug, brand color, source,
guidelines, per-icon license metadata, and all searchable alias classes. The
detail page lists SVG and PNG cards side by side for the brand-color, black
(light-mode), and white (dark-mode) variants. SVGs remain hosted by the official
colorable CDN:

```txt
https://cdn.simpleicons.org/<slug>/<brand-color>
```

PNG downloads are generated on demand as transparent 640 x 640 images from the
corresponding official SVG. Browse and main detail previews follow the website
theme directly, using black in light mode and white in dark mode. The source
details page links back to the original brand source and guidelines and feeds
the colored SVG into the existing customizer. The Simple Icons collection is
released under CC0-1.0, but brand
names and marks remain subject to their owners' licenses, trademarks, and usage
guidelines. See the [Simple Icons disclaimer](https://github.com/simple-icons/simple-icons/blob/develop/DISCLAIMER.md).

To run the pinned importer locally after downloading the published metadata:

```bash
PB_ADMIN=admin@example.com PB_ADMIN_PASS=your-password \
PB_URL=http://127.0.0.1:8090 SIMPLE_ICONS_VERSION=16.28.0 \
bun run scripts/import-simple-icons.ts
```

### Deployment

Pull and run the published image:

```bash
docker pull ghcr.io/homarr-labs/dashboard-icons:latest
docker run -d --name dashboard-icons --restart unless-stopped \
  -p 8080:8080 -v dashboard-icons-data:/pb/pb_data \
  ghcr.io/homarr-labs/dashboard-icons:latest
```

Or run `docker compose pull && docker compose up -d` from `web/`. Set
`PB_DATA_VOLUME` to an existing Docker volume name when migrating data, such as
`dashboardicons_pb_data` in Dokploy. The Compose service always checks GHCR for
the latest published image. For automatic deployment of the separate Dokploy
applications, configure the backend application ID and credentials described
above, plus the frontend's `DOKPLOY_DEPLOY_HOOK_URL` secret.

To build locally instead, run `docker build --pull -t dashboard-icons:local web`
from the repository root.

One image runs Next.js, PocketBase, and Caddy as an unprivileged user.
PocketBase is pinned to the release in `backend/pocketbase-release.json` using an
immutable image digest in the Dockerfile. We copy its binary
into the combined image and use our entrypoint to supervise all three processes.
Caddy exposes port **8080**; Next.js (3000) and PocketBase (8090) listen only on
container loopback. Use your existing HTTPS reverse proxy in front of port 8080.

For opt-in edge caching at dashboardicons.com, see the [Cloudflare public cache policy](docs/CLOUDFLARE-CACHE.md).

- Website: `http://localhost:8080`
- Icon API: `http://localhost:8080/api/icons/search`
- MCP: `http://localhost:8080/api/mcp`
- PocketBase API: `http://localhost:8080/pb/api/health`
- PocketBase admin: `http://localhost:8080/pb/_/`

`pb_hooks` and `pb_migrations` ship inside the image. Migrations run before the
frontend starts. Only `/pb/pb_data` needs a persistent volume; it contains the
database and uploaded files. Do not mount an empty volume over `/pb/pb_hooks` or
`/pb/pb_migrations`, which would hide the bundled code. Custom hooks can be
bind-mounted read-only at `/pb/pb_hooks` if required, but any such mount replaces
that entire directory. Copy all bundled hooks, including
`submission_update_email.pb.js`, into your custom directory before adding your own.

Create the initial PocketBase superuser interactively:

```bash
docker exec -it dashboard-icons bash -c '
  read -rp "Email: " email
  read -rsp "Password: " password; echo
  /pb/pocketbase superuser create "$email" "$password" --dir=/pb/pb_data
'
```

When using Compose, run the same interactive command via the service name from `web/`:

```bash
docker compose exec dashboard-icons bash -c '
  read -rp "Email: " email
  read -rsp "Password: " password; echo
  /pb/pocketbase superuser create "$email" "$password" --dir=/pb/pb_data
'
```

For existing data, stop the old PocketBase instance and back up its complete
`pb_data` directory before copying it to the new volume. Never run two instances
against the same SQLite files. Bind-mounted data must be writable by UID/GID
**1001:1001**. Keep a backup made before migration when upgrading PocketBase;
downgrading the binary does not undo database migrations.

The public PocketBase URL defaults to `/pb`, so the same image works on any
hostname. Set PocketBase's application URL to your public `/pb` URL and update
OAuth callback URLs to `https://your-host/pb/api/oauth2-redirect`. Configure SMTP
and OAuth providers in PocketBase as usual; the image does not embed credentials.

`NEXT_PUBLIC_POCKETBASE_URL` and the `NEXT_PUBLIC_POSTHOG_*` values are Docker
**build arguments**, because Next.js embeds them in browser assets. Analytics is
disabled by default. The published image uses the values configured in its
GitHub Actions workflow; build a custom image after changing them. `PB_URL` is
the server-only runtime address and defaults to
`http://127.0.0.1:8090`; keep that default for the bundled backend. An optional
runtime `GITHUB_TOKEN` enables authenticated GitHub API calls. A build-time token
can be supplied with BuildKit's `--secret id=github_token,env=GITHUB_TOKEN`.
Set runtime `MCP_OAUTH_SECRET` (at least 32 bytes, e.g. `openssl rand -hex 48`)
and `MCP_OAUTH_ISSUER` (your public origin, e.g. `https://dashboardicons.com`) to
enable MCP sign-in and the account tools; see [docs/MCP-AUTH.md](docs/MCP-AUTH.md).

To enable `/contact`, create a [Managed Cloudflare Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/)
for the frontend hostnames with pre-clearance disabled. Set `TURNSTILE_SITE_KEY`,
`TURNSTILE_SECRET_KEY`, and `CONTACT_EMAIL` in the frontend runtime environment
on Brainzilla and in Dokploy. Do not put these in build arguments. The default accepted
hostnames are `dashboardicons.com` and `www.dashboardicons.com`. For a self-hosted
instance, set `TURNSTILE_HOSTNAME` to its exact public hostname, without a scheme
or port. Only the reveal button uses the widget. After deployment, verify a
successful reveal on both hosts and check that other pages do not load Turnstile.

The build uses an isolated, empty PocketBase database and never copies local
`pb_data` or `.env` files. Native metadata and CDN icon files still come from the
upstream Dashboard Icons repository; external catalogues must be imported into
PocketBase using the scripts above. Icon detail pages are rendered on first
request instead of fetching every icon author during the image build. The icon
browser directory also renders on request, using its existing 15-minute data
cache, so compilation does not depend on a live catalogue download.

The healthcheck verifies both services through Caddy. The entrypoint stops all
services if one exits, and forwards shutdown signals so SQLite can close cleanly.
With a restart policy, a crashed service restarts the whole container.

Large native and external catalogues use a process-local 15-minute cache with
concurrent refresh deduplication, avoiding Next.js's 2 MB data-cache entry limit.
Restarting the container clears these caches. Smaller tagged caches for community
moderation still use Next.js on-demand invalidation.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.
