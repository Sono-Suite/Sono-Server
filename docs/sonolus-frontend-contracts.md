# Sonolus frontend compatibility contracts

This records the existing backend contracts and the preserved Vue client source
in `web-legacy/`. New frontend behavior remains unimplemented.

## Router and share integration

`index.js` imports `Sonolus` and `SonolusSpaShare` from `@sonolus/express`.
Startup generates `source/` from uploads and asset pools through `decompiler.js`,
runs `npx sonolus-pack`, and loads `pack/` through `sonolus.load()`.
The protocol router is mounted at `/` and, for non-root `baseUrl`, additionally
at `baseUrl` minus its trailing slash. Neither mount is changed by the scaffold.

The backend health route `/health` is registered before protocol/share routers.
Before protocol handling, `sonolus.address` is assigned the configured HTTP(S)
scheme plus the request Host and configured base path. Item `source` values thus
refer to the reachable public backend, not its binding address. This existing
shared mutable address behavior is unchanged. Reverse proxies must preserve Host
and the configured path; `https` must match the public advertised scheme.

The legacy backend installed missing Vue dependencies, generated translations,
and rebuilt `web/` on every startup. That source is now retained under
`web-legacy/`; it is no longer part of the runtime. The current frontend is built
under `web/` with the configured `baseUrl` and static `200.html` fallback. The
backend mounts `SonolusSpaShare` over that build after both protocol router
mounts, then serves the generated SPA fallback last.

Inspection of installed `@sonolus/express` 7.5.x's `dist/sonolus/shares/spa.js`
shows that the share router serves static files, then serves `index.html` for
`/<item collection>/:any` (including levels, engines, skins, backgrounds,
effects, particles, posts, playlists, replays, rooms). Its final fallback serves
the same HTML with status 404. It does not create redirects, Open Graph metadata,
or native-app links. Legacy Vue routes rendered the share destinations. The
SvelteKit static fallback preserves share URL resolution and hands the same path
to a blank client route entry so a future frontend can implement its page.

## URL and resource handling

- `web/src/hooks.ts` maps the request host to the blank `/_site` or `/_sonolus`
  route group while preserving the public path and query. It includes
  `kit.paths.base` on the internal reroute so the same logic works under
  `/server/`. Localhost uses `PUBLIC_LOCAL_SITE`; host lists and this local
  choice are public build-time settings for the static output.
- `web-legacy/vite.config.ts` read config.js. The current
  `web/svelte.config.js` reads the same `baseUrl` as `kit.paths.base`; a changed
  value requires a fresh `npm run build-web`. The installer rebuilds before
  launching; direct runtime starts never rebuild.
- `web-legacy/src/router.ts` used `createWebHistory(import.meta.env.BASE_URL)`. Share
  paths are `/<collection>/:name` relative to this base, with collection names
  `levels`, `engines`, `skins`, `backgrounds`, `effects`, and `particles` enabled
  in the current client. Info, list, search, and jump pages are also Vue routes.
- `web-legacy/src/client.ts` fetched `${BASE_URL}sonolus${options.url}?${params}`.
  For example, base `/server/` plus `/info` becomes `/server/sonolus/info`.
  Query values include localization/configuration and supplied search options.
  POST JSON and multipart uploads use the same prefix. Existing auth helpers
  send `Sonolus-Session` and upload calls send `Sonolus-Upload-Key`; the scaffold
  adds no authentication functionality.
- Protocol resources from `sonolus.load()` use `/sonolus/repository/<hash>`.
  Legacy banner/thumbnail components prepended BASE_URL to root-relative resource
  URLs, removing one leading slash; absolute external URLs are left intact.
  With `/server/`, these assets load at `/server/sonolus/repository/<hash>`.
  A future custom renderer must apply the reachable backend base to backend
  resource paths, not the hostname-specific website's internal route prefix.

## Open in Sonolus and deep links

`web-legacy/src/components/OpenInSonolus.ts` returned:

```ts
`https://open.sonolus.com/${window.location.host}${import.meta.env.BASE_URL}${fullPath.slice(1)}`
```

`OpenInSonolus.vue` used the Vue `route.fullPath`, unless an explicit
`url` prop is supplied, and opens the URL in a new tab. `window.location.host`
includes any port. `fullPath` is base-relative and retains query/fragment data;
the helper removes only its first leading slash. It does not add `/sonolus`
to the application handoff path and does not separately encode the whole URL.

Illustratively, a legacy route `/levels/example?localization=en` with public
backend base `/server/` on sono.nexint.ca produces
`https://open.sonolus.com/sono.nexint.ca/server/levels/example?localization=en`.
The legacy root produces the server address handoff ending in `/server/`.
This targets the public backend/share namespace. A future personal or Sonolus
website must use the configured public backend host and base path, rather than
blindly using its own page host/path or the private internal service URL.
Maintain URL encoding for item identifiers and query parameters when composing
future links. Internal `/_site` and `/_sonolus` prefixes must never enter handoff
links. Do not point native clients at the SvelteKit shell.

`web-legacy/src/auth.ts` also contains an external-login URL ending in
`<BASE_URL>sonolus/web/authenticate/<hash>`. This does not establish that such a
route is supported by this backend: index.js installs no custom web-auth router.
It is legacy source to inspect if authentication is ever requested, not an
endpoint or flow implemented by this scaffold.

## Replacing the legacy client later

Keep public `/server/sonolus/*` endpoints and repository paths, reachable item
`source` URLs, backend address handoffs, and old `/<base>/<collection>/:name`
share URLs operational when introducing a custom renderer. Existing root-mode
installations continue to use `/` until their operator explicitly changes
baseUrl/proxy routing. Moving public share paths requires explicit aliases or
redirects; hostname-aware SvelteKit routing alone does not provide them.

The SPA base and protocol base remain coupled by config.js. Express still mounts
the protocol router before `SonolusSpaShare`, retains the `/sonolus/*` protocol
alias, and serves static files/fallback within `baseUrl`. The new SvelteKit
catch-all shells keep legacy collection item URLs addressable, but do not render
the old browser features or generate app links. Implement the UI and
Open in Sonolus controls later while keeping the recorded public URLs and
repository/source paths intact.
