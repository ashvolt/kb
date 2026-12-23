# Running kbx with Kiro on another repository

This guide sets up kbx on a machine that has **Kiro (kiro-cli) but no local or cloud models**, and uses it to describe an application whose code lives in **a separate repository**.

You create two small files by hand. One command writes the Kiro agents, and kbx writes everything else.

kbx only reads your application's repository. The one exception is Step 27, which is optional and writes test files into it.

You don't write prompts. kbx builds the prompt for every task (for example "summarize this API from these facts") and sends it to Kiro. The two Kiro agents hold only fixed rules: answer only, use only the given facts, use no tools.

## The three folders

| | Folder | What it is |
|---|---|---|
| **A** | `C:\tools\kb` | kbx itself (cloned from github.com/ashvolt/kb and built) |
| **B** | `D:\work\my-app` | the repository to describe |
| **C** | `D:\work\my-app-kb` | the knowledge base (KB) and its configuration, a new git repository |

These paths are examples. Use your own wherever they appear below.

When you are done, C looks like this:

```
D:\work\my-app-kb\
    kbx.config.json                     you write it (Step 6): settings, including the path to B
    .gitignore                          you write it (Step 7)
    .kbx\kiro\.kiro\agents\
        kbx-writer.json                 kbx kiro init writes it (Step 8)
        kbx-critic.json                 kbx kiro init writes it (Step 8)
    .kbx\recordings\, .kbx\auth\       your recordings and saved logins (Steps 18 and 19), never committed
    intake\                             optional: your BRDs, notes, transcripts
    kb\                                 kbx writes it: the knowledge base
        _docs\                          kbx writes it: BRDs and TDDs, specs, HLD, LLD, UI spec, test strategy, openapi.json
```

---

## Part 1: Install the tools (once per machine)

### Step 1. Check the tools

Open PowerShell:

```powershell
node --version        # v22 or newer
git --version
kiro-cli --version
```

If `pnpm --version` fails, install it:

```powershell
npm i -g pnpm
```

### Step 2. Log in to Kiro and test it

```powershell
kiro-cli login
kiro-cli chat --no-interactive "Reply with OK"
```

