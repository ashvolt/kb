# Design: runtime recorder (`kbx record`) and recorded journeys

Status: proposed · Target: kbx `@kbx/discovery` (journeys plugin) and `kbx` CLI · Author: [name] · Date: 2026-12-16

## 1. Summary

Add a **manual workflow recorder** to kbx. `kbx record "Create project"` opens the running app in a visible browser with a small floating panel (Start · Mark step · Stop). While the user walks through a workflow, kbx captures each user action, every API call with its status and duration, every screen change, a screenshot after each step, and optionally a full trace and video. On Stop it writes a **scrubbed session file**, and the `journeys` plugin turns it into a `UserFlow` page in the KB. The page has a timed step table, a sequence diagram, a screen-flow diagram and per-step screenshots, all linked to the `PAGE`, `ACT`, `API` and `ENT` pages that static discovery found in the code.

A second stage, **recorded journeys at scale**, makes the same evidence without a person. For each feature or flow in the KB, a model writes a Playwright test, a person reviews it once, and kbx runs it with tracing and imports the result through the same path.

Both stages reuse what kbx already has: the `journeys` plugin (HAR and trace import, step linking), the `runtime` plugin (Playwright loading, browser launch, role login, app start) and `kbx verify` (code ↔ runtime corroboration).

## 2. Goals and non-goals

**Goals**

1. Record one workflow by hand in under a minute of setup, without editing test code.
2. Capture, per step: what the user did (element, not value), the screen before and after, the API calls it caused with status and duration, and a screenshot.
3. Store a scrubbed, deterministic result in the KB: a `UserFlow` page with diagrams, linked to existing nodes, re-importable.
4. Keep raw artefacts (trace, HAR, video) for people to replay, but out of Git by default.
5. Flag disagreements between the code-derived KB and what the recording shows.
6. Later: produce the same output from generated, reviewed Playwright tests, one per journey.

**Non-goals**

- Replacing Playwright Test or the trace viewer. kbx links to them.
- Recording typed values, request or response bodies, headers or cookies into the KB.
- An agent freely exploring the live app on every run. Stage 2 uses reviewed tests instead.
- Backend internals beyond HTTP timing. OpenTelemetry joining is optional (§11).

## 3. What exists today

| Piece | File | What it does | Gap for this feature |
|---|---|---|---|
| Journeys plugin | `packages/discovery/src/journeys/plugin.ts` | Reads e2e tests, HAR files and Playwright traces; links steps to `Page` (by route), `Interaction` (by label, test id, handler) and `Endpoint` (by method and path); writes `UserFlow`, `TestCase` and `Role` drafts | `FlowStep` has no time, duration, status or screenshot; renders a numbered list only |
| Recording parsers | `journeys/recordings.ts` | `parseHar`, `parseTrace`, `unzip`, `scrubPath`; keeps method, route template and status only | Drops HAR `time`/`timings` and trace screencast frames |
| Step model | `journeys/steps.ts` | `RawStep` (`open`, `click`/`fill`/`check`/`select`, `see`, `call`), `Target` (`label`, `role`, `testId`, `selector`) | No timing fields |
| Runtime crawler | `runtime/plugin.ts` | `loadPlaywright`, `launch` (Edge/Chrome/Chromium), `startApp`/`stopApp`, `RoleLogin` (storage state or env-based form login), read-only guard, per-page screenshots via `assets` | Headless crawl, not a user-driven session |
| Plugin assets | `plugin.ts`, `run.ts` | `assets: { path, data }[]` written to `_assets/<plugin id>/`, only when bytes change | None: reuse for screenshots |
| Verify | `@kbx/verify` | Corroboration: seen in code and at runtime | Needs recorder-specific notes (§9) |

**Important constraint.** A Playwright trace records actions issued through the Playwright API. It does not record a human's own clicks in a headed browser. Network, screencast frames and DOM snapshots are still captured. So the manual recorder must **capture user events itself**, in an injected script (§6.1). `parseTrace` keeps working for test runs (Stage 2), where the actions do go through the API.

