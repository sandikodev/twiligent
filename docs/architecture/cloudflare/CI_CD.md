# CI/CD - GitHub Actions

The workflow files under .github/workflows/ are the source of truth for triggers, path filters, permissions, secrets and commands. This page records what each workflow does and the operational details maintainers need when changing or diagnosing a deployment.

## Workflow overview

| File | Display name | Trigger | Responsibility |
|---|---|---|---|
| ci.yml | CI | Every pull request, pushes to branches other than main, manual | Type check, lint, test, build frontend and site, and bundle the Worker without deploying |
| deploy-backend.yml | Deploy Backend | Matching changes pushed to main, manual | Type check and test the backend, then deploy the Cloudflare Worker |
| deploy-frontend.yml | Deploy Frontend | Matching changes pushed to main, manual | Type check, test and build the frontend, then deploy the Pages project twiligent |
| deploy-site.yml | Deploy Site | Matching changes pushed to main, manual | Type check, test and build the public site, then deploy the Pages project twiligent-site |
| publish-scheduled.yml | Instagram Scheduled Publisher | Minutes 7, 22, 37 and 52 of each hour, manual | Backup publisher for due Instagram posts; the Worker cron is the primary scheduler |

CI does not deploy application code. The three deploy workflows run after matching changes land on main. publish-scheduled.yml is an independent scheduled job and does not deploy code.

## Runtime and dependency installation

The repository has one Bun workspace and one root lockfile:

- .bun-version pins the Bun release used by the workflows. The current pin is 1.4.5.
- bun.lock records the dependency tree for the root and all workspaces.
- Install dependencies from the repository root with bun install --frozen-lockfile. Do not create per-workspace lockfiles.

Every workflow that needs project dependencies uses oven-sh/setup-bun with bun-version-file: .bun-version. The scheduled publisher intentionally does not install packages: it uses Bun's built-in APIs and imports project files directly.

CI also sets up Node 24 for Wrangler's Worker bundle dry run. Tests, TypeScript scripts and project commands run with Bun. Wrangler and Vite transpile TypeScript as they bundle, and Bun runs TypeScript directly; none of those operations replaces tsc. Keep the typecheck step before tests, builds and deployment.

There is no current scripts/check-platform-packages.ts post-install guard. That was part of the old npm setup and is not part of the Bun workflow.

The root scripts cover the whole repository:

| Command | Scope |
|---|---|
| bun run typecheck | Backend source and tests, frontend app and tooling/tests, site app and tooling/tests, and scripts |
| bun run lint | ESLint across the repository |
| bun run test | Backend, frontend and site tests |
| bun run build | Production builds of frontend and site |

Deploy workflows run the matching workspace scripts after one root install, for example bun run --cwd backend typecheck.

## CI workflow

File: .github/workflows/ci.yml

**Triggers:** pull_request on every branch, push to every branch except main, and workflow_dispatch. There are no path filters, so every pull request and non-main branch push runs the checks even when only documentation changed.

**Job:** check, displayed as Type check, lint, test, build. Its steps run in this order:

1. Check out the repository.
2. Set up Bun from .bun-version.
3. Set up Node 24 for Wrangler's bundle step.
4. Run bun install --frozen-lockfile at the repository root.
5. Run bun run typecheck.
6. Run bun run lint.
7. Run bun run test.
8. Run bun run build, which builds the frontend and site.
9. From backend/, run bunx wrangler deploy --dry-run --outdir dist. This bundles the Worker and catches bundling or import errors without deploying it.

**GitHub Actions secrets:** none.

**Required status check:** The Protect main ruleset requires the job named Type check, lint, test, build and requires the branch to be up to date with main. Renaming the job or changing its displayed name requires updating the required status check in the ruleset in the same change. See docs/workflows/GIT.md.

## Backend deployment

File: .github/workflows/deploy-backend.yml

**Trigger:** Push to main when any of these paths changes, or workflow_dispatch:

