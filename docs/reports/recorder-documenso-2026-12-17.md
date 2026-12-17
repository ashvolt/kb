# Recorder chain on a running Documenso (2026-12-17)

The whole runtime chain run against a live app: record (autopilot and a person's workflow), import to UserFlow
pages, verify against the code, generate Playwright journey tests with a local model, run them with tracing, import
the runs. Everything local: Documenso (Rubriclab fork, commit 517dfec) built and started on this machine, Postgres
from the `embedded-postgres` npm package, the seeded test user, qwen2.5:7b through Ollama on CPU.

Snapshots of the outputs are in [e2e-recorder-documenso-2026-12-17](e2e-recorder-documenso-2026-12-17/).

## 1. What ran

| Step | Command | Time | Result |
|---|---|---|---|
| Code scan | `kbx discover` | 3 s | 24 endpoints, 19 pages, 41 components, 11 actions, 15 modules |
| Autopilot | `kbx record --auto --role user --headless` | 28 s | 8 sessions (one per module), imported as 8 flows; nothing changed in the app |
| A workflow | recorder driven by a script in place of a person (same capture) | 10 s | "Add a signer and rename profile": 11 steps, 5 calls, 2 messages, trace + HAR + video |
| Verify | `kbx verify` | 1 s | 10 recording warnings (below) |
| Features | `kbx discover -p features` | 44 min | 28 proposed features |
| Generate | `kbx journeys generate FEAT-update-user-profile FEAT-manage-document-recipients` | 22 min | 1 file, 2 tests; recipients refused (below) |
| Run | `kbx journeys run --role user` | 5 s | 2 passed in Edge; both runs imported as flows, TestCases verify the feature |

## 2. What a recording produces

The session folder (`.kbx/recordings/<date>-<title>/`) holds:

- `<title>.kbx-session.json`: the scrubbed session ([example](e2e-recorder-documenso-2026-12-17/add-a-signer-and-rename-profile.kbx-session.json)): each
  step with its time, the element (label, role, test id; never what was typed), the API calls it caused with status
  and duration, the messages the app showed, a screenshot name; background calls (polling) apart.
- `shots/NNN.jpg`: a screenshot after each step (password fields masked, the kbx panel hidden).
- `raw/trace.zip`, `raw/session.har`, `raw/page@….webm`: the Playwright trace, the HAR and the video. They stay on
  this machine (`.kbx` is git-ignored); `kbx record --open <session>` opens the trace viewer.

Import turns it into a UserFlow page ([example](e2e-recorder-documenso-2026-12-17/flows/FLOW-add-a-signer-and-rename-profile.md)):
a timed step table linked to the KB's pages, actions and endpoints, with the screenshots; a sequence diagram (user →
page → API, with times and the messages shown); a screen-flow diagram; the background calls; the pages the autopilot
could not reach; and where the raw files are.

## 3. What verify found in the recordings

- 4 recorded clicks match no action from the code scan: "Documents", the document row, "Add Signer", "Save".
  Documenso puts `onClick` on its own `<Button>` component and on table rows; the scan found 11 actions in all.
- `GET /api/auth/session` (next-auth's catch-all route) is not in the KB.
- `GET /api/documents/:id` answered 401 on the sign page (it expects a signer's token).
- The autopilot could not reach `/documents/:id/sign` (404) and `/documents/:id/signed` (500) without a signer's
  token, nor `/auth/reset/:token`; login, signup and forgot-password redirect a logged-in user.

## 4. Generated tests

[update-user-profile.spec.ts](e2e-recorder-documenso-2026-12-17/e2e/update-user-profile.spec.ts): the happy path
expects `PATCH /api/users` and the "Saved!" toast, which only the recording knew (the code scan finds no messages
in Documenso). One step was removed in review: the model clicked the "Full Name" field as a link (the checker now
refuses that). The second test ("fails due to empty full name") passes because Documenso accepts an empty name:
the test's title is wrong, and the app has no check there.

Recipients was refused: the model started on `/documents/:id/recipients` directly and used labels ("Email", "Name")
the KB does not have; the recorded walk-through shows the way in, but a 7B model did not follow it in two tries.

## 5. Fixed during the run

| Found | Fix | Commit |
|---|---|---|
| Sessions were not imported after recording | `--import`/`--no-import` shared one commander key; read the flag itself | e792c63 |
| Autopilot could not open `/documents/:id` (rows open by script, no links) | ids from the app's own JSON lists | e792c63 |
| Scripted login timed out (saved login made `/login` redirect) | clean context for a scripted login | e792c63 |
| `/_next/data/…json` counted as API calls | framework requests skipped | e792c63 |
| A field labelled "Full Name Email New Password" (Documenso reuses an id) | first `<label>` only | e792c63 |
| The kbx panel in screenshots | hidden while shooting | e792c63 |
| Model copied the prompt's example ("Create order") | placeholders only | b3cf516 |
| Features implemented by an API had "no screens" | screens through the actions and recordings that call the API | b3cf516 |
| Pages with an id had no way in for a test | recorded walk-throughs in the facts | b3cf516 |
| Every expected message invented | recorder keeps toasts/alerts; an invented message is dropped from a test that checks something else | b3cf516 |
| Playwright Test had no browser (kbx uses Edge) | `KBX_BROWSER_CHANNEL` | d192575 |
| Test-run flows titled from truncated folder names | title from the trace | d192575 |

## 6. Open

- The static scan misses actions on custom components and table rows (`onClick` on `<Button>`, `<tr>`): verify
  shows them as unknown.
- A 7B model on CPU takes 10–15 minutes per feature and follows a walk-through poorly; a bigger model (or Kiro)
  should do better.
- Test-run flows are plain step lists (no timings or screenshots yet), unlike recorded sessions.
- The recorder takes the screenshot when the step settles; a row added right after a click can be missing from it.

## Reproduce

```sh
git clone https://github.com/Rubriclab/documenso app && cd app && git checkout 517dfec
npm install && npm i --no-save @next/swc-win32-x64-msvc@13.2.4
# Postgres: embedded-postgres (npm) on port 54320, user documenso/password, database documenso
cp .env.example .env    # DATABASE_URL=postgres://documenso:password@127.0.0.1:54320/documenso, also in apps/web/.env
npx prisma migrate deploy && npx prisma db seed     # example@documenso.com / 123456789
cd apps/web && npx next build && npx next start -p 3000
kbx init   # then discovery.options.record: baseUrl, testEnvironment: true, roles: [{ name: "user", login: {…} }]
kbx discover && kbx record --auto --role user && kbx verify
kbx discover -p features && kbx journeys generate FEAT-update-user-profile && kbx journeys run --role user
```