## 4. User experience

### 4.1 Commands

```bash
kbx record "Create project"                       # uses discovery.options.record (§10)
kbx record "Create project" --url http://localhost:4200 --role admin
kbx record "Create project" --start "npm run start:all"   # start the app first, stop it after
kbx record --list                                  # sessions in .kbx/recordings with their state
kbx record --import [session…]                     # re-import sessions into the KB (no browser)
kbx record --open <session>                        # open the raw trace in the Playwright trace viewer
```

What `kbx record` does:

1. Loads config, starts the app if `start` is set (reuse `startApp`), waits for `baseUrl`.
2. Launches a **headed** browser (reuse `launch` with `headless: false`), logs in for the chosen role (reuse the `RoleLogin` code), opens `baseUrl` or `--path`.
3. Shows the floating panel. Nothing is recorded until the user clicks **Start**.
4. On **Stop**, or when the window closes, writes the session (§7) and runs the `journeys` plugin on it, unless `--no-import`.
5. Prints a summary: steps, calls, slowest call, unmatched steps, the `UserFlow` id, and the next command (`kbx verify`, `kbx studio`).

### 4.2 The floating panel

- A fixed-position panel, 260 × ~120 px, bottom-right by default, **draggable** and **collapsible** to a 32 px dot.
- Buttons: **Start** / **Pause** / **Stop**, **Mark step** (opens a one-line label field: "Step 2: details"), and a live counter (steps · calls · elapsed).
- A red border on the panel while recording. Nothing else on the page changes.
- **Isolation:** the panel is a custom element (`<kbx-recorder>`) appended to `document.documentElement`, with a **closed Shadow DOM** and `all: initial` on its root, so the Angular app's CSS cannot reach it and its CSS cannot leak out. It is re-attached on every navigation (init script).
- Events whose `composedPath()` contains the panel host are ignored by the capture script.
- Keyboard: `Ctrl+Alt+R` start/stop, `Ctrl+Alt+M` mark step.

## 5. Architecture

```mermaid
sequenceDiagram
  participant U as User
  participant P as Panel + capture script (in page)
  participant R as kbx record (Node)
  participant B as Browser (Playwright)
  participant A as Angular app / Node API
  U->>P: Start
  P->>R: binding: start
  R->>B: tracing.start, video on
  U->>A: clicks, typing, navigation
  P->>R: binding: event (target, kind, t)
  B->>R: request / requestfinished (method, url, status, timing)
  R->>B: screenshot after step settles
  U->>P: Stop
  P->>R: binding: stop
  R->>R: write session.json (+ raw trace, HAR, video)
  R->>R: run journeys plugin → UserFlow draft, assets
```

**New and changed modules**

| Module | Change |
|---|---|
| `packages/discovery/src/record/recorder.ts` (new) | Session lifecycle: launch, login, inject, capture, correlate, write. Exports `recordSession(opts)` |
| `packages/discovery/src/record/inject.ts` (new) | The browser-side script as a string: panel, event capture, history patch. No dependencies |
| `packages/discovery/src/record/session.ts` (new) | `RecordedSession` types, `writeSession`, `readSession`, scrubbing helpers (reuse `scrubPath`) |
| `packages/discovery/src/runtime/plugin.ts` | Export `loadPlaywright`, `launch`, `startApp`, `stopApp` and the login helper for reuse (no behaviour change) |
| `packages/discovery/src/journeys/steps.ts` | Optional timing fields on `RawStep` (§8.1) |
| `packages/discovery/src/journeys/recordings.ts` | `parseSession` (new); `parseHar` and `parseTrace` keep `durationMs` and status (§8.1) |
| `packages/discovery/src/journeys/plugin.ts` | Read `*.kbx-session.json`; extended `FlowStep`; new renderers (§8.2); screenshots as `assets` |
| `packages/cli/src/record-cmds.ts` (new) | The `kbx record` command; registered in `main.ts` |
| `packages/cli/src/config.ts` | `discovery.options.record` schema (§10) |
| `@kbx/verify` | Recorder notes (§9) |

