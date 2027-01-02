# AGENTS.md

Guidance for AI coding agents working in this repository.

## Project Overview

This is a Nuxt application with Nitro server routes under `server/api`.

Server-side persistence currently uses NeDB via `@seald-io/nedb`. The database is configured in `server/utils/db.ts` and stores the user collection in `config/database/users.db` by default. Tests override `DATABASE_DIR` so they do not touch local development data.

## Local Commands

- Run unit tests: `pnpm vitest run --project unit`
- Run a focused unit test: `pnpm vitest run --project unit path/to/file.test.ts`
- Run nuxt component tests: `pnpm vitest run --project nuxt`
- Run all tests: `pnpm test`
- Run typecheck: `pnpm typecheck`
- Run lint: `pnpm lint`
- Start dev server: `pnpm dev`

Before finishing any code or dependency change, always run both:

```bash
pnpm test        # all test projects must pass
pnpm typecheck   # must produce no errors
```

Prefer running the focused test first after a small change, then the full test suite, then typecheck.

For a version-only release update that changes only package version metadata and matching documentation references, tests, coverage, and typecheck may be skipped. Before finishing, verify that the diff contains no runtime or dependency changes and that all project-owned references to the previous current version have been updated consistently.

## Server Route Conventions

Before changing an endpoint, check the closest route, its callers in `app/composables`, and its API tests. See `server/api/tracker/requests/index.get.ts` for paginated reads and `index.post.ts` in the same directory for creation and background work.

- Use Nitro file routes in `server/api` with method suffixes such as `index.get.ts`, `index.post.ts`, and `[id].patch.ts`. Read dynamic segments with `getRouterParam`.
- Keep route handlers thin. Validation, logging, and response shaping can live in the route; database interactions should go through repositories.
- Existing route files use direct default exports with `defineEventHandler`.
- Import explicit helpers such as `getRouterParam` and `createError` from `h3` when needed.
- Define Zod schemas for request bodies and structured queries. Reuse shared schemas such as `MetadataSchema`. Use `await parseValidatedBody(...)` and synchronous `parseValidatedQuery(...)` from `server/utils/request-validator.ts`. Validate before writes or background work. Use `onInvalid` for safe warning logs and `errorMessage` for endpoint-specific identifiers such as `invalid_query`.
- Keep setup and authentication checks in `server/middleware/setup-required.ts` and `session-required.ts`. Check both bypass lists when adding a public route. Preserve the distinct handling of page redirects, API errors, and stream events.
- Preserve status codes and response shapes used by existing callers. Return `{ items, total }` for paginated lists. Shape responses explicitly when the stored model includes internal fields, as in `server/api/settings-response.ts`.
- For expected API error responses (for example validation errors or conflict states), prefer `createError` with:
    - `statusCode`: HTTP status code
    - `message`: stable machine-readable identifier
- When returning expected API error responses, add a `warn` log with useful non-sensitive context.

## Services and Background Work

- Put business logic and external integrations in `server/services`. Keep tracker-specific behavior in `server/services/tracker/trackers`, use `tracker-factory.ts` to resolve a tracker, and reuse `unit3d-tracker.ts` for shared UNIT3D behavior.
- For user-supplied media paths, use `resolvePathWithinAnyRoot` from `server/utils/file-system.ts` with the configured media roots. Pass the canonical path to repositories and services. Use `runCommand` from `server/utils/process.ts` with a separate argument array for media tools.
- For queued uploads, persist the pending request before scheduling the service with `event.waitUntil(...)`. Return HTTP 201 with `{ id, status }` for creation. Keep progress, per-tracker results, final status, and temporary file cleanup in the upload service. See `server/services/tracker-upload.ts`.
- Publish persisted updates through `server/events`. For server-sent events, use `createEventStream`, send an initial `snapshot`, preserve the event names and IDs consumed by the client, and register `onClosed(unsubscribe)`. See `server/api/tracker/requests/stream.get.ts`.

## Repository Conventions

