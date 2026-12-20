# Full chain on Documenso, and the fixes it led to (2026-12-18 to 2026-12-20)

The whole kbx chain run once, end to end, on a real app: code scan, autopilot and a recorded workflow, modules,
features, capabilities, services, page text, verify, the BRD/TDD sections, the document set with its diagrams, the
SDLC tree and OpenAPI. Then the problems the run showed were fixed and the affected steps run again, ending with a
generated journey test that passes against the running app.

Everything was local: Documenso (Rubriclab fork, commit 517dfec) built and started on this machine, Postgres from the
`embedded-postgres` npm package, the seeded test user, Ollama on CPU with qwen2.5:7b (writer) and qwen2.5:14b
(critic). No document sources were given (no intake), so business sections that need a source are TBD by design.

Snapshots of the outputs are in [e2e-full-documenso-2026-12-18](e2e-full-documenso-2026-12-18/).

## 1. The first run

| Step | Command | Time | Result |
|---|---|---|---|
| Code scan | `kbx discover` | 2 s | 118 pages, 44 documents |
| Autopilot | `kbx record --auto --role user --headless` | 30 s | 8 walks; not reached: login, signup, forgot password, `/` (redirects), reset (needs a token) |
| A workflow | recorder driven by a script ("Add a signer and rename profile"), then `kbx record --import` | 15 s | 11 flows in all |
| Modules | `kbx discover -p modules` | 4.5 min | 15 areas → 4 modules (13 areas grouped, 2 alone, 3 technical) |
| Features | `kbx discover -p features` | 46 min | 47 candidates → 18 proposed, 4 merged, 1 not a feature, 16 rejected |
| Capabilities | `kbx discover -p capabilities` | 18 min | 3 capabilities holding 14 features |
| Services | `kbx discover -p services` | 4 s | 7 services, 34 calls, 6 state moves |
| Page text | `kbx discover --enrich` | **2 h 13 min** | 125 summaries (6 refused), 15 use cases (3 refused), 7 component specs (2 refused) |
| Verify | `kbx verify` | 9 s | 230 checks: 202 passed, 10 warnings, 0 failed |
| Sections | `kbx discover -p docs` | 51 min | 71 sections: 20 written, 46 TBD, 5 refused |
| Documents | `kbx docs`, `kbx docs --layout sdlc`, `kbx export openapi` | 18 s | 72 documents, 143 SDLC files, 19 API operations |

Total: 4 h 13 min, almost all of it the 7B model on CPU, one call at a time. Every Mermaid diagram in the documents
(114 in 69 files) parses in Mermaid 12.

The refusals are kbx's checks doing their job: answers that guess ("appears to be", "likely"), name screen text that
is not in the code ("Yes", "Type,"), or are too long are not written.

## 2. What the run showed, and what was fixed

| Problem seen | Cause | Fix | Step |
|---|---|---|---|
| "Reset password" rejected: "its parts are not connected" | `/auth/reset` and `/auth/reset/:token` had no edge between them | a page and the page one route segment below it go together (the root page excepted) | features 1.4.1 |
| 4 "Design overview" sections refused: "a line longer than 400 characters" | a prose answer is one line, so the 400-character cap cut anything past ~65 words although 160 are allowed | the cap applies to list items; prose keeps its word limit | sections 1.0.2 |
| 8 warnings: `GET /api/auth/session` "matches no endpoint" | route matching skipped `ANY /api/auth/:param` (a Next.js API route) on its method | every-method handlers match any method; an exact method still wins | journeys 1.3.2 |
| A features rerun took 54 min and gave a different set (25 features, 16 gone) | the page summaries written by `--enrich` were in the prompt, so every prompt changed and missed the cache | the prompt holds code facts only; the docs say to run services, modules, features and capabilities before `--enrich` | features 1.4.2 |
| "Update user profile" filed under Stripe | the settings screen has no module of its own and the nearest-module tie went to Stripe by name | a feature lives in the module most of its parts declare | features 1.5.0 |
| "Sign documents" and "Sign a document" both proposed | the model put one of them in a bigger merge the critic rejected | a rejected merge still lets each of its features pair with a nearly-same-title feature tied by the code (judged and criticised again) | features 1.5.0 |
| "Navigate to settings", "Redirect users based on session" proposed as features | pages that load data counted as reads | a title that only leads somewhere, over code that only redirects or links, with no API among its parts, is navigation | features 1.5.0 |
| Journey test refused: no element labelled "Email" or "Name" | React fields with no handler (`<input {...register(...)}>`) were not scanned | `input`, `select`, `textarea` become actions labelled by their `<label>`, `aria-label` or placeholder | scan 1.6.0 |
| Journey test waited 30 s on `getByRole("link", "Open Source Waiver…")` | the document is a clickable table row; the model guessed "link" | roles come from the tag in the KB; a label known only from a recording becomes "a link, a button or its text" | journeys-generate 1.2.0 |
| `getByLabel("Email")` found nothing | Documenso's labels all say `htmlFor="name"`, so its inputs have no accessible name | a label fill falls back to the first field after that label and takes the newest row | journeys-generate 1.2.1 |
| The test waited for `POST …/recipients` that never came | the fields save on blur, and `fill()` does not blur | a fill whose API answer is awaited blurs the field | journeys-generate 1.2.1 |