## 6. Capture

### 6.1 User events (injected script)

Listen in the **capture phase** on `document` for `click`, `dblclick`, `submit`, `change` (select, checkbox, radio, file), and `input` (debounced: one `fill` step per field per focus). For each event, send through `context.exposeBinding("__kbxRecord", …)`:

```ts
{ kind: "click" | "fill" | "check" | "select" | "submit",
  t: number,                                 // performance.timeOrigin + performance.now(), ms
  target: { label?, role?, testId?, selector?, control?, tag },
  url: string }                              // location.pathname only, scrubbed on the Node side
```

**Target**, in this order of preference, matching what `findAct` uses to link to `Interaction` nodes:

1. `data-testid` / `data-cy` / `data-test` → `testId`.
2. Accessible name: `aria-label`, `aria-labelledby` text, associated `<label>`, visible text of buttons and links (trimmed to 80 chars) → `label`.
3. Explicit or implicit role → `role`.
4. Angular form control: `formcontrolname`, `ng-reflect-name` or `name` → `control`.
5. A short CSS path as `selector` (id, or tag + classes, max 3 levels).

**Never sent:** `value`, `textContent` of inputs, selected file names, clipboard. For `fill`, only the field identity is sent. Password fields are detected (`type=password`) and flagged `sensitive: true`.

### 6.2 Navigation and screens

- Patch `history.pushState` and `history.replaceState` and listen to `popstate` and `hashchange` in the init script, reporting `{ kind: "route", path, t }`. Angular's router uses `pushState`.
- Also use `page.on("framenavigated")` for full loads.
- Each route change becomes an `open` step (first) or a `see` step with `path` (later), which `linkSteps` already maps to `Page` nodes with `matchRoute`.
- Optional `title` (document.title) and the first `h1` text are kept as screen labels.

### 6.3 Network

Use `page.on("request")`, `requestfinished` and `requestfailed`. Keep only `xhr` and `fetch` to the app's origin or its API origins (`apiOrigins` config; default: same origin plus any origin the app calls during the session that matches `api` / `localhost:<port>`). For each call:

```ts
{ method, path /* scrubbed route template */, status, startT, durationMs, failed?: string }
```

`durationMs` comes from `request.timing()` (`responseEnd − startTime`). Bodies and headers are never read.

**Correlation:** a call belongs to the most recent user event if it starts within `correlateMs` (default 1500 ms) after it and before the next event. Otherwise it is a background call (polling, prefetch) and is listed separately, not in the step flow. Calls are attached to their cause as `causedBy: stepIndex`.

### 6.4 Screenshots

After each `click`, `submit`, `select` and route change, wait until the page settles: no in-flight `xhr`/`fetch` for 300 ms, capped at `settleMs` (default 2000 ms). Then take `page.screenshot({ type: "jpeg", quality: 70, animations: "disabled", mask })`. The `mask` locators come from config (`maskSelectors`, default `input[type=password]`). Store the screenshot as `shots/<n>.jpg` in the session. `fill` steps get no screenshot.

### 6.5 Raw artefacts (optional, default on, never committed)

- `context.tracing.start({ screenshots: true, snapshots: true })` → `raw/trace.zip`. Replay it with `npx playwright show-trace`.
- `recordHar: { path: raw/session.har, content: "omit" }`. HAR keeps headers and URLs, so it stays raw.
- `recordVideo: { dir: raw/ }`.

## 7. Session format

Location: `<workDir>/recordings/<yyyy-mm-dd>-<slug>/` (default `.kbx/recordings/…`, git-ignored):

```text
2026-12-16-create-project/
  create-project.kbx-session.json   scrubbed, canonical input for the journeys plugin
  shots/001.jpg …                   step screenshots (scrubbed by masking only)
  raw/trace.zip  raw/session.har  raw/video.webm   raw, never imported or committed
```

`*.kbx-session.json` (schema version 1):