- Put persisted models in `server/model` and database interaction modules in `server/repositories`. Use the NeDB async APIs and keep filtering, sorting, pagination, and updates in the repository.
- When callers need the updated document, use `updateAsync` with `returnUpdatedDocs: true` and handle a missing document before publishing an event. Preserve unrelated fields when applying partial updates.
- Repository method names should be contextual and use clear verb-first names. Include the entity in the method name when it improves readability across imports/call sites. For example, use `createUser`, `findAllUsers`, `userCount`, `createSession`, and `getSettings`.
- Datastore readiness is handled during app bootstrap; repository methods should not add per-method `autoloadPromise` waits.
- Keep raw datastore exports in `server/utils/db.ts`; application code should usually use repositories instead of importing collections directly.
- Avoid passing broad configuration objects such as `settings` through multiple method parameters when the callee can resolve what it needs internally. Prefer keeping configuration lookup close to the service that owns that behavior, and pass only the specific values required when lookup cannot be done locally.

## Logging

- Create a module-scoped logger with `createLogger` from `server/utils/logger.ts`. Use `createLogger('API')` in routes, `repository:<entity>` in repositories, and the service name in services. Pass structured context such as a request ID and tracker code.
- Log request receipt at `debug` when useful.
- Use `info` for meaningful state transitions or actions, not every successful read.
- Do not log passwords, password hashes, tokens, or secrets.

For setup status specifically:

- Log debug when a setup status request is received.
- Log info only when setup is required.

## Tests

API behavior tests should live under `test/e2e/server/api`. Focused route-handler tests that mock dependencies may live under `test/unit/server/api`.

- Use `test/e2e/setup.ts` for API integration tests. Set temporary `DATABASE_DIR` and `LOG_DIR` before setup, isolate media fixtures, and remove temporary directories in teardown. Exercise protected routes with a session from the login endpoint.
- Assert the response status, payload, and stable error identifiers. For mutations, verify rejected inputs cause no writes or scheduled work. For background jobs and streams, cover relevant failure paths, persisted transitions, and cleanup. Mock external services and media commands in focused unit tests.

Nuxt browser e2e page tests should use `@nuxt/test-utils/e2e` with `vitest` (not `@playwright/test` runner). Use Playwright page APIs for interactions and selectors.

Mirror source paths when naming tests. Keep the original basename, including `index`, dynamic segments, and HTTP method suffixes, before `.test.ts` or `.spec.ts`.

- Unit tests mirror the full source path under `test/unit/`. For example, `server/api/tracker/requests/[id].get.ts` maps to `test/unit/server/api/tracker/requests/[id].get.test.ts` and `server/services/image-upload/provider.ts` maps to `test/unit/server/services/image-upload/provider.test.ts`.
- Single-handler API e2e tests follow the same layout under `test/e2e/server/api/`. A suite exercising several methods together can use the resource name, such as `test/e2e/server/api/tracker/requests.test.ts`.
- Nuxt runtime tests mirror paths relative to `app/` under `test/nuxt/`. For example, `app/composables/useGetPaths.ts` maps to `test/nuxt/composables/useGetPaths.test.ts`.

- `app/pages/history/index.vue` -> `test/nuxt/pages/history/index.test.ts`
- `app/pages/history/[id].vue` -> `test/nuxt/pages/history/[id].test.ts`

When moving or renaming a source file, move its matching tests in the same change. Update imports, mock paths, and other references, then run the affected test directories to verify Vitest discovers every suite.

Nuxt component/page tests under `test/nuxt` should prefer Testing Library patterns:

- Use `renderSuspended` from `@nuxt/test-utils/runtime`.
- Use queries from `@testing-library/vue` (`screen.getByRole`, `getByText`, `getByPlaceholderText`, etc.).
- Use `@testing-library/user-event` for realistic user interactions. Always pass `{ delay: null }` to `userEvent.setup()` — the default keystroke delay adds significant wall-clock time. Exception: `test/nuxt/components/upload/StepSelectMedia.test.ts` relies on the default delay so open-dropdown DOM is cleaned up between renders.
- Avoid broad assertions on wrapper text; prefer targeted selector-based assertions.
- Prefer selector-based element targeting over index-based access. Avoid patterns like `findAll(...)[0]` when a stable selector (`getByRole`, `getByLabelText`, `get`, `locator`, etc.) can be used.
- Prefer `renderSuspended` + selector-driven interactions over Vue Test Utils component-instance access (`findComponent`, `vm.$emit`) for `test/nuxt` tests.
- If a third-party component abstracts form submission in a way that is not reliably triggered by DOM events in tests, use the smallest possible fallback while keeping render/assertion flow in Testing Library style.