- backend/**
- shared/**
- tsconfig.base.json
- package.json
- bun.lock
- .bun-version
- .github/workflows/deploy-backend.yml

**Steps:** Check out the repository, set up the pinned Bun version, install from the root lockfile, run bun run --cwd backend typecheck, run bun run --cwd backend test, then deploy the Worker using the pinned Cloudflare Wrangler action from backend/.

A type error or failing backend test stops the workflow before deployment. The deploy uses the Worker configuration in backend/ and the Wrangler dependency installed from the root lockfile.

**GitHub Actions secrets:**

- CLOUDFLARE_API_TOKEN: Cloudflare API token with permission to deploy the Worker.
- CLOUDFLARE_ACCOUNT_ID: Cloudflare account ID.

These are deployment credentials only. The workflow does not set the Worker's application secrets or variables. Those are configured in Cloudflare and persist across deployments. From backend/, set a Worker secret with bunx wrangler secret put NAME.

The required Worker secrets are SUPABASE_URL, SUPABASE_SERVICE_KEY, SUPABASE_ANON_KEY, YOUTUBE_API_KEY, INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET, CLOUDINARY_CLOUD_NAME, CLOUDINARY_UPLOAD_PRESET, BACKEND_URL and FRONTEND_URL. Optional runtime settings include ALLOWED_ORIGINS, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN, SEND_EMAIL_HOOK_SECRET, RESEND_API_KEY, EMAIL_FROM, EMAIL_DAILY_LIMIT, INSTAGRAM_WEBHOOK_VERIFY_TOKEN, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TOKEN_ENCRYPTION_KEY, MCP_OAUTH_ENABLED, META_APP_SECRET and the AUTOMATION_* settings. The authoritative list, required flags, purposes and setup notes are in docs/architecture/cloudflare/WORKERS.md.

This workflow does not run for frontend-only changes, site-only changes, documentation, or scripts.

## Frontend deployment

File: .github/workflows/deploy-frontend.yml

**Trigger:** Push to main when any of these paths changes, or workflow_dispatch:

- frontend/**
- shared/**
- tsconfig.base.json
- package.json
- bun.lock
- .bun-version
- .github/workflows/deploy-frontend.yml

**Steps:** Check out the repository, set up Bun, install from the root lockfile, run the frontend type check and tests, build the frontend, then deploy frontend/dist/ to the Cloudflare Pages project twiligent.

The frontend typecheck script checks both its application TypeScript configuration and its Vite/tooling and test configuration. The Pages deploy only runs after typecheck, tests and build succeed.

**GitHub Actions secrets and build variables:**

- CLOUDFLARE_API_TOKEN
- CLOUDFLARE_ACCOUNT_ID
- VITE_SUPABASE_URL
- VITE_SUPABASE_ANON_KEY
- VITE_API_URL
- VITE_ADMIN_EMAIL (optional)
- VITE_GOOGLE_CLIENT_ID (optional)

The VITE_* values are injected during the build and become part of the public browser bundle; they are not runtime secrets. The Supabase anon key is intended for browser use with database policies. Never put SUPABASE_SERVICE_KEY or another privileged key in a VITE_* variable.

## Public site deployment

File: .github/workflows/deploy-site.yml

**Trigger:** Push to main when any of these paths changes, or workflow_dispatch:

- site/**
- tsconfig.base.json
- package.json
- bun.lock
- .bun-version
- .github/workflows/deploy-site.yml

**Steps:** Check out the repository, set up Bun, install from the root lockfile, run the site type check and tests, build the site, then deploy site/dist/ to the Cloudflare Pages project twiligent-site.

The site typecheck covers the application as well as Vite/build tooling and tests. The production build also generates the public sitemap.xml and llms.txt files.

**GitHub Actions secrets:** CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. The site's content is public, so it needs no application secrets. The Cloudflare Pages project twiligent-site must exist before the first deployment; see docs/architecture/cloudflare/PAGES.md.

## Scheduled Instagram publisher

File: .github/workflows/publish-scheduled.yml

**Triggers:**

- schedule: cron expression 7,22,37,52 * * * *, asking GitHub to start a run every 15 minutes away from the top of the hour.
- workflow_dispatch for a manual run.

This is a best-effort fallback for the Worker cron. GitHub may delay or skip scheduled jobs, so do not treat the schedule as an exact publishing time. The Worker cron remains the primary scheduler.

**Concurrency and deadlines:**

- The concurrency group is publish-scheduled and cancel-in-progress is false, so a new run does not cancel one already running. GitHub scheduling and queueing still do not guarantee that every scheduled run starts.
- The job timeout is 14 minutes.
- The script stops starting Instagram API calls after 12 minutes. This leaves time to save outcomes before the job timeout.
- A database claim has a 20-minute lease. The shorter workflow and script limits keep a healthy run below the lease so another scheduler does not take over an actively processed post.
- Candidates are claimed conditionally using their status, attempt count and, for stale claims, the claim timestamp. This lets the Worker and fallback contend for work without both owning the same claim.
- When a previous Instagram attempt has a saved media container, the script checks that container before creating or publishing another one. This is important when a prior request may have succeeded but its response or database update was lost.

**Steps:** Check out the repository, set up Bun from .bun-version, and run bun scripts/publish-scheduled.ts. The workflow does not install dependencies.

**GitHub Actions secrets:**

- SUPABASE_URL
- SUPABASE_SERVICE_KEY

The script reads and updates scheduled posts through Supabase REST and uses the Instagram access token stored with each account. It shares scheduling and retry rules from backend/lib/scheduledPublishing.ts and uses the database merge_scheduled_post function. The claim and saved-container behavior are designed to reduce duplicate publishing when the Worker and GitHub fallback overlap.

The script logs a JSON summary with candidate, published, retrying, failed, unresolved, claim error, not claimed and not started counts. A retry saved back as pending is reported but does not fail the workflow. Claim errors, terminal failures, unresolved outcomes and work left unstarted at the deadline set a nonzero exit code so maintainers can investigate the run.

The script is type-checked by the root bun run typecheck command in CI, through scripts/tsconfig.json. The schedule workflow itself does not run typecheck or tests.

The workflow has no push trigger. A change to scripts/publish-scheduled.ts or its shared scheduling rules takes effect on the next scheduled or manually started run of the default branch. Changes under backend/ can separately trigger the Worker deployment.

## Database migrations and CI coverage

No GitHub Actions workflow applies Supabase migrations. Changes under supabase/ alone do not deploy the Worker, frontend or site.

The owner applies schema changes with bun run db:check and bun run db:push from the repository root, before merging code that depends on them. A Worker deployment can happen as soon as the change is merged, so the required database objects must already exist. See docs/workflows/DEPLOYMENT.md and docs/features/NEW_DATABASE_TABLE.md.

The backend migration tests run as part of bun run test. The root install also includes the Supabase CLI, but no workflow invokes it to apply migrations. Tests statically check migration naming and UTC versions, opening comments and order, rollback pairs, repeatable baselines, function grants, the one-entity migration rule and the schema tree under supabase/schemas/. These checks inspect files; CI does not execute migration SQL against a Postgres database. The schema tree is generated from the database after applying migrations and must be committed with the migration changes.

## Path filters and what runs

CI has no path filters. The deploy workflows use path filters on pushes to main:

| Changed paths | Automatic workflow |
|---|---|
| backend/** | Backend |
| frontend/** | Frontend |
| site/**, including site/content/docs/** | Site |
| shared/** | Backend and frontend |
| tsconfig.base.json, package.json, bun.lock or .bun-version | Backend, frontend and site |
| The matching deploy workflow file | That deployment |
| supabase/** | None; migrations are applied separately |
| scripts/** or documentation under docs/** | No application deployment |
| Root lint/editor configuration | No application deployment; pull request CI still checks it |

A change to scripts/publish-scheduled.ts or backend/lib/scheduledPublishing.ts is used by the publisher on its next scheduled or manual run; publish-scheduled.yml is not a push-triggered workflow.

The .bun-version path is included in every deploy filter because all workflows read it. A runtime version change is therefore checked by the pull request CI and runs the workspace deployment workflows after merge.

## Deployment verification

After deployment, check the relevant public surface and the Actions run:

**Backend:** Request https://twiligent.ujjwalkrai.workers.dev/api/health. It should return a JSON object with status set to ok and a timestamp. For Worker logs, use bunx wrangler tail from backend/.

**Frontend:** Open https://app.twiligent.ujjwal.fyi and confirm the login page loads and accounts load after authentication. Open https://app.twiligent.ujjwal.fyi/docs/self-host and confirm it reaches the matching public documentation page.

**Site:** Open https://twiligent.ujjwal.fyi and check the home page. Open /docs and search for a known term. Confirm /sitemap.xml and /llms.txt load and /login redirects to the app.

**Publisher:** In GitHub, open Actions, choose Instagram Scheduled Publisher, and select Run workflow. Check the step output and the final scheduled_publish_summary JSON. Investigate a nonzero result, unresolved claim, claim error, terminal failure or not-started work.

## Action pins and token permissions

Every third-party action in these workflows is pinned to a full commit SHA, with its release tag in a comment. Current pins include:

| Action | Pin |
|---|---|
| actions/checkout | 11d5960a326750d5838078e36cf38b85af677262 (v4) |
| oven-sh/setup-bun | 0c5077e51419868618aeaa5fe8019c62421857d6 (v2.2.0) |
| actions/setup-node | 49933ea5288caeca8642d1e84afbd3f7d6820020 (v4) |
| cloudflare/wrangler-action | 953926a2e2182532811c01a25e53647d93bf07c0 (v4) |

A tag can be moved to different code; a commit SHA is immutable. Review the release and update the SHA and tag comment together when upgrading an action. For example, resolve a release tag with gh api repos/actions/checkout/commits/v4 --jq .sha.

Every workflow grants GITHUB_TOKEN only contents: read. Cloudflare and Supabase access is provided through the specific GitHub Actions secrets listed above, not through broader GITHUB_TOKEN permissions.

## Adding or changing a workflow

1. Create or edit a workflow under .github/workflows/.
2. Keep triggers and path filters narrow, and include shared inputs such as bun.lock and .bun-version where the workflow depends on them.
3. Pin each third-party action to a reviewed full commit SHA and keep the version comment in sync.
4. Set up Bun from .bun-version and install once from the repository root with bun install --frozen-lockfile when the workflow needs dependencies. There are no per-workspace lockfiles.
5. Run the relevant workspace typecheck and tests before a deployment. Use the root scripts for checks that cover the whole repository.
6. Give GITHUB_TOKEN only the permissions the workflow needs. Pass deploy credentials only to the step that uses them.
7. Document its trigger, required secrets, deployment target, and verification steps here.
8. If a job name or displayed name is a required status check, update the Protect main ruleset in the same change.