Commits: 1abb8d3, 94ee268, 502fd52, 6b43942, dc0d402.

## 3. After the fixes

| Step | Time | Result |
|---|---|---|
| Features, from the new cache | 9 s (was 54 min) | nothing changed on a second run |
| Features, with the 1.5.0 tidying | 83 s | 17 features (was 20): the sign pair merged, the two navigation titles are no longer features |
| Capabilities | 4.5 min | 3 capabilities holding 15 of the 17 features |
| Verify | 3 s | 246 checks: 227 passed, **2 warnings** (was 10), 0 failed |
| Sections | 39 min | 19 written, 23 current, 28 TBD, 1 refused |
| Documents | 5 s | 73 documents, 117 diagrams, all parse |
| `kbx journeys generate FEAT-send-a-document` | 8–32 min | with qwen2.5:7b: refused by the checks every time (opens a page that needs an id, names a message the app never shows); with qwen2.5:14b (`--llm big`): 3 tests written |
| `kbx journeys run --role user --grep "Send a document"` | 5 s | **3 of 3 pass** in Edge (after applying the 1.2.1 rendering to the file written before it) |

The 2 verify warnings left are real: the recorded workflow's clicks on "Documents", the document row, "Add Signer" and
"Save" match no action from the code scan (a `<tr onClick>` and the custom `Button` component are not read), and one
walk got a 401 from `GET /api/documents/:id`.

The 28 TBD sections are the business sections that must come from a source (problem, value, scope, risks,
milestones); with no BRD or interview answers given, kbx writes TBD with a question instead of inventing them.

## 4. Still open

- **The 7B model as the writer of journey tests.** It ignores "start on a page without an id" and invents messages;
  the 14B model passes the checks. The profile used: `llm.profiles.big` routing every task to qwen2.5:14b.
- **Session recheck moved modules.** After `kbx journeys run`, the recheck asked the module critic again (the
  feature lists in its facts had changed). It rejected "Documents" (Dashboard, Documents, Signatures) as mixing
  "document handling with subscription management", and 4 modules became 2. The reason is grounded (the dashboard
  gates uploads on `useSubscription()`), but it weighs one shared check over the code's strong ties. Since then a
  critic's rejection must name things its facts hold, or it is asked again (see the changelog); that does not change
  this case.
- **The recheck is slow:** 29 min after a 5-second test run, mostly critic calls on merges and groupings.
- **Overlapping sign-up features:** "Sign up and display signup form" and "Sign up and manage user profile" are both
  model merges the critic accepted.
- **Generated tests are thin when messages are unknown.** The two negative tests ("empty email", "empty name") lost
  their invented error messages and now check only that the page saved. None of the three tests clicks "Send".
- **Plans are not cached.** Changing how tests are rendered means a new model call (8–32 min).
- **Scan gaps:** `onClick` on `<tr>` and on custom components.
- **`--enrich` is the bottleneck** (2 h 13 min for ~150 pages, one at a time).