For browser assertions in e2e page tests:

- Prefer selector-based checks such as `waitForSelector`, `getByRole`, `getByPlaceholder`, and `locator`.
- Avoid broad assertions against `page.textContent('body')`; assert targeted UI content via selectors instead.

When multiple test cases share the same logic and differ only in input/output values, use `it.each(...)` instead of repeating the test body. This applies across all test types — unit, nuxt, and e2e. Examples where `it.each` is appropriate: validating every enum value produces the correct output, checking a flag is set correctly for each member of a set, or asserting a rule fires for each banned item in a list.

For every change, review the tests you touch and the closely related tests for redundant or duplicate coverage. Refactor repeated setup and assertions into focused helpers, and consolidate data-driven cases with `it.each(...)` where it improves clarity. Keep distinct behavior in separate tests, and do not reduce meaningful coverage solely to make the suite shorter.

Unit tests should cover non-route modules (for example repositories and utilities) under `test/unit/server`.

Examples:

- `server/api/tracker/requests/index.post.ts` -> `test/e2e/server/api/tracker/requests.test.ts`
- `server/repositories/user-repository.ts` -> `test/unit/server/repositories/user-repository.test.ts`
- `server/utils/db.ts` -> `test/unit/server/utils/db.test.ts`

The unit test glob in `vitest.config.ts` is recursive:

```ts
include: ['test/unit/**/*.{test,spec}.ts']
```

When testing modules that initialize the database:

- Call `vi.resetModules()` before importing the module under test.
- Set `process.env.DATABASE_DIR` to a temp directory before import.
- Remove the temp directory and delete env vars in `afterEach`.

When a unit test imports a Nitro route handler directly, stub Nitro auto-imports such as `defineEventHandler` and mock external dependencies so the test remains focused on route wiring.

Coverage expectations:

- For every code change — new code or modified existing code — add or update tests so all touched files have 100% line, statement, and branch coverage, including error paths and null guards.
- Run `pnpm test:coverage` after every code or dependency change and verify coverage before reporting the task as complete.
- If a file is intentionally excluded from coverage (for example model/type-only files), document the reason in configuration comments.

## Shared Types

Types exported from `shared/types/` are auto-imported by Nuxt 4 and available globally in both the app (`app/`) and server (`server/`) layers. Do not add explicit import statements for them — no `import type { TrackerRequest } from '../../shared/types/tracker-request'` or similar.

This auto-import convention applies to app and server consumers. Modules inside `shared/types/` must explicitly import runtime values they use from other shared modules. Do not rely on generated Nuxt globals for cross-module runtime dependencies, because direct imports in unit tests execute before those globals are installed. Type-only cross-module imports may also be explicit when needed to keep the shared module independently valid.

## Frontend Pages

Before adding or changing a page, compare its layout, loading and error states, and actions with the closest existing page. Use `app/pages/index.vue` for Dashboard cards, `app/pages/history/index.vue` for tables, and `app/pages/settings.vue` for forms.

- In the dashboard layout, wrap the page in `PageContainer` and use `PageHeader` for the page title and optional description. Use `UCard variant="subtle"` for grouped sections where the matching page uses cards.
- Keep page-specific markup and formatting in the page. Extract a component for reusable UI or a distinct interaction with its own state.
- For initial page loads, use a `space-y-2` wrapper with three explicit `<USkeleton class="h-20 w-full" />` elements. For table rows use `h-12 w-full` as in History. Size inline loaders to the content they replace.
- For page load errors, use `UAlert` with `color="error"`, `variant="soft"`, a short resource-specific `title`, and a recovery `description`. Use "Please try again in a moment." for retryable reads. Reserve reconnecting messages for streams that actually reconnect.
- Render loading, error, empty, and populated states as applicable. Keep existing data visible during background refreshes or stream reconnection.
- For icon-only actions in cards and tables, wrap `UButton` in `UTooltip` and match the tooltip text to the button's `aria-label`. Use `:to` for navigation and `@click` for actions. Use `@click.stop` only when an ancestor handles the same click, such as a clickable History row.
- In page tests, check the loading placeholder count and sizing, error title and recovery text, and action labels and destinations. Cover route changes for pages that fetch by route parameter.

## Frontend Composables

