# Cloudflare Pages (App and Site Deployment)

## Overview

Two Cloudflare Pages projects serve the browser side:

| Project | Workspace | Address | Build output | Build secrets |
|---|---|---|---|---|
| `twiligent` | `frontend/` (the app) | `app.twiligent.ujjwal.fyi` | `frontend/dist` | The `VITE_*` values below |
| `twiligent-site` | `site/` (marketing site and docs) | `twiligent.ujjwal.fyi` | `site/dist` | None |

Most of this page describes the app. The site is covered in [The Public Site](#the-public-site-twiligent-site) below and in `docs/architecture/site/SITE.md`. Self-hosters only need the app project.

The React frontend is deployed to Cloudflare Pages. It is a static SPA - all routing is client-side (React Router), and the Cloudflare Pages `_redirects` file handles the SPA fallback.

## Build Configuration

| Setting | Value |
|---|---|
| Framework preset | None (Vite) |
| Build command | bun install --frozen-lockfile && bun run --cwd frontend build |
| Build output directory | `frontend/dist` |
| Root directory | `/` (repo root) |
| Bun version | Read from .bun-version by the GitHub Actions workflow |

The GitHub Actions deploy workflow is the source of truth: it installs from the root bun.lock, runs frontend typecheck and tests, builds the app with bun run --cwd frontend build, and uploads frontend/dist. The root build script also builds the public site, so use the workspace command when deploying only the app.

The build is `vite build` with `frontend/vite.config.ts`, starting from `frontend/index.html`, which loads `/src/main.tsx`. Vite strips the TypeScript types and does not check them, so a Pages build connected directly to the repository does not type-check. The GitHub Actions deploy runs `bun run --cwd frontend typecheck` and the frontend tests before it builds.

## SPA Fallback

All requests that don't match a static file should serve `index.html` so React Router can handle the path. This is configured in:

```
frontend/public/_redirects
```

```
/*  /index.html  200
```

If this file is missing, direct URL navigation (e.g., visiting `/settings`) will return a 404.

## Response Headers

`frontend/public/_headers` and `site/public/_headers` give every page of the app and the site the same headers, which Pages reads from the build output:

| Header | Value | Why |
|---|---|---|
| `X-Frame-Options` | `DENY` | No other site may frame the pages, so a hidden frame cannot trick a person into clicking (clickjacking) |
| `Content-Security-Policy` | `frame-ancestors 'none'` | The same rule for browsers that read CSP; nothing else is restricted, so scripts, fonts and images load as before |
| `X-Content-Type-Options` | `nosniff` | Browsers use the declared content type instead of guessing |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Other sites see only the origin, never a page address |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | Neither app uses these, so no embedded script may ask for them |

The Worker sets its own stricter headers on API responses (`backend/middleware/securityHeaders.ts`).

## Environment Variables

The frontend accesses environment variables at **build time** via Vite's `VITE_` prefix convention. Copy `frontend/.env.example` to `frontend/.env` (`cp frontend/.env.example frontend/.env`) for local builds or dev overrides:

| Variable | Needed | Purpose | Where set |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Globally required | Supabase project URL (public) | Cloudflare Pages -> Settings -> Environment Variables |
| `VITE_SUPABASE_ANON_KEY` | Globally required | Supabase anon key (public) | Cloudflare Pages -> Settings -> Environment Variables |
| `VITE_API_URL` | Production-required | Backend Worker URL ending in `/api` (defaults to `http://localhost:8787/api` in local dev when unset) | Cloudflare Pages -> Settings -> Environment Variables |
| `VITE_GOOGLE_CLIENT_ID` | Feature-specific (optional) | Google Auth Platform web client ID; shows the Sign in with Google button when set | Cloudflare Pages -> Settings -> Environment Variables, or the GitHub secret of the same name |
| `VITE_ADMIN_EMAIL` | Feature-specific (optional) | Administrator address shown for Instagram tester requests and scheduling problems; defaults to ujjwal@aevrin.net | Cloudflare Pages -> Settings -> Environment Variables, or the GitHub secret of the same name |

**These are public values** - they are baked into the JavaScript bundle. Do not add the service role key here. Do not add any private API credentials here.

Vite exposes them at runtime as `import.meta.env.VITE_*`.

## Deployment

Cloudflare Pages deploys automatically on every push to main that changes frontend inputs, as listed in deploy-frontend.yml. The workflow installs from bun.lock at the root, type-checks and tests the frontend, builds it with bun run --cwd frontend build, then uploads frontend/dist using the locked Wrangler version.

Manual deployment (emergency or first setup), from the repository root:

```bash
bun install --frozen-lockfile
bun run typecheck
bun run build
cd frontend
bunx wrangler pages deploy dist --project-name=twiligent
```

## Custom Domain

The app is accessible at both:
- `twiligent.pages.dev` (Cloudflare Pages default)
- `app.twiligent.ujjwal.fyi`, the custom domain configured in Cloudflare Pages -> Custom domains

`twiligent.ujjwal.fyi` belongs to the `twiligent-site` project, not the app. When the app moves to `app.twiligent.ujjwal.fyi`, these settings must name the app address: `FRONTEND_URL` and `ALLOWED_ORIGINS` on the Worker, the Supabase Auth site URL and redirect allow list, and the authorised JavaScript origins of the Google OAuth client. See `docs/workflows/DEPLOYMENT.md`.

The Worker's CORS policy only answers the origins it knows: `FRONTEND_URL` and the comma-separated `ALLOWED_ORIGINS` Worker secrets. Set `FRONTEND_URL` to the main address and list any other address the site is served from (such as `pages.dev` next to a custom domain) in `ALLOWED_ORIGINS`, or the browser blocks the API calls from that address. See `WORKERS.md`.

## Local Development

From the repository root, start the Vite dev server (port 5173) and the backend Worker (port 8787) together:

```bash
bun run dev
```

The frontend calls the Worker at `VITE_API_URL`, which defaults to `http://localhost:8787/api` when unset (see `frontend/src/services/api.ts`); Vite does not proxy requests. A Worker running on `localhost` allows the Vite dev server origin (`http://localhost:5173` or `http://127.0.0.1:5173`) without any setting. To run the frontend alone, use `bun run dev:frontend`.

## First-Time Setup

1. Create a new Cloudflare Pages project in the Cloudflare dashboard
2. Connect it to the GitHub repository
3. Set build command and output directory as above
4. Add environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`)
5. Trigger the first deploy manually or push to `main`

## The Public Site (`twiligent-site`)

The marketing site and the docs are a second static SPA, built from the `site/` workspace and served at `twiligent.ujjwal.fyi`. It is the project's own public site: a self-hosted instance does not need it.

| Setting | Value |
|---|---|
| Project name | `twiligent-site` |
| Custom domain | `twiligent.ujjwal.fyi` |
| Build command | bun install --frozen-lockfile && bun run --cwd frontend build |
| Build output directory | `site/dist` |
| Environment variables | None. Every value the site shows is public and written in the source |

`.github/workflows/deploy-site.yml` builds and uploads it with `wrangler pages deploy dist --project-name=twiligent-site` from `site/`; see `CI_CD.md`. Besides the Vite output, the build writes `sitemap.xml` and `llms.txt` into `site/dist`.

**Redirects.** `site/public/_redirects` sends the app's old paths on this domain (`/login`, `/accounts`, `/settings`, `/videos`, `/shorts`, `/tracked-content`, `/channel/*`, `/instagram/*`) to the same path on `https://app.twiligent.ujjwal.fyi` with a 301, so bookmarks from before the move still work; `/upload` and `/publish` go to the app's `/publish`, and `/reels` and `/instagram` to its `/instagram` (#132). The old pages of the platform removed in v2.0.0 (ADR-049) go to the app's Overview, and its old tracked posts path to Tracked content. The build copies `index.html` to `dist/404.html` (`site/build/notFoundPage.ts`), so Pages answers an unknown path with a real 404 status while the site's router still draws its not found page. Because a top-level `404.html` turns off Pages' single-page fallback, `_redirects` rewrites `/docs` and `/docs/*` to `/` with a 200 (not to `/index.html`: Pages answers that path with its own 308 to `/`, so a rewrite to it never applies and docs pages answered 404, #138); a mistyped docs address therefore still answers 200, and a new top-level marketing page needs its own rewrite line.

`site/public/robots.txt` allows every crawler and points at `https://twiligent.ujjwal.fyi/sitemap.xml`.

Manual deployment, from the repository root:

```bash
bun install --frozen-lockfile
bun run --cwd site typecheck
bun run --cwd site build
cd site
bunx wrangler pages deploy dist --project-name=twiligent-site
```

Create the project before the workflow's first run, because the workflow cannot answer Wrangler's prompt to create a missing project: run the manual deployment above once from a terminal, or run `bunx wrangler pages project create twiligent-site --production-branch=main`. Then add `twiligent.ujjwal.fyi` in Cloudflare Pages -> `twiligent-site` -> Custom domains (after removing it from the `twiligent` project and adding `app.twiligent.ujjwal.fyi` there).