```json
{
  "kbxSession": 1,
  "title": "Create project",
  "role": "admin",
  "baseUrl": "http://localhost:4200",
  "startedAt": "2026-12-16T15:40:02.120Z",
  "durationMs": 48210,
  "kbxVersion": "x.y.z",
  "marks": [{ "atStep": 1, "label": "Step 1: basics" }],
  "steps": [
    { "n": 1, "kind": "open",  "t": 0,    "path": "/projects/new", "title": "New project", "shot": "shots/001.jpg" },
    { "n": 2, "kind": "fill",  "t": 2310, "target": { "label": "Project name", "control": "name", "tag": "input" } },
    { "n": 3, "kind": "click", "t": 5120, "target": { "label": "Next", "role": "button", "tag": "button" }, "shot": "shots/003.jpg",
      "calls": [{ "method": "GET", "path": "/api/projects/check-name", "status": 200, "startT": 5180, "durationMs": 84 }] },
    { "n": 4, "kind": "see",   "t": 5400, "path": "/projects/new/details" },
    { "n": 5, "kind": "submit","t": 31050, "target": { "label": "Create project", "role": "button" }, "shot": "shots/005.jpg",
      "calls": [{ "method": "POST", "path": "/api/projects", "status": 201, "startT": 31090, "durationMs": 412 }] }
  ],
  "background": [{ "method": "GET", "path": "/api/notifications", "status": 200, "count": 9, "p95Ms": 61 }]
}
```

Rules: `t` is ms from Start; paths are route templates (`scrubPath`); no values, bodies, headers, hosts or query strings. Writing the same session twice gives the same bytes (sorted keys, fixed number formatting), so re-imports are quiet in Git.

## 8. Import into the KB

### 8.1 Step model

Extend `RawStep` with optional fields, keeping all existing producers valid:

```ts
type Timed = { t?: number; shot?: string };
type CallInfo = { method: string; path: string; status?: number; durationMs?: number; failed?: string };
// RawStep variants gain Timed; "call" gains durationMs, failed; click/submit gain calls?: CallInfo[]
```

- `parseSession(json, file)` → `RawJourney` with `source: "recording"`, `test: false`, and the role from the session.
- `parseHar` keeps `entry.time` as `durationMs`. `parseTrace` keeps a network resource's `time` and, for test runs, the action `startTime`/`endTime`. Both are additive.