Put page API calls in HTTP composables under `app/composables/`. Use the project's `useApiFetch` wrapper for shared authentication handling. Configure it with `immediate: false, watch: false` and return `{ pending, error, data, execute }`. Name them with a verb prefix matching the HTTP method: `useGet*` for GET, `usePost*` for POST, `usePatch*` for PATCH. Do not expose a manual `loading` ref — use `pending` from `useFetch`.

Non-HTTP utility composables (e.g. `useBbcodeRender`, `useDescriptionFooter`, `useTrackerRequestStatus`) do not wrap `useFetch` and are named descriptively without a method prefix.

## HTTP Clients

- Use `$fetch` (Nitro global, ofetch under the hood) for all server-side HTTP requests. Do not use the native `fetch` API. `$fetch` is available globally in Nitro without imports and automatically throws on non-2xx responses.

## Commit Messages

Use the conventional commits format: `type: short summary` (under 72 chars).

Follow the subject line with 1–2 sentences explaining what changed and why — enough context to understand the fix without reading the diff. No bullet points, no lengthy descriptions.

Example:

```
fix: use episode number as primary key for TVDb special matching

Resolves incorrect special episode resolution (e.g. S00E08 matching E07)
by trusting the parsed episode number first and only overriding it when
another special scores strictly higher on title matching.
```

## Commit and Pull Request Workflow

When asked to commit changes and raise a pull request:

- Do not create or switch to a local feature branch. Commit directly to the local `main` branch.
- Unless the user explicitly limits the scope, stage and commit all current worktree changes.
- Push the commit to a remote-only feature branch with `git push origin HEAD:refs/heads/<branch-name>`.
- Open the pull request against `main` using the remote feature branch as its head.
- Leave the local `main` branch at the committed revision; do not reset it after pushing.

## Tracker Duplicate Detection Pattern

When implementing `findDuplicates` for a tracker service, always follow this structure:

1. **`TorrentContext`** — a plain object capturing the properties relevant to slot and trump evaluation for one release (slot string, revision, sourceRank, hasOriginalAudio, etc.). No raw `TorrentResult` fields should appear inside the rule functions.

2. **`DUPLICATE_RULES`** — an array of `(upload: TorrentContext, existing: TorrentContext) => boolean` functions. A candidate is a duplicate when **any** rule returns `true`. Each rule expresses one coexistence boundary (e.g. same slot).

3. **`TRUMP_RULES`** — an array of the same signature. A duplicate is trumpable when **any** rule returns `true`. Each rule expresses one trump condition (e.g. higher revision, higher source rank, original audio over dubbed-only).

4. **`findDuplicates`** — builds an `uploadContext`, maps candidates to `existingContext` objects, then delegates entirely to `DUPLICATE_RULES` and `TRUMP_RULES`:

```ts
const duplicates = existingContexts
    .filter(({ context }) => DUPLICATE_RULES.some((rule) => rule(uploadContext, context)))
    .map(({ torrent, context }) => ({ name: torrent.name, url: torrent.url, trumpable: TRUMP_RULES.some((rule) => rule(uploadContext, context)) }))
```

Do not inline duplicate or trump logic inside the loop — all conditions belong in the rule arrays. See `server/services/tracker/trackers/ath.ts` and `ulcx.ts` for reference implementations.

## Editing Notes

- Keep changes small and aligned with existing patterns.
- Before adding a new helper, search the existing shared and common utilities for equivalent or adaptable functionality. Prefer improving and reusing an existing utility when its behavior can remain appropriate for all current callers.
- Prefer single-responsibility methods: each method should do one clear job, and complex flows should be split into focused helper methods.
- Avoid unrelated refactors while implementing a feature.
- Keep persisted filenames stable unless a migration is intended. For example, `userCollection` still writes to `users.db`.
- Use ASCII text unless the surrounding file already uses non-ASCII.
- Do not add defensive checks for conditions that cannot realistically occur given the inputs the code receives. Only validate at genuine system boundaries (user input, external APIs). Unreachable branches hurt coverage and signal false uncertainty about invariants.
- Define private helper/dependent functions after the function that uses them and order them by first usage. The public or top-level entry point comes first; its private functions follow in the order they are called.
- Prefer `switch` over multiple `if`/`else if` chains when branching on a single value.