It should print `OK`, and nothing else. If anything else is printed around it, keep the output; see [If something fails](#if-something-fails).

### Step 3. Get kbx and build it (folder A)

```powershell
git clone https://github.com/ashvolt/kb C:\tools\kb
cd C:\tools\kb
pnpm install
pnpm build
```

To update later, run `git pull`, then `pnpm install`, then `pnpm build` in `C:\tools\kb`.

### Step 4. Make the `kbx` command

Run these two lines in every new PowerShell window:

```powershell
$kbxBin = "C:\tools\kb\packages\cli\dist\bin.js"
function kbx { node $kbxBin @args }
```

Check that it works:

```powershell
kbx --version
```

To skip this in every new window, add the two lines to your PowerShell profile: run `notepad $PROFILE`, paste them, and save.

---

## Part 2: Create the KB folder (folder C)

### Step 5. Create the folder

```powershell
mkdir D:\work\my-app-kb
cd D:\work\my-app-kb
git init -b main
```

### Step 6. Write `kbx.config.json`

Create `D:\work\my-app-kb\kbx.config.json` (in Notepad or VS Code) with this content:

```json
{
  "repo": "D:/work/my-app",
  "kbDir": "kb",
  "workDir": ".kbx",
  "discovery": {
    "plugins": ["static"],
    "options": {}
  },
  "llm": {
    "localOnly": true,
    "profile": "kiro",
    "profiles": {
      "kiro": {
        "providers": {
          "kiro-writer": { "kind": "kiro", "agent": "kbx-writer" },
          "kiro-critic": { "kind": "kiro", "agent": "kbx-critic" }
        },
        "routes": {
          "summarize": "kiro-writer",
          "generate": "kiro-writer",
          "critique": "kiro-critic",
          "code": "kiro-writer"
        },
        "cloud": ["kiro"]
      }
    }
  }
}
```

What each setting does, and what to change:

- **`repo`**: the path to folder B. Change it to your repository.
  - Use forward slashes (`D:/work/my-app`) or double backslashes (`D:\\work\\my-app`).
  - A relative path such as `../my-app` also works. It is read relative to this file.
- **`"profile": "kiro"`**: every model step uses Kiro, so you never need `--llm kiro`.
- **`localOnly: true` with `"cloud": ["kiro"]`**: Kiro is the only service kbx may send data to. Any other cloud model is refused.
- **The two providers** are the writer and the critic (Step 8 creates their agents, Step 9b picks their models):
  - `kiro-writer` does the `summarize`, `generate` and `code` jobs: it proposes and writes.
  - `kiro-critic` does the `critique` job: it checks what the writer proposed. Keep `critique` on `kiro-critic`; pointing it at the writer means the model checks its own work.

Later steps add to `"options"`. When you reach them, the file grows to this (shown in full so you can compare; do not add it now):

```json
  "discovery": {
    "plugins": ["static"],
    "options": {
      "record": {
        "baseUrl": "http://localhost:3000",
        "roles": [{ "name": "user" }],
        "browser": { "name": "msedge" }
      },
      "capabilities": { "splitAbove": 9, "areasFrom": 10 }
    }
  },
```

- `record` (Step 18): where the app runs, the logins, and the browser (`msedge`, `chrome` or `chromium`). `kbx export` draws diagrams and prints PDFs with the same browser.
- `capabilities` (Step 20, optional): a capability in more than `splitAbove` workflows goes back to Kiro to be split; with `areasFrom` or more capabilities, Kiro groups them into business areas (`0` turns areas off). The values shown are the defaults.

### Step 7. Write `.gitignore`

Create `D:\work\my-app-kb\.gitignore` with this one line:

```
.kbx/
```

`.kbx\` holds caches, recordings of your application and saved logins. Never commit it.

### Step 8. Create the Kiro agents

From folder C, with the `kbx` command from Step 4 defined:

```powershell
cd D:\work\my-app-kb
kbx kiro init
```

Expected:

```
✓ agents kbx-writer, kbx-critic → D:\work\my-app-kb\.kbx\kiro\.kiro\agents
✓ kbx.config.json: profile(s) local added. Without --llm, runs use kiro as before.
```

This command:

- **Writes the two Kiro agents.**
  - `kbx-writer` writes the summaries, features and use cases.
  - `kbx-critic` checks them.
  - Both have no tools (`"tools": []`), so they can't read files or run commands. They only answer what kbx sends.
- **Adds a `local` profile** to `kbx.config.json`. You can ignore it on this machine. `"profile": "kiro"` stays, so Kiro is still used.
- **Leaves your `kiro` profile from Step 6 unchanged.**

Options:

| Command | When |
|---|---|
| `kbx kiro init --model <id>` | to write a model into both agent files (easier: `kbx kiro models --set` in Step 9b) |
| `kbx kiro init --model <id> --critic-model <id2>` | a different model for the critic, which catches more mistakes |
| `kbx kiro init --global` | to put the agents in `$HOME\.kiro\agents` instead, if Step 9 says the agent is not found |

### Step 9. Check that Kiro finds the agents

```powershell
cd D:\work\my-app-kb\.kbx\kiro
kiro-cli chat --no-interactive --agent kbx-writer "Reply with OK"
kiro-cli chat --no-interactive --agent kbx-critic "Reply with OK"
cd D:\work\my-app-kb
```

Both should print `OK`.

If kiro-cli says the agent is not found:

```powershell
kbx kiro init --global
```

Then run the two tests again from any folder.

### Step 9b. Pick the Kiro models

kbx asks kiro-cli which models your account may use and lets you pick one for each job:

```powershell
kbx kiro models          # the numbered list, and which model kbx's writer and critic use now
kbx kiro models --set    # asks: writer model, then critic model (a number, an id, Enter to keep)
```

- **Writer** (`kbx-writer`): proposes features, modules, capabilities and business areas (`kbx group`), reads your documents (`kbx ask <files>`), writes the glossary, summaries, use cases, BRD and TDD sections and the book's sections 1 to 3 (`kbx book`), reads the code of each workflow (`kbx understand`), writes journey tests.
- **Critic** (`kbx-critic`): accepts or rejects each proposed feature, module and capability (`kbx group`), drops claims about the code that its lines do not support (`kbx understand`), and checks summaries and screen descriptions against the code (`kbx verify --critique`). A different model than the writer catches more of its mistakes: pick a strong one here.
- Numbers in the book and the reports never come from either model.
- Without a pick, Kiro uses the agent's model or its own default (`chat.defaultModel`).
- The choice is saved in `kbx.config.json` (the `kiro` profile) and passed to every call as `kiro-cli chat --model <id>`.

Without questions, for scripts:

```powershell
kbx kiro models --writer 2 --critic claude-opus-4.6   # a number from the list, or an id
kbx kiro models --critic default                       # back to Kiro's default
```

For one run only, without saving:

```powershell
kbx --kiro-model auto discover --enrich
kbx --kiro-critic-model claude-opus-4.6 verify --critique
```

Model answers are cached per model, so after a change the model steps run again for the new model.

---

## Part 3: Describe the application

Run every command from folder C:

```powershell
cd D:\work\my-app-kb
```

The order matters, because each step uses what the ones before it found:

| Steps | What happens | Needs |
|---|---|---|
| 10–14c | Scan the code, find the services, check the result; technical debt and security reports | Nothing else: no model, nothing leaves the machine |
| 15 | Read your requirement documents, if you have any | Kiro (writer) |
| 16–17 | Propose features, group the code into modules | Kiro (writer proposes, critic judges) |
| 18–19b | Walk the running application, record your main workflows; speed report | The application running, a test login |
| 20–23 | Capabilities (and business areas), descriptions, BRD and TDD sections, the critic | Kiro, and your answers in Step 22 |
| 24–24b | Review; Kiro reads the code of each approved capability's workflows | You, then Kiro |
| 25–26 | Build the book and the documents, Word and PDF, commit | You |
| 27 | Generate and run journey tests (optional) | Kiro, a test environment |

**Step by step, the commands only** (each step below explains its command; run them in this order from folder C):

| # | Command | Result |
|---|---|---|
| 10 | in `C:\tools\kb`: `git pull`, `pnpm install`, `pnpm build` | the newest kbx |
| 11 | `kbx connect` | settings checked: Kiro writer and critic reachable, browser found |
| 12 | `kbx map` | pages, APIs, data, services from the code |
| 13 | `kbx docs`, `kbx export openapi` | first documents and `openapi.json` |
| 14 | `kbx verify`, `kbx check` | each page checked against the code |
| 14b | `kbx debt` | technical debt report |
| 14c | `kbx security` | security report (stays on this machine; the KB gets counts) |
| 15 | copy your documents into `intake\`, then `kbx ask intake\<file> ...` (only if you have documents) | business pages from your documents |
| 16 | `kbx group --only features` | features proposed |
| 17 | `kbx group --only modules` | modules proposed |
| 18 | `kbx watch --auto --role user` | every page walked, screenshots, timings |
| 19 | `kbx watch "Create project"` (once per main workflow, your own names) | your workflows, with business steps |
| 19b | `kbx sla` | speed report |
| 20 | `kbx group --only capabilities` | capabilities (and business areas from 10 capabilities) |
| 21 | `kbx book` | glossary, summaries, use cases, descriptions |
| 22 | `kbx ask`, then `kbx book`, then `kbx check --docs` | your answers to what the code cannot say; BRD and TDD sections filled |
| 23 | `kbx verify --critique` | the critic checks what Kiro wrote |
| 24 | `kbx review` (or `kbx studio`, Review queue) | you approve, correct or reject |
| 24b | `kbx understand` | how each approved workflow works, checked in the code |
| 25 | `kbx book`, then `kbx export book` | the book and capability pages; PDF and Word in `.kbx\exports` |
| 26 | `git add -A` and `git commit` | the KB shared |

`kbx status` at any point says which of these is done and what to run next.

Run Steps 11 to 14 first: they show whether kbx reads your code well, before any Kiro call.

**The commands of Part 3.** kbx builds the KB in eight steps, one command each. The guide's steps below use them:

| Command | What it does | Guide steps |
|---|---|---|
| `kbx connect` | settings, KB folder, checks Kiro and the browser | 11 |
| `kbx map` | reads the code: pages, APIs, data, services | 12 |
| `kbx watch` | walks the running app (`--auto`) or records a workflow; the only step that logs in | 18–19 |
| `kbx group` | features, modules and capabilities, for you to approve | 16, 17, 20 |
| `kbx understand` | Kiro reads the code of each workflow of the approved capabilities; every claim is checked against the code | 24b |
| `kbx verify` | checks every page against the code and the recordings | 14, 23 |
| `kbx ask` | the questions the code cannot answer; with files, reads your documents | 15, 22 |
| `kbx book` | glossary, summaries, use cases, BRD and TDD sections, documents, `openapi.json` | 21, 22, 25 |

At any time, **`kbx status`** shows where each step stands (done, partly, to do, again because something changed since) and the command to run next. The older commands (`kbx discover`, `kbx record`, `kbx interview`, `kbx intake`, `kbx docs`) still work and print which step they belong to now.

### Step 10. Update kbx

Get the latest kbx (folder A):

```powershell
cd C:\tools\kb
git pull
pnpm install
pnpm build
cd D:\work\my-app-kb
kbx version
```

`kbx version` shows the kbx version, the commit it was built from and the version of each step. The changes are listed in `CHANGELOG.md` in folder A. Include its output when you report a problem.

**If you described this repository before,** you normally don't need to start again. Run the steps from Step 12 on: kbx updates its pages, keeps your edits and reuses Kiro's earlier answers. Pages it no longer finds are marked `stale` for you to retire in Step 24.

**To start again from nothing,** commit C first, then delete the KB:

```powershell
Remove-Item -Recurse -Force kb
```

- **Lost:** everything in `kb\`, including pages you edited, your approvals and rejections, and your interview answers. Copy `kb\_assets\interview\answers.md` somewhere first to keep the answers.
- **Kept:** `kbx.config.json`, `.gitignore`, `intake\` and `.kbx\`.
- **Don't delete `.kbx\`.** It holds your recordings, which can't be made again without redoing them, and Kiro's cached answers. After Step 17, `kbx record --import` puts the recordings back into the KB.

### Step 11. Check the setup

```powershell
kbx connect
```

With `kbx.config.json` already written (Step 6), this only checks the setup (the same as `kbx doctor`). In an empty folder it writes `kbx.config.json` and `kb\kb.yaml` first.

Look for these lines:

```
✓ config: D:\work\my-app-kb\kbx.config.json
  repo: D:\work\my-app
  llm profile: kiro
  localOnly: true, except approved cloud service(s): kiro
  summarize  kiro-writer (cloud) reachable
  generate   kiro-writer (cloud) reachable
  critique   kiro-critic (cloud) reachable
  code       kiro-writer (cloud) reachable
```

- **`repo` shows the wrong folder:** fix `repo` in `kbx.config.json`.
- **A route says `unreachable`:** kiro-cli is not on your PATH, or you are not logged in. Go back to Step 2.

### Step 12. Scan the code and find the services

```powershell
kbx map
```

This runs `kbx discover -p static services`: the code scan, then the codebases the repository holds and how they connect.

Expected:

```
created kb\kb.yaml (product "my-app"; rename it there)
✓ discovery.static brownfield files=… endpoints=… uiRoutes=… components=… apiCalls=… entities=…
✓ documents: … written, 0 unchanged (kb\_docs)
✓ discovery.services brownfield services=… cross-calls=… calls found=… state moves=…
```

Check that the counts look like your application:

- **`endpoints`** should be about the number of API routes you have.
  - If it is much lower, some routes probably ended up with the same path (`/`, `/:id`), because kbx could not see where their router is mounted. Note the pattern and report it.
  - `kbx ls -t Endpoint` lists what was found.
- **`entities`** counts your tables or models, from migrations (`.sql`), ORM models and schema files.
- **`services`** counts the codebases in the repository: a web app, an API, a worker, shared packages. This step also links screens to the APIs they call through shared helpers, so run it before Step 16.
- **Other files:**
  - Open `kb\index.md` to see what was found: APIs, pages, components, user actions and data.
  - The product name comes from B's folder name. To rename it, edit the `product:` line in `kb\kb.yaml`.

### Step 13. Write the documents and the API description

```powershell
kbx docs
kbx export openapi
```

- `kb\_docs\` gets the composed documents, listed in Step 25.
- `kb\_docs\openapi.json` describes every API: parameters, request body fields, the server's checks, and responses.
  - If the team already has an OpenAPI or Swagger file, compare it with the code: `kbx export openapi --compare path\to\openapi.json`.

### Step 14. Check what was found

```powershell
kbx verify
kbx check
```

- **`kbx verify`** checks every page against the code.
  - It ends with a line like `checked 376 pages, 661 checks: 516 passed · 4 warnings · 0 failed · 141 notes`.
  - It may say `no runtime crawl yet`. That is expected here.
  - The warnings are worth reading. For example, an insert that leaves out a required column, or a call from the UI to a path no API has.
- **`kbx check`** validates the KB against the format specification.

### Step 14b. Technical debt report

```powershell
kbx debt
```

It reads the code and the package files, with no model and without the network, and writes `kb\_reports\debt.md` (and `debt.json` beside it). Each problem is one finding, ranked on the report's own scale:

| Level | When |
|---|---|
| Critical | a framework the app is built on gets no more fixes (AngularJS 1.x, Vue 2) |
| High | a deprecated package (request, node-sass, tslint, protractor); a very large file or circular imports in code that changes often |
| Medium | large files (over 1000 lines), circular imports, copied blocks of 40 lines or more, workflows that change data and have no test, one package at different major versions |
| Low | packages no file imports, TODO and FIXME notes, endpoints nothing calls, reading workflows without a test |

It checks: packages in `package.json` that no file imports (in a workspace, an import from any of its packages counts), one package at several versions across the packages, packages and frameworks that are no longer supported, files over 1000 lines, files that import each other in a circle (`import type` does not count), blocks of 12 or more lines copied between files, TODO, FIXME, HACK and XXX notes per folder, features without a test (from the KB), and endpoints no screen, recording or test calls (webhooks, callbacks and health checks are left out).

**Ranked by what fixing costs.** Each finding has an effort (small, medium, large) and, in a git repository, how often its files changed in the last 12 months. Code that changed 12 times or more moves one level up; code nobody changed in a year moves one level down. Within a level, what changes most comes first.

**Outdated packages, only when you ask:** `kbx debt --online` asks the npm registry for each package's latest version and whether it is deprecated. Only public package names are sent: scoped packages (`@company/name`) only when `package-lock.json` says they come from the public registry. A later run without `--online` keeps what the registry said, with its date.

Decisions work as in the speed report: `kbx debt set DEBT-1a2b3c4d --status accepted --note "…"`, `--level low`, `--status fixed`. Python, Java and other languages are read for large files, copies and notes; their packages are not checked yet.

### Step 14c. Security report

```powershell
kbx security
```

It reads the code, the package files and the lockfile on this machine, with no model and without the network. **The full report stays on this machine**, in `.kbx\reports\security.md` (not committed): it says where problems are. The KB gets only the counts, in `kb\_reports\security-summary.json`. Secrets are reported as their kind, file and line, never their value. It is not an antivirus and not a penetration test: it points at what a person should look at.

| Level | When |
|---|---|
| Critical | a secret or private key (AWS, GitHub, Stripe live, Google, Slack, npm, private key blocks…) in a file git tracks; an install script that downloads or runs something from outside |
| High | a package name one letter off a popular one (`lodahs`); a download over plain http; code that runs a decoded string (`eval(atob(…))`); an endpoint that changes data with no access check in its handler; a `.env` file in git; a known vulnerability |
| Medium | packages that run a script when installed; packages from git or a tarball; a secret in a file git does not track; long encoded strings in code |
| Low | packages from a registry other than npm's; endpoints that read data with no access check; password-like values in tests and example files |

Access checks: an endpoint is judged only when the scan found checks in other endpoints' handlers. A check in a middleware or router is not seen: accept such a finding with a note.

**Known vulnerabilities, only when you ask:** `kbx security --online` asks OSV.dev about the exact versions in the lockfile. Only public package names and versions are sent; packages from your company's registry are not. Later runs keep the answers, with their date.

**Your company's scanner:** `kbx security --import results.sarif` adds the results of Snyk, Semgrep, CodeQL, Trivy or any tool that writes SARIF, and `npm audit --json > audit.json` files. They are kept on this machine and replaced when the same tool is imported again.

`kbx security --share` also writes the full report to `kb\_reports\security.md`, to commit it. Do it only if everyone who can read the repository may know where the problems are. Decisions work as in the other reports (`kbx security set SEC-… --status accepted --note "…"`) and are kept by id only.

### Step 15. Add requirement documents

**No documents? Skip to Step 16.** The running application (Steps 18 and 19) shows how the product is used, and the interview (Step 22) asks you for the goals and rules the code can't show.

If you have BRDs, PRDs, plans, notes or meeting transcripts:

1. Create the folder:

   ```powershell
   mkdir D:\work\my-app-kb\intake
   ```

2. Copy your files into `D:\work\my-app-kb\intake\`. Supported formats:
   - Markdown (`.md`)
   - text (`.txt`)
   - Word (`.docx`)
   - PDF (`.pdf`) with selectable text; a scanned PDF needs OCR first
   - meeting transcripts (`.vtt`, `.srt`)
3. Run this, naming your files:

   ```powershell
   kbx ask intake\REQUIREMENTS.md intake\implementation-plan.pdf
   ```

This is the first Kiro run (or Step 16, if you skip this one). You will see a line like this, which is expected:

```
☁ generate: data for this step goes to kiro (provider "kiro-writer")
```

How intake handles a document:

- Each item proposed from a document must quote it. Made-up quotes are rejected and listed on the document's Source page, with the model's open questions.
- A long document is sent in parts.
  - If the model loops on a part, kbx splits that part in half and asks again.
  - If a part still fails, the step changes nothing. The answers that worked are cached, so running the same command again continues where it stopped.
- To send smaller parts, add this to `discovery.options` in `kbx.config.json`:

  ```json
  "intake": { "chunkChars": 4000 }
  ```

### Step 16. Propose features

```powershell
kbx group --only features
```

Check that features appear in `kb\` and that no errors are printed. Note how long it takes.

Each feature gets a kind from its code (access, workflow, change, system, read), and pieces of one goal are merged when the code supports it. Everything is `proposed` until you approve it in Step 24.

**Faster: split the work across several Kiro instances.** The model steps send many calls, one per module or page. kbx runs 3 kiro-cli processes at once by default; the progress line shows `features 23/80 (3 running)`. To choose the number for one run:

```powershell
kbx group --only features --jobs 4
```

or for every run, in `kbx.config.json`: `"llm": { "concurrency": 4, ... }`. The result is the same whatever the number. More is faster until Kiro's rate limit: when Kiro answers "too many requests", kbx waits and retries by itself (shown in the debug log). If that happens often, use a lower number.

### Step 17. Group the code into modules

```powershell
kbx group --only modules
```

The scan cuts the code into small areas by URL (`login`, `signup`, `sessions`). This step groups them into modules ("Authentication"), and the BRDs and TDDs are written per module. It uses the features, so run it after Step 16. The code decides the groups; Kiro only names them.

**If you followed an older version of this guide** and have just finished its Step 16, run `kbx discover -p services` first (new in Step 12), then continue here.

### Step 18. Let kbx walk the running app

Steps 18 and 19 open the running application in Edge or Chrome. They need no requirement documents. If you can't run the application, skip to Step 20: everything else still works, but it rests on the code alone.

1. Tell kbx where the app runs. In `kbx.config.json`, replace `"options": {}` with:

   ```json
   "options": {
     "record": {
       "baseUrl": "http://localhost:3000",
       "roles": [{ "name": "user" }]
     }
   }
   ```

   `baseUrl` is the address you open in the browser. `roles` names the login to use; add one entry per kind of user (`admin`, `user`).

2. Start the application the way you normally do, and leave it running.

3. In a second PowerShell window:

   ```powershell
   cd D:\work\my-app-kb
   kbx watch --auto --role user
   ```

4. If the app asks for a login, log in in the browser that opens, then press **Continue**. Nothing is recorded while you log in. The login is kept in `.kbx\auth\user.json` and reused while it works.

kbx then visits each module's pages, opens tabs, menus and dialogs, and takes screenshots (they stay on your machine). It never submits a form, and it blocks requests that would change data.

At the end it lists the pages it could not reach, and why:

| Reason | What to do |
|---|---|
| turned away (sent to the login page) | The login has expired, or this role may not open the page. Run again, or use another role |
| needs an id (`/orders/:id`) | Give one in `record`: `"sampleIds": { "/orders/:id": ["42"] }` |
| HTTP 500 or 404 | Open the page yourself: the app, or its database, has a problem |
| the login page is not recognized | Name its path in `record`: `"loginPaths": ["/my-login"]` |
| after the login the pages ask for it again, or stay empty | Look for `blocked POST /api/…` lines: a call the app needs to get its token or read its data. Allow it in `record`: `"allowPosts": ["/api/that/path"]`. The `login saved` line says what was kept (names only) |
| pages walked or shot before they finish loading | In `record`: `"busySelectors": [".app-loader"]` (your app's loading indicator), or `"readySelector": "text=Dashboard"` (shown only when ready); a slow app: `"settleMs": 20000` |
| the watch window looks unlike your browser: page cut off, buttons below the screen, zoom odd | Update kbx (record 2.5.3 or later): the window opens maximized and the page follows it. If `record.browser.viewport` is set to a size, remove it, or set one that fits your screen |

**Microsoft or company login.** Log in in the browser that opens, on Microsoft's page, as you always do. kbx waits until your app is back. If you have to log in on every run, or kbx does not notice that you are logged in, add this to `record` (use a text your app shows only when logged in):

```json
"browser": { "name": "msedge", "profile": true },
"loggedIn": "text=Sign out"
```

More browser settings: section 5.6 of [how-to-use.md](how-to-use.md).

To walk one module only: `kbx record --auto MOD-orders --role user`.

**Running it again.** The same command walks only what is missing: pages never recorded, pages whose code changed, pages that failed last time. Your own recordings (Step 19) count too. To see the list first:

```powershell
kbx record --auto --dry-run --role user
```

After a change in data, settings or server code, which kbx cannot see in a page's code, add `--full` to walk everything. Keep the `.kbx\recordings` folder: the flow pages are built from it.

### Step 19. Record your main workflows

The walk in Step 18 shows which screens open. It does not show how people work, so its walks don't count as evidence when kbx groups features. Record the 3 to 5 workflows that matter most:

```powershell
kbx watch "Create project"
```

(`kbx watch` is the new name of `kbx record`; both work, with the same options.)

1. A browser opens with a small kbx panel. Log in if needed.
2. Press **Start**, do the workflow, then press **Stop**. Nothing is recorded before Start.
3. If the workflow opens a new tab or window, continue there. Go back, switch or close tabs as you normally would: kbx records which tab each step was in. The panel is in every tab.
4. Repeat the command with another name for the next workflow.

If the application sends you to another site (payment, single sign-on), kbx records only the site's name. If that site belongs to your application, add it to `record` first: `"appOrigins": ["https://billing.example.com"]`.

**What you do while recording really happens in the application.** Use a test environment and a test account. If the app is not on your machine, kbx refuses until you add `--yes`.

Each recording becomes a page in `kb\functional\flows\` with its steps, what was entered (masked), what changed on the screen, API calls with timings and field names, and diagrams. kbx then checks the features and modules again against it. This mostly reuses Kiro's earlier answers. Features you approved are only flagged, never changed.

```powershell
kbx record --list                 # what is recorded
kbx record --open create-project  # the full trace of one recording
```

To read a recording as a report, run `kbx studio`, open **Runtime**, and select **Report**. Switch between **Business** and **Developer**, and between **Real values** and **Masked**. To name the parts of the report yourself, press **Mark step** in the panel while recording.

**What is stored:**
- **On your machine only,** in `.kbx\recordings\`: the real values you entered, the data the API sent and returned, screenshots, the raw trace, network log and video. Never commit them.
- **In the KB, which you commit:** masked values (`j***@x.com`), the names and types of API fields, what changed on the screen. No screenshots, unless you set `"screenshotsInKb": true` in `record`.
- **Nowhere:** passwords and payment fields. If you use one while recording, kbx does not keep the trace and network log either, and `--open` has nothing to show. Log in before you press **Start**.
- **If the application holds real customer data,** read the new pages in `kb\functional\flows\` before you commit them. kbx masks names it saw in API answers or that you typed; a name it cannot recognize can remain. `"valuesInKb": "none"` leaves entered values out completely.

### Step 19b. Speed report

```powershell
kbx sla
```

It reads the recordings in `.kbx\recordings` and writes `kb\_reports\sla.md` (and `sla.json` beside it). Each problem is one finding, ranked on the report's own scale:

| Level | When |
|---|---|
| Critical | a call failed (5xx, no answer) or timed out in a workflow recorded by a person |
| High | over twice the target, or a failure during a walk |
| Medium | over the target |
| Low | close to the target (from 80% of it) |

Targets: an API call within 1 s, a screen ready within 2 s after a step. An NFR linked to an endpoint ("p95 < 3 s") is that endpoint's target. To change the defaults, add to `kbx.config.json`: `"sla": { "apiMs": 800, "screenMs": 1500 }` (also `closeRatio`, `shift`, `longTaskMs`).

What it measures, per step of a recording: how long until the screen was ready (the step's calls answered and the screen stopped changing), each API call's time, a full page load (first byte, first paint, largest paint), the files downloaded, long tasks (the page's script blocking the browser), and how much the screen moved by itself (layout shift). For a slow step it lists the likely causes it measured: calls made one after another, a slow server answer, the same call asked several times (for example `GET /api/users/me` four times on each settings screen), large or slow downloads, a busy script, drawing that went on after the data arrived. Each finding has a suggested fix and the recording steps that show it.

**It is a local measurement:** the app ran on this machine or a test system, with the recorder running. It shows where the time goes; production can be faster or slower. Only the newest recording of each workflow counts, and for each screen the newest walk that shows it. Recordings made before this version have API times only: walk again (`kbx watch --auto --full`) for screen times.

To keep a decision about a finding (it is kept in `kb\_reports\decisions.json` for the next runs):

```powershell
kbx sla set SLA-3f2a9c1b --status accepted --note "known, fixed in the next release"
kbx sla set SLA-3f2a9c1b --level low          # your own level; --level measured goes back
kbx sla set SLA-3f2a9c1b --status fixed       # or ignored, open
```

The report holds route templates, button labels (masked like the flow pages), call names and times: no values, no API data, no screenshots.

No model is used and nothing leaves the machine.

### Step 20. Group features into capabilities

```powershell
kbx group --only capabilities
```

`kbx group` without `--only` runs all three (features, modules, capabilities) in order; answers Kiro gave before are reused.

Kiro proposes what the business can do ("Document signing", "Billing"), and kbx checks each group against the code and your recordings. There is one BRD per capability. Run it after Step 19, so the recordings count.

- A capability whose features take part in more than 9 of your workflows goes back to Kiro once to be split. If it is still that big, its page says "Could be split".
- With 10 or more capabilities, Kiro also groups them into **business areas** ("Sales", "Finance"). They wait in the review queue like the capabilities (Step 24). To change the limits, set `"capabilities": { "splitAbove": 9, "areasFrom": 10 }` under `discovery.options` in `kbx.config.json`.

### Step 21. Summaries, use cases, the system overview and screen descriptions

```powershell
kbx book
```

This is the long step: a medium-sized application takes a few hundred Kiro calls. It writes:

- the glossary first: the words of your application (its data and roles, at most 60) with a plain definition each, so every later page uses them the same way. Your own terms (from `kbx ask` or the interview) are kept as you wrote them;
- a plain-language summary of each page (not of single buttons or tests);
- a use case per feature: actor, preconditions, main flow, alternative flows, outcome;
- the system overview for the BRD and HLD;
- a "How it works" description of each screen with user actions;
- the BRD and TDD sections, and the documents in `kb\_docs\` with `openapi.json`.

Each answer is checked before it is written. An answer that names a screen, button, message, API path or status code the facts do not contain is refused, and the model gets one more try.

Each page is written for its readers. Business pages (capabilities, features, workflows, screens, the BRD and the book) are for people who never saw the code, so an answer with class, file, table or column names, API paths or HTTP methods is asked for once more. Pages about the code (components, APIs, data, modules, the TDD) name things exactly, for developers.

**Every statement names its source.** Each sentence of a BRD or TDD section written from the KB ends with links to the KB pages it comes from, for example "Signers get an email when a document is sent ([Send document](...))." TDD sections also name the config files. kbx checks the links before it writes. A link to something the writer was not shown refuses the answer. A sentence with no source is refused the first time, and dropped if the second answer still has one. In the documents and on Confluence, the links open those pages.

**Your house style (optional).** Add it to `kb\kb.yaml` and every writer follows it: summaries, sections, overview, use cases and the glossary:

```yaml
style:
  spelling: british          # or american
  tone: formal               # or plain, or a few words of your own
  prefer: { customer: client }   # always "client", never "customer"
  avoid: [simply, obviously]
  notes: "Short sentences. Name the role, not 'the user'."
```

An answer that uses a word you ruled out is asked for once more. Names of pages that hold the word, such as a "Customer portal" screen, stay as they are. After you change the style, run `kbx book` (sections) and `kbx book --force-enrich` (summaries).

**More for Kiro.** With Kiro, each section's writer gets up to 30000 characters of facts and 150 pages of a kind (other models: 10000 and 60), and `kbx understand` shows 1500 lines of each workflow (other models: 700). If the sections on a big application still miss screens or rules, raise the limits in `kbx.config.json`:

```json
"discovery": { "options": { "docs": { "maxFacts": 60000, "perKind": 300 }, "understand": { "maxLines": 3000 } } }
```

Larger limits make each call slower and use more of your Kiro allowance.

A KB written before `kbx version` listed sections 2.0.0: the prompts changed, so `kbx book` writes the BRD and TDD sections again. To write the summaries again in the new voice too: `kbx book --force-enrich` (a few hundred Kiro calls).

If the step stops partway (a timeout, a usage limit), run the same command again. Answers already received are cached and not asked for again.

### Step 22. Say what the code cannot, and fill the BRD and TDD

Code and recordings show what the application does, not why. Goals, users, rules and acceptance criteria come from your documents (Step 15) or from you:

```powershell
kbx ask                    # answer what you can; "skip" leaves a question, "quit" stops
kbx book                   # writes the BRD and TDD sections again with your answers
kbx check --docs           # lists the sections that are still empty or TBD
```

- `kbx interview` uses no model. Your answers are kept in `kb\_assets\interview\answers.md`. `kbx interview --list` shows the open questions.
- Business sections are written only from your documents and answers, and must quote them. What no source covers stays **TBD**, with a question. Answer it and run the three commands again.

### Step 23. Check the results with the critic

```powershell
kbx verify --critique
```

The critic compares each summary with the code it describes, and each screen description with the actions found in that screen's code. `verify` also compares your recordings with the code: actions or calls the scan did not find, failed calls, slow calls.

If some checks fail, the command ends with exit code 1. That is normal: the failures go to the review queue.

### Step 24. Review

```powershell
kbx review                       # list what waits for you
kbx review approve 'FEAT-*'      # accept proposals (an id or a pattern; also 'MOD-*', 'CAP-*')
kbx review reject FEAT-some-id   # turn one down; it is not proposed again
kbx review verify API-some-id    # confirm a machine-written page is right
kbx review deprecate FEAT-old    # retire a page marked stale (no longer found)
```

Or review in the browser:

```powershell
kbx studio                       # then open http://localhost:4321
```

The left menu has four parts: **Read** (the book, the capability pages, the other documents), **Reports** (speed, technical debt, security: set a finding's status, level and note there), **Explore** (the graph, coloured by what shows each feature working, and the lenses) and **Work** (review queue, board, interview). Security shows where problems are only when the studio runs on the machine that ran `kbx security`; with `--host` it shows the counts.

Start with the three lenses under **Explore**:

| View | Shows |
|---|---|
| **Business** | Capabilities and their features, and what shows each one working: tested, test failing, recorded, walked, or no runs |
| **Technical** | Services and what they depend on; modules with their screens, components, APIs and data |
| **Runtime** | Your recordings, the walks and the test runs, each opening as a page with its steps. **Report** opens the workflow report: **Business** for analysts and managers, **Developer** for every event and API call |

To let other people on your network open the studio from your machine:

```powershell
kbx studio --host 0.0.0.0 --token pick-a-long-secret
```

It prints a link with your IP and the token, for example `http://192.168.1.20:4321/?token=pick-a-long-secret`. Send that link to the people you want. Anyone who has the link can edit the KB, so share it only with them. Without `--token`, a new token is made at each start and old links stop working. The first time, Windows asks whether to allow Node.js through the firewall. Allow it for **Private** networks only. If others still cannot connect, open the port: `New-NetFirewallRule -DisplayName "kbx studio" -Direction Inbound -Protocol TCP -LocalPort 4321 -Action Allow -Profile Private` (in an administrator PowerShell).

### Step 24b. Let Kiro read the code of each workflow

After you approve capabilities in Step 24:

```powershell
kbx understand
```

For each workflow of an approved capability, kbx sends Kiro the code the workflow touches (its screens, actions, APIs and data; 700 lines at most) and Kiro writes what happens, which rules apply, what is stored and who may do it. Each claim names a file and lines. kbx keeps it only when the code Kiro copied is really on those lines; the critic then drops what the lines do not support. The result is a "How it works in the code" section on each workflow and capability page, and `kb/_understand/understanding.md`.

This step sends code to Kiro: excerpts, with secret-shaped values masked. `.env` files, keys, tests and anything outside the repository are never sent, and Kiro has no tools to open files. Run it again after the code changes; unchanged workflows reuse Kiro's earlier answers.

### Step 25. Build the documents again

```powershell
kbx book
```

`kbx book` reuses every answer Kiro gave before; only what changed is written again.

The documents now include the business items, use cases, recordings and descriptions. They are written to `D:\work\my-app-kb\kb\_docs\`. Start with `book.md`:

| File | Document |
|---|---|
| `book.md` | The book: the whole application in one narrative of a few pages (what it is for, what people can do, how it is built, how well it works, what is not known yet, next steps), with the data in its appendix. Numbers come from the KB and the reports, never from Kiro; security as counts only |
| `capabilities\<id>\index.md` | Each capability in seven parts: overview, workflows, requirements, design, proof, health, gaps |
| `application\brd.md`, `application\tdd.md` | Short product BRD with a map of all documents; application technical design |
| `services\<id>\tdd.md` | Technical design of each service |
| `capabilities\<id>\brd.md` | Business requirements of each capability |
| `modules\<id>\brd.md`, `tdd.md` | Business requirements and technical design of each module |
| `modules\<id>\features\<id>\brd.md`, `tdd.md` | The same for each feature |
| `brd.md`, `tdd.md` | Business requirements and technical design, whole product in one file |
| `functional-spec.md` | Functional specification: each feature with its use case |
| `hld.md` | High-level design |
| `lld.md` | Low-level design: each API's parameters, responses and access checks; data dictionary |
| `ui-spec.md` | UI specification: each screen, what the user can do there, and the checks its forms make |
| `wbs.md` | Work breakdown |
| `traceability.md`, `traceability.csv` | Traceability: requirement → feature → screen and API → data → test |
| `test-strategy.md` | Test strategy and test scenarios |
| `openapi.json` | OpenAPI 3.1 description of the APIs |

If the `application`, `services` or `modules` folder is missing, your KB was started with an older kbx and its `kb\kb.yaml` lists the documents of that time. Add these lines under `docs:` and run the step again:

```yaml
  - brd-product
  - tdd-application
  - tdd-service
  - brd-module
  - tdd-module
  - brd-feature
  - tdd-feature
```

In the documents, _(proposed)_ or _(draft)_ after a link means nobody has approved that item yet, _(drafted)_ marks a section Kiro wrote, and **TBD** means no source covers it.

Diagrams with more than 15 boxes are cut into an overview and smaller diagrams, so each one can be read.

**Word and PDF** for people who do not use the studio:

```powershell
kbx export book                       # the book and every capability page, as PDF and Word
kbx export doc brd.md tdd.md -f docx  # any documents from kb\_docs, in this order
kbx export report FLOW-<id>           # one workflow report (ids: kbx studio, Runtime)
```

The files are written to `D:\work\my-app-kb\.kbx\exports\` (not committed). `--out <folder>` writes them elsewhere. They use the masked values from the KB. `kbx export report FLOW-<id> --real` puts the real values in, from this machine's recording: keep such a file on this machine.

In the studio, **Edit template** on a document opens its template as text, so you can change headings, wording and which tables it shows. Saving writes the KB's own copy in `kb\_templates\`, used from then on; **Back to built-in** removes it. The content still comes from the KB.

### Step 26. Commit the KB

```powershell
git add -A
git commit -m "kb: my-app described"
```

- **Committed:** `kbx.config.json`, `.gitignore`, `intake\` and `kb\`.
- **Not committed:** `.kbx\`. It holds the caches, the raw recordings, the saved logins and the agents. After a fresh clone of C, run `kbx kiro init` again to recreate the agents. You can skip that if they are in `$HOME\.kiro\agents`.

To share the KB, add a remote and push:

```powershell
git remote add origin <url>
git push -u origin main
```

### Step 26b. Optional: publish to Confluence

Add the space to `kbx.config.json`, under `"export"`:

```json
"export": { "confluence": { "baseUrl": "https://<your-site>.atlassian.net/wiki", "space": "<SPACE KEY>", "parentId": "<page id to publish under>" } }
```

Set the credentials in this PowerShell window only; they are never written to a file:

```powershell
$env:CONFLUENCE_EMAIL = "<you@company>"
$env:CONFLUENCE_API_TOKEN = "<API token from id.atlassian.com>"
kbx export confluence --dry-run     # lists the pages; sends nothing
kbx export confluence
```

The space gets this tree:

- **<product> knowledge base.** Its **Start here** part says what to read first. Business readers and new joiners: the book, the BRD, a capability's page with its BRD, then the workflows. Developers: the book, the TDD and HLD, the TDD of their module, then the API and data pages.
- **Documents:**
  - **Business documents:** the book, the BRD, one page per capability with its BRD under it, the module BRDs, the functional and UI specs.
  - **Technical documents:** the TDD, the HLD, the service and module TDDs, the LLD.
  - **Testing and planning:** the test strategy, traceability, WBS and change requests.
- **One page per KB page**, by folder (Business, Functional, API, Data…), for the kinds of page readers open: capabilities, features, workflows, rules, roles, glossary words, screens, APIs, data, services. Components, tests, config, source files, stakeholders (people's names) and security controls are left out. `"types": ["all"]` publishes every kind, or list the kinds you want.

The links in the documents, including each statement's source links, open the Confluence pages. Values are the masked ones from the KB, and the security report is never published. Check who can open the space before the first publish.

Run `kbx export confluence` again after each `kbx book`: only the pages that changed are sent. Edit the KB, not Confluence. A page someone edited in Confluence is reported, and only `--force` replaces it. Commit `kb\_meta\publish\confluence.json` so the team shares the page mapping.

**Diagrams** (capability maps, screen flows, sequences, the data model) are drawn as pictures in the same headless browser kbx records with, attached to their pages, with the Mermaid code folded under each one. Each picture is drawn once and kept in `.kbx\confluence-diagrams\`. To change this, add `"diagrams"` to `export.confluence`:

| Value | On the page |
|---|---|
| `"picture+code"` (default) | the picture, and its Mermaid code folded under it |
| `"picture"` | the picture only |
| `"code"` | the Mermaid code only |
| `"macro"` with `"mermaidMacro": "<name>"` | your Confluence's Mermaid app draws it. Ask your Confluence admin for the app's macro name |

### Step 27. Optional: generate and run journey tests

For workflows that change data, kbx can write Playwright tests from the KB and your recordings, then run them.

**Two things differ from the steps before:** the test files are written into **folder B** (`e2e\kbx\`), and running them **creates and changes data**. Use a test environment you can reset.

1. Folder B needs Playwright's test runner: `npm i -D @playwright/test` in `D:\work\my-app`, or your package manager's equivalent.
2. In `kbx.config.json`, add `"testEnvironment": true` inside `record`. Without it, kbx refuses to run the tests.
3. Record the workflow first (Step 19). The tests get much better: Kiro sees the real path, labels and messages.
4. From folder C:

   ```powershell
   kbx journeys generate FEAT-create-project   # an id from kbx ls -t Feature
   kbx journeys run --role user                # uses the login saved in Step 18
   ```

Read each generated test before you rely on it. A test that names a label, route or message the KB does not hold is refused.

The results are in the studio under **Runtime**, with a link to Playwright's report (`.kbx\playwright-report\index.html`). **Business** shows each feature as tested or failing. Commit C again afterwards.

---

## Keeping the KB up to date

When the code in B changes:

```powershell
cd D:\work\my-app
git pull

cd D:\work\my-app-kb
kbx map
kbx watch --auto --role user   # walks only the pages whose code changed
kbx group
kbx verify --critique
kbx book
kbx status                     # anything left to do?
git add -A
git commit -m "kb: refresh"
```

Only what changed is sent to Kiro again. Pages someone edited by hand are not overwritten. When a workflow's screens changed, record it again under the same name: the newest recording is used.

---

## What goes where

| Step | Leaves the machine? |
|---|---|
| `kbx connect`, `kbx map`, `kbx ask` (questions), `kbx sla`, `kbx debt`, `kbx security`, `kbx docs`, `kbx export openapi`, `kbx export book`, `doc` and `report` (Word, PDF), `kbx verify`, `kbx check`, `kbx review`, `kbx status`, `kbx studio` | No (`kbx connect` asks Kiro for its version only) |
| `kbx ask <files…>` (intake), `kbx group`, `kbx book`, `kbx verify --critique` | Yes, to Kiro: facts from the code (names, paths, routes, fields), document text for intake, and KB text, including your interview answers. Each run prints a `☁` line saying so |
| `kbx understand` | Yes, to Kiro: excerpts of the application's code for each workflow (700 lines at most per workflow), with secret-shaped values masked; never `.env` files, keys, tests or files outside the repository |
| `kbx security --online` | Yes, to OSV.dev: the names and exact versions of the public packages in the lockfile (nothing else) |
| `kbx debt --online` | Yes, to the npm registry: the names of the public packages in `package.json` (nothing else) |
| `kbx watch` (`kbx record`) | The recording stays on the machine. The check of features and modules after it may ask Kiro again, with the same kind of facts; `--no-recheck` skips it |
| `kbx journeys generate` | Yes, to Kiro: facts from the code and the steps of your recordings (labels, routes, messages the app showed, with data masked; never entered values or API data) |
| `kbx journeys run` | The tests talk only to your application. The check afterwards is the same as for `kbx record` |

Apart from `kbx understand` (and short excerpts in `kbx book`'s summaries), kbx never sends source code; it never sends screenshots, traces or videos, and Kiro's agents have no tools to read files.

## Limits of this setup

- **No change-request flow.**
  - `kbx cr …`, `kbx work …` and `kbx agent …` create branches in the repository the KB sits in. Here that is C, not B.
  - To use them, put the KB inside B instead: run kbx from B, with `"repo": "."` in `kbx.config.json`.
- **Code links point into B.** Keep B at the same path on every machine that reads the KB, or the links won't open.
- **Recordings stay on the machine that made them.** Others see the flow pages in the KB, but not the raw traces or Playwright's report.
- **Supported stacks.**
  - Full detail (APIs, screens, user actions, parameters, server checks, status codes, access checks, data reads and writes) for:
    - **Front ends:** Angular, React (including Redux), Next.js.
    - **Back ends:** Express, NestJS, FastAPI, Flask, Spring.
    - **Data:** PostgreSQL and other SQL databases (migrations, `pg` and knex queries), TypeORM, Mongoose, Prisma, Sequelize, SQLAlchemy and JPA.
  - Other stacks get files and modules, but fewer APIs and screens.

## If something fails

| You see | What to do |
|---|---|
| `No kbx.config.json found` | You are not in C: `cd D:\work\my-app-kb`. |
| `LLM profile "kiro" is not defined` | `kbx.config.json` has a typo; compare it with Step 6. |
| An error about JSON in `kbx.config.json` | A comma or quote is missing. Open the file in VS Code, which marks the spot. |
| `kiro-cli did not answer --version` | kiro-cli is not on your PATH in this window. |
| Exit code 4, or "agent not found" | `kbx kiro init --global` (Step 9). |
| `printed no answer`, or a timeout | Run `kiro-cli login` again, then the test in Step 2. |
| Pages contain stray text, colour codes or "Thinking…" lines | kiro-cli printed more than the answer. Keep the output of Steps 2 and 9 and report it. |
| Any command fails, is slow or seems stuck | Run it again with `--debug` (e.g. `kbx verify --critique --debug`). The log in `.kbx\logs\` starts with the kbx and step versions and lists every step, every model call (how long, how big, errors) and, after Ctrl+C, the step it was on. `.kbx\runs.jsonl` has one line per command run. Send the log and the output of `kbx version`. |
| Kiro answers "too many requests" or "throttling" | kbx waits and retries by itself (5, 10, 20, 40 s). If calls still fail, lower the number at once: `--jobs 2`, or `"concurrency": 2` under `llm` in `kbx.config.json`. |
| `discover` finds 0 endpoints | `repo` points to the wrong folder, or the stack is not one listed above. |
| `discover` seems stuck | Update kbx first: a file that takes more than 30 seconds is now skipped by itself, with a warning naming it, and a step that runs long shows its seconds. If it is still stuck, press Ctrl+C and run `kbx discover --debug`. It writes every step to a new file in `.kbx\logs\` as it happens; the last line is where it stopped (`notepad (Get-ChildItem .kbx\logs | Sort-Object Name | Select-Object -Last 1).FullName`). If one file is slow (often generated or bundled code: `dist\`, `build\`, `*.min.js`, `vendor\`), add it to `discovery.options.static.exclude` in `kbx.config.json`, for example `"static": { "exclude": ["**/dist/**", "**/*.min.js", "webpack.config.js"] }`. If a step after the files is slow, report the step's name. |
| `discover` finds far fewer endpoints than you have routes | Routes ended up with the same path because kbx could not see where their router is mounted. `kbx ls -t Endpoint` shows them; report the mounting pattern. |
| `the model started repeating itself … answer discarded`, or `… model call(s) failed, so nothing was changed` | Run the same command again: answers that worked are cached. If it keeps failing, set smaller parts (Step 15, `chunkChars`). |
| `no readable text in the PDF` | The PDF is a scan, or its fonts have no text map. Export it from the original as `.docx` or `.txt`, or run OCR first. |
| `the PDF is encrypted` | Export it again without a password. |
| `kbx` is not recognized | Run Step 4 again in this window. |
| `nothing answers at http://…` | The application is not running, or `baseUrl` in `record` is wrong (Step 18). |
| `no role "user" in …` | Add `"roles": [{ "name": "user" }]` to `record` (Step 18), or leave out `--role`. |
| `no login for user` | Run `kbx record --auto --role user` once and log in (Step 18). |
| No browser opens for `kbx record` | Install Edge or Chrome. |
| The studio has no **Business** or **Runtime** view | kbx is older than these views. Update it (Step 10) and start the studio again. |

kbx's connection to Kiro has only been tested with a stand-in for kiro-cli, not with the real service. Steps 9 and 15 (or 16) are the first real checks.

---

## Appendix: the agent files

These are exactly the files `kbx kiro init` writes in Step 8. Use them only if you can't run the command: create them by hand in `D:\work\my-app-kb\.kbx\kiro\.kiro\agents\` (or `$HOME\.kiro\agents\`).

`kbx-writer.json`:

```json
{
  "name": "kbx-writer",
  "description": "Writes summaries, feature proposals and requirement extracts for kbx from the facts it is given. No tools.",
  "prompt": "You are the writer for kbx.\nEach message is one complete task from kbx, a knowledge-base tool. It contains every fact you may use.\nAnswer with exactly the output the task asks for (plain text or JSON) and nothing else: no greeting, no preamble, no closing remarks, no questions back.\nUse only the facts in the message. Never guess and never add details the facts do not show.\nDo not use tools: do not read files, search, or run commands. Everything you need is in the message.",
  "tools": [],
  "resources": [],
  "includeMcpJson": false
}
```

`kbx-critic.json`:

```json
{
  "name": "kbx-critic",
  "description": "Checks kbx summaries against the code facts it is given and returns a verdict. No tools.",
  "prompt": "You are the critic for kbx. You judge whether a text is supported by the facts given; be strict and specific.\nEach message is one complete task from kbx, a knowledge-base tool. It contains every fact you may use.\nAnswer with exactly the output the task asks for (plain text or JSON) and nothing else: no greeting, no preamble, no closing remarks, no questions back.\nUse only the facts in the message. Never guess and never add details the facts do not show.\nDo not use tools: do not read files, search, or run commands. Everything you need is in the message.",
  "tools": [],
  "resources": [],
  "includeMcpJson": false
}
```

To pin a model, add a line such as `"model": "<id>",` to either file.