`FlowStep` (stored in `attrs.steps`) gains optional `t`, `ms` (duration of the step's calls, summed or max), `status` and `shot` (asset path). Existing KB pages without them still render.

### 8.2 What the UserFlow page shows

Generated in the plugin's `journey` block, replacing the numbered list when timing data exists:

1. **Header line:** source, role, date, duration, steps, calls, slowest call.
2. **Step table:**

   | # | When | Step | Screen | Action | API | Status | ms | Shot |
   |---|---|---|---|---|---|---|---|---|
   | 3 | 0:05 | click "Next" | New project | ACT-… | GET /api/projects/check-name → API-… | 200 | 84 | ![](…/003.jpg) |

   IDs are links to KB pages; unmatched cells are marked as today ("not found in the KB").
3. **Sequence diagram** (Mermaid `sequenceDiagram`): participants User, each Page visited, API. One arrow per action and per call, with `status, ms` as the label. Mark-step labels become `Note over` lines.
4. **Screen flow** (Mermaid `flowchart LR`): one node per page in visit order; edges labelled with the action that moved between them.
5. **Background calls** table, collapsed under a toggle.
6. **Raw artefacts** note: the local path of `raw/trace.zip` and the `kbx record --open <session>` command. It is not a link into Git.

Screenshots are returned as plugin `assets` (`_assets/discovery.journeys/<flow id>/<n>.jpg`). They are written only when bytes change, so re-runs stay quiet. Config `record.screenshotsInKb: false` keeps them local only.

### 8.3 Ids, edges and evidence

- `UserFlow` id from the title, as today (`uniqueId`). Re-recording the same title replaces the flow's steps (producer-owned block) and keeps human notes.
- Edges as today: `navigates_to` pages, `performs` interactions, `calls` endpoints; a `Role` node `performs` the flow.
- `evidence.runtime: ["recorded in .kbx/recordings/<dir>/<file>"]`. Confidence 0.7: higher than a HAR import (0.6), because the actions are observed, not inferred.
- New attrs: `recordedAt`, `durationMs`, `role`, `baseUrl` (origin only; dropped if not localhost/test unless `record.keepBaseUrl`).

### 8.4 Where the session files are read from

The journeys plugin globs relative to `ctx.repo`. Add `record.dir` (default `<workDir>/recordings`) to the recordings it reads, resolved absolutely, so it works when the KB lives outside the app repo. Default glob: `**/*.kbx-session.json`.

## 9. Comparing with the code-derived KB

Add recorder-aware checks to `kbx verify` (thread or corroboration):

| Finding | Level |
|---|---|
| A recorded click matches no `Interaction` | warn: the code scan missed an action (dynamic template, third-party component) |
| A recorded call matches no `Endpoint` | warn: route the scan missed, or a call to an external API |
| A call returned ≥ 400 during a recorded happy path | warn |
| A recorded call is slower than the matching `NFR` target, or `record.slowMs` (default 1000) | note |
| An `Interaction` on a recorded page that the code says calls API X, but the recording shows API Y | warn |
| A `Page` with recorded flows gets `corroborated` evidence | pass |

These feed the review queue. A recording never changes a human-owned field.

## 10. Configuration

```jsonc
// kbx.config.json
"discovery": { "options": {
  "record": {
    "baseUrl": "http://localhost:4200",          // default: runtime.baseUrl
    "start": "npm run start:all",                // optional; reuse runtime.start
    "apiOrigins": ["http://localhost:3000"],     // Node API on another port
    "roles": [ { "name": "admin", "storageState": ".kbx/admin.json" } ],   // same shape as runtime.roles
    "dir": ".kbx/recordings",
    "trace": true, "har": true, "video": true,   // raw artefacts (local only)
    "screenshots": true, "screenshotsInKb": true,
    "maskSelectors": ["input[type=password]", "[data-sensitive]"],
    "correlateMs": 1500, "settleMs": 2000, "slowMs": 1000,
    "browser": "msedge"                          // same as runtime.browser
  },
  "journeys": { "recordings": ["**/*.kbx-session.json"] }
} }
```

Credentials follow the runtime plugin's rule: `${ENV}` placeholders only; values are never written.

## 11. Optional: backend timing

If the Node API uses OpenTelemetry (`@opentelemetry/sdk-node` with HTTP and DB instrumentation), the recorder can add a `traceparent` header to app requests (`context.route` with `continue({ headers })`). It then reads span durations for the API → DB hop from a local OTLP JSON file exporter (`record.otelFile`). The step table gets a "DB ms" column, and the sequence diagram gets a DB participant. This stays off by default and is not needed for the pilot.

## 12. Stage 2: recorded journeys at scale

Goal: a recorded session per module (Projects, Dashboard, Calendar…) without someone clicking.

### 12.1 Autopilot: start the app, ask only for login, then walk it

```bash
kbx record --auto                         # every module in the KB
kbx record --auto MOD-projects MOD-calendar --role admin
```

1. **Start.** Run `record.start` (or `runtime.start`) if set, wait for `baseUrl`, and launch a **headed** browser with the same capture as a manual session (§6).
2. **Login, only when needed.** Use a saved login if one exists (`.kbx/auth/<role>.json`, Playwright `storageState`) and is still valid. Otherwise open `baseUrl` and detect a login wall:
   - the app redirects to a route matching `record.loginPaths` (default `/login`, `/signin`, `/auth/**`, or the IdP's host for SSO);
   - the first page has a visible `input[type=password]`;
   - the first API calls return 401 or 403.

   When one is found, the panel switches to **"Log in as admin, then press Continue"**. Capture is paused, so nothing typed is recorded. Continuation is automatic once the URL leaves the login route and a non-401 API call succeeds, or the person presses Continue. kbx saves `storageState` to `.kbx/auth/<role>.json` (git-ignored), so the next run skips this step until the session expires. MFA and SSO work the same way, because the person does them by hand.
3. **Plan the walk from the KB.** For each module: its `PAGE` nodes and routes (parameter routes such as `/projects/:id` filled from links seen on list pages, or from `record.sampleIds`), menu and tab links, and `Interaction` nodes that only navigate or open something (tabs, accordions, menus, dialogs that close without saving).
4. **Walk each page.** Open it, wait for it to settle, and scroll in steps to the bottom so lazy-loaded parts and API calls fire. Take a screenshot per screen (viewport per scroll step, or a full page with `record.fullPage`). Open each safe tab, menu and dialog once, then close it.
5. **Safety.** Same guard as the runtime crawler: `POST`/`PUT`/`PATCH`/`DELETE` are recorded and **blocked** unless `runtime.testEnvironment: true` and `allowMutations: true`. Buttons matching `runtime.avoid` (logout, delete, pay, submit, save…) are never clicked. Forms are never submitted in autopilot. Workflows that create data, such as Create Project, come from reviewed journey tests (§12.2) or a manual recording.
6. **Write one session per module:** `<date>-auto-<module>.kbx-session.json` with `"mode": "auto"`, imported like a manual session. The KB gets a `UserFlow` per module walk, tagged `autopilot`, plus corroboration evidence on every page and API it reached. Pages it could not reach (blocked by role, broken route, needed data) are listed for review.
7. **Stop anywhere.** The panel stays on screen, with **Pause**, **Skip page** and **Stop**. Stop writes what was walked so far.

Autopilot adds walking, scrolling, on-demand login and per-module sessions on top of the headless `runtime` crawl. The crawl stays for CI, where no one is there to log in.

**Config additions**

```jsonc
"record": {
  "loginPaths": ["/login", "/auth/**"],
  "authDir": ".kbx/auth",          // saved logins per role, git-ignored
  "fullPage": false,
  "sampleIds": { "/projects/:id": ["demo-project-1"] },
  "maxPagesPerModule": 40,
  "pageTimeoutMs": 20000
}
```

**Implementation:** add `packages/discovery/src/record/autopilot.ts` (walk planner from KB nodes, login detection and wait, scroll and screenshot loop) as step 6b of §14. Test it against the sample app with a fake login page: the run pauses at login, resumes after it, and never sends a mutating request.

### 12.2 Generated journey tests (workflows that change data)

**Breadth:** the autopilot (§12.1) interactively, or `kbx discover -p runtime` with `roles` and `explore: true` headless in CI.

**Depth (new): generated journey tests**

1. `kbx journeys generate [FEAT-…|FLOW-…|MOD-…]` collects, for each feature: its pages and routes, forms and fields (`attrs.fields`), interactions (labels, test ids), rules and acceptance criteria.
2. The `generate` model route (Kiro via `kiro-writer`) writes one Playwright test per feature: the happy path, plus one test per acceptance criterion or rule that a UI action can break (for example a duplicate project name).
3. **Checked before writing**, as the features plugin does: every locator must use a label, role, test id or control name that exists in the KB facts; every route must match a `Page`; every awaited API must match an `Endpoint`. Tests that fail a check are listed with the reason, not written.
4. Written to `e2e/kbx/<feature>.spec.ts` with a header comment `// generated by kbx from FEAT-…; review before relying on it`. A person reviews and edits them; edited files are never regenerated over (hash stamp, as with narrative blocks).
5. `npx playwright test e2e/kbx --trace on` in a **test environment** (`runtime.testEnvironment: true`) with seeded data and role storage states.
6. `kbx discover -p journeys` imports the test files (`TestCase` + `UserFlow`) and the traces (`test-results/**/trace.zip`). With §8.1, they carry timings too.

Why tests rather than an agent clicking live on each run: they are deterministic, cheap to re-run after every change, reviewable, and they become the regression suite that `kbx agent run` can use as `agent.checks`.

## 13. Privacy and safety

- The KB gets only what §7 lists. Raw trace, HAR and video stay in `record.dir`, which `kbx init` adds to `.gitignore`. `kbx check` warns if any file under `record.dir/**/raw/` is tracked by Git.
- Screenshots can show personal data on screen. Masking is on for password fields by default; teams should record with test accounts. `screenshotsInKb: false` keeps screenshots local.
- Recording a non-local `baseUrl` prints a warning and requires `--yes` unless `runtime.testEnvironment` is true.
- The recorder never sends data off the machine. Stage 2 sends KB facts (names, routes, labels) to the configured model, as `-p features` does, and prints the usual cloud line.

## 14. Implementation plan

| # | Work | Tests (`packages/discovery/test/record.test.mjs`, `journeys.test.mjs`) |
|---|---|---|
| 1 | Export runtime helpers (launch, login, startApp); no behaviour change | Existing runtime tests pass |
| 2 | `session.ts`: types, deterministic writer, reader, scrubbing | Round-trip; byte-identical rewrite; values and query strings never present |
| 3 | `inject.ts`: panel, capture, history patch | Playwright test on a fixture page: Start → click → fill → route → Stop produces the expected events; panel clicks ignored; host page styles unchanged |
| 4 | `recorder.ts`: correlation, settle, screenshots, raw artefacts | Fixture app (extend `examples/angular-express-pg`): calls attached to the right step; background polling separated |
| 5 | Journeys: `parseSession`, timing fields, step table, sequence and flow diagrams, assets | Snapshot tests of the rendered block; old flows render unchanged |
| 6 | CLI `kbx record` (+ `--list`, `--import`, `--open`), config schema, `kbx doctor` line ("record: browser ok, headed") | CLI test with a stub browser |
| 7 | Verify checks (§9) | Unit tests per finding |
| 8 | Docs: README section, `docs/kiro-setup.md` step, CHANGELOG | — |
| 9 | Stage 2: `kbx journeys generate` with checks | Rejects locators not in KB facts; never overwrites edited tests |

| 6b | Autopilot (§12.1): login detection and wait, saved logins, walk planner, scroll and screenshot, per-module sessions | Sample app with a fake login: pauses, resumes, blocks mutations, one session per module |

Milestone A (pilot-ready): steps 1–6. Milestone A2: step 6b. Milestone B: step 7. Milestone C: step 9.

## 15. Acceptance criteria (pilot: Create Project)

- On the Angular + Node app running locally, `kbx record "Create project" --role admin` records the full multi-step flow. The panel does not shift or restyle any app element.
- The resulting `UserFlow` page lists every step, with ≥ 90% of clicks linked to `Interaction` pages and every API call linked to an `Endpoint` or flagged.
- The step table shows status and duration for each call; the sequence and screen-flow diagrams render in the studio and in Confluence (as code blocks).
- No typed value, request body, header, cookie or query string appears anywhere under `kb/`.
- Re-running `kbx record --import` on the same session changes no file.
- `kbx verify` lists any action or call the code scan missed.

## 16. Open questions

1. Should the recorder open a persistent browser profile (to reuse SSO sessions), or always a fresh context with `storageState`?
2. Should one session be allowed to cover several flows, split by Mark step, or always one flow per session?
3. Should screenshots go into the KB by default, or stay local until someone approves them?
4. For Stage 2, run generated tests in CI only, or also locally through `kbx journeys run`?

## Appendix: recording today with no new code

```bash
npx playwright codegen http://localhost:4200 --save-har=recordings/create-project.har
# check other options (e.g. --save-trace, --save-storage) with: npx playwright codegen --help
```

The Playwright Inspector window is the record/stop control. Save the generated script as `e2e/create-project.spec.ts`. The script holds the clicks; the HAR holds the API calls. Then:

```jsonc
"discovery": { "options": { "journeys": { "tests": ["e2e/**/*.spec.ts"], "recordings": ["recordings/*.har"] } } }
```

```bash
kbx discover -p journeys
```

The result is two `UserFlow` pages (one from the test, one from the HAR) without timings or screenshots, plus a `TestCase`. That is the gap this design closes.
