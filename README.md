# Sono-Server

Sono-Server is an Express based Sonolus server. The existing backend and its
standalone deployment remain in place; its web interface is a static SvelteKit
application built under `web/` and served by the same Express process.

## Structure

```text
server/
  index.js, config.js, install.js, frontend-lifecycle.js
  console/, plugins/                 # Existing backend commands and plugins
  uploads/, engines_pool/, levels_pool/, banner_pool/
  source/, pack/, temp_extracted/     # Existing generated server resources
  web/                                # SvelteKit 2, Svelte 5, TypeScript, Tailwind 4
    src/routes/(site)/_site/           # Blank personal-site route group
    src/routes/(sonolus)/_sonolus/     # Blank Sonolus-site route group
    src/lib/api/, server/, types/      # Small configurable API foundation
    build/                            # adapter-static output, generated/ignored
  web-legacy/                         # Preserved official Vue client source
  docs/sonolus-frontend-contracts.md
  deploy/Caddyfile.example
```

`web/` uses SvelteKit with `adapter-static`, Tailwind CSS 4's Vite plugin, and a
generated `200.html` client fallback. The two route groups are intentionally
blank. Hostname selection supports `nexint.ca`, `www.nexint.ca`, and
`sono.nexint.ca`; override the `PUBLIC_*_HOSTS` environment variables to change
these. Because the frontend is static, public `PUBLIC_*` values are included at
build time; rebuild after changing them. Set `PUBLIC_SONO_SERVER_URL` to an
absolute backend URL when the website and Sono-Server use different hosts, or
leave it root-relative when the backend is served at the same origin. Local
development on localhost, 127.0.0.1, and ::1 works without DNS;
`PUBLIC_LOCAL_SITE=personal` or `sonolus` selects the local shell. No website
content, Sonolus UI, navigation, branding, or deep-link controls are included.

The previous official Vue client source is retained under `web-legacy/` for
reference. `SonolusSpaShare` serves the generated SvelteKit shell for the
existing Sonolus share collections. Exact route and link contracts are in
[docs/sonolus-frontend-contracts.md](docs/sonolus-frontend-contracts.md).

## Install and run

Requirements: Node.js 22.17 or newer and npm. Install the backend and frontend
dependencies once:

```sh
npm ci
npm run install:web
```

The normal setup and launch wizard prepares the frontend when you select **Run
the Sonolus Server**. The standalone launcher does the same preparation before
starting the backend:

```sh
node install.js
# or
npm run setup
# or
npm start
# or
node start.js
```

The launcher validates `web/`, runs `npm ci` only when required packages are
missing, builds SvelteKit, then launches `index.js` with inherited stdio. To
start only the backend directly, use:

```sh
node index.js
```

Build the static frontend manually before directly starting the backend:

```sh
npm run build-web
npm start
```

If a required artifact is missing, the backend exits with instructions to run
`npm run build-web` or launch through `node install.js`.

Develop the frontend and backend independently in separate terminals:

```sh
npm run dev-web       # Vite on http://127.0.0.1:5173
npm run dev-backend   # Existing Express backend
```

Vite needs no backend build or DNS. `npm run dev-server` retains the previous
pack-then-server behavior. `web/.env.example` lists the supported backend URL
and hostname settings.

## Scripts

Existing root scripts are retained. Frontend and launcher commands are:

| Command | Purpose |
| --- | --- |
| `npm run install:web` | Install locked SvelteKit dependencies |
| `npm run dev-web` | Run the SvelteKit/Vite development server |
| `npm run build-web` | Build the static SvelteKit frontend |
| `npm run check-web` | Run Svelte and TypeScript checks |
| `npm run test:web` | Test lifecycle, API client, and hostname routing |
| `npm run dev-backend` | Start Express directly |
| `npm start` | Existing direct backend start |
| `npm run setup` | Open the normal install wizard |

## Express routing and `baseUrl`

`config.js` `baseUrl` still requires a leading and trailing slash. With `/`,
Sonolus protocol routes, SPA/share links, and static assets keep their current
root paths. With `/server/`, the SvelteKit assets and client router are built
with `/server` as their base, while the backend keeps the existing unprefixed
Sonolus protocol alias. `/health` remains outside `baseUrl`.

Express handles health and mounts the `@sonolus/express` router at root and under
the configured prefix before any frontend route. Unknown Sonolus protocol paths
receive an API 404 and cannot fall into the HTML shell. `SonolusSpaShare` handles
the existing collection/item paths after protocol routes. Express then serves
SvelteKit static assets and its `200.html` fallback under `baseUrl`. Native
clients continue reaching the configured public backend endpoint; the website
does not proxy or replace the protocol server.

For the existing `sono.nexint.ca` deployment, build with its current `config.js`
settings and keep the existing port and reverse proxy pointed at Express. No new
web process, API service, DNS change, or merge with `nexint.ca`, `api.nexint.org`,
`files.nexint.ca`, or `cdn.nexint.ca` is needed. The optional
[Caddy example](deploy/Caddyfile.example) preserves paths and proxies to that
single Sono-Server process. If TLS terminates at a proxy, retain the existing
`config.js` `https` setting so Sonolus source URLs advertise the public scheme.

## Verification

Run `npm run check-web`, `npm run test:web`, and `npm run build-web` for frontend
checks, lifecycle/API/routing tests, and the static production build. Backend
smoke checks use isolated empty-pool fixtures so existing engine, level, and
upload pools remain untouched. Real asset processing, SCP/ZIP conversion,
native-client playback, and live production deployment require their own runtime
data and are not implied by those smoke checks.
