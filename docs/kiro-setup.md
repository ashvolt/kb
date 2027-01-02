# Describe an application with kbx and Kiro

This guide takes you from an empty folder to a complete, reviewed knowledge base (KB) of an existing application. It uses **Kiro (kiro-cli)** as the only model. The application's code stays in its own repository: kbx reads it and never changes it. The only exception is Step 31 (optional), which writes test files.

**What you get at the end:**

- **The book.** The whole application in one readable narrative: what it is for, what people can do, how it is built, how well it works, and what is not known yet.
- **Business documents:** a BRD for the product, one per capability and one per module, a functional specification, a UI specification and a glossary.
- **Technical documents:** a TDD for the application, each service and each module, an HLD and an LLD, and an OpenAPI description of every API.
- **Reports:** technical debt, security, and speed (from recordings of the running app).
- **A browser editor (the studio)** where people read, correct and approve the KB.
- **Optionally, Confluence pages** for people who don't use the studio.

You don't write prompts. kbx builds every request to Kiro from facts it found itself, and checks each answer before using it. Every sentence of the BRD and TDD links to the KB page it comes from.

---

## Before you start

**You need:**

| What | Why |
|---|---|
| Windows with PowerShell | The commands below are written for it |
| Node.js 22 or newer, git, pnpm | To build and run kbx |
| kiro-cli, logged in | The model for every writing and checking step |
| Microsoft Edge or Google Chrome | To walk and record the running application (Part 6), and to draw diagrams |
| The application's repository on this machine | kbx reads its code |
| The application running in a test environment, with a test login | Part 6 only. Without it, everything else still works, from the code alone |

**Time.** Parts 1 to 3 take under an hour and need no model. Part 7 is the longest: a medium-sized application takes a few hundred Kiro calls. You can stop any step and run it again: answers Kiro already gave are kept.

**Your data.**

- Use a **test environment and a test account** for recording. What you do while recording really happens in the application.
- kbx never sends screenshots, recordings or `.env` files anywhere. Recordings and the full security report stay on this machine, and the values it records are masked in the KB.
- If the application holds a copy of real customer data, set `"data": "real"` (Step 6), and read the new workflow pages before you commit them (Step 20).
- Everything kbx sends or hands over is checked first and written to a log. `kbx privacy log` shows the log and `kbx privacy scan` checks the KB (Step 29).
- [What leaves the machine](#what-leaves-the-machine) lists every step that sends something to Kiro, and exactly what.

---

## The three folders

| | Folder | What it is |
|---|---|---|
| **A** | `C:\tools\kb` | kbx itself, cloned from github.com/ashvolt/kb and built |
| **B** | `D:\work\my-app` | the application to describe (read only) |
| **C** | `D:\work\my-app-kb` | the knowledge base and its settings, a new git repository |

The paths are examples. Use your own wherever they appear.

When you are done, folder C looks like this:

```
D:\work\my-app-kb\
    kbx.config.json          settings, including the path to B (you write it, Step 6)
    .gitignore               (you write it, Step 7)
    intake\                  optional: your BRDs, notes, meeting transcripts (Step 16)
    kb\                      the knowledge base (kbx writes it; you commit it)
        _docs\               the book, BRDs, TDDs, specs, openapi.json
        _reports\            debt, speed and security summary
    .kbx\                    caches, recordings, saved logins, Kiro agents (never committed)
```

---

## The steps at a glance

Run every command from folder C. The order matters, because each step uses what the earlier ones found. At any time, **`kbx status`** shows what is done, what changed since, and the command to run next.

| Part | Step | Command | Result | Model |
|---|---|---|---|---|
| **1. Install** | 1–4 | | tools checked, kbx built, the `kbx` command | |
| **2. Set up** | 5–7 | | folder C, `kbx.config.json`, `.gitignore` | |
| | 8–9 | `kbx kiro init` | the writer and critic agents, tested | |
| | 10 | `kbx kiro models --set` | a model for each agent | |
| | 11 | `kbx connect` | settings checked | |
| **3. Read the code** | 12 | `kbx map` | screens, APIs, data, services | none |
| | 13 | `kbx docs`, `kbx export openapi` | first documents, `openapi.json` | none |
| | 14 | `kbx verify`, `kbx check` | every page checked against the code | none |
| | 15 | `kbx debt`, `kbx security` | debt and security reports | none |
| **4. Your documents** | 16 | `kbx ask intake\<files>` | business pages from your documents (optional) | writer |
| **5. Features and modules** | 17 | `kbx group --only features` | features proposed | writer, critic |
| | 18 | `kbx group --only modules` | modules proposed | writer, critic |
| **6. The running app** | 19 | `kbx watch --auto --role user` | every screen walked | |
| | 20 | `kbx watch "<workflow>"` | your main workflows recorded | |
| | 21 | `kbx sla` | speed report | none |
| **7. Write** | 22 | `kbx group --only capabilities` | capabilities and business areas | writer, critic |
| | 23 | `kbx book` | glossary, summaries, use cases, BRD and TDD sections | writer |
| | 24 | `kbx ask`, `kbx book`, `kbx check --docs` | your answers to what the code can't show | writer |
| | 25 | `kbx verify --critique` | the critic checks what was written | critic |
| **8. Review and share** | 26 | `kbx review` or `kbx studio`, `kbx findings`, `kbx signoff` | you approve, correct or reject; decide findings; sign each layer | |
| | 27 | `kbx understand` | how each approved workflow works, checked in the code | writer, critic |
| | 28 | `kbx book`, `kbx export book` | final documents; Word and PDF | writer |
| | 29 | `git commit` | the KB shared | |
| | 30 | `kbx export confluence` | Confluence pages (optional) | |
| | 31 | `kbx journeys generate`, `run` | tests for workflows (optional) | writer |

Do Parts 1 to 3 first. They show whether kbx reads your code well, before any Kiro call.

---

## Part 1. Install the tools (once per machine)

### Step 1. Check the tools

Open PowerShell:

```powershell
node --version        # v22 or newer
git --version
pnpm --version
kiro-cli --version
```

If `pnpm --version` fails, install it with `npm i -g pnpm`.

### Step 2. Log in to Kiro and test it

```powershell
kiro-cli login
kiro-cli chat --no-interactive "Reply with OK"
```

It should print `OK` and nothing else. If other text appears around it, keep the output and see [If something fails](#if-something-fails).

### Step 3. Get kbx and build it (folder A)

```powershell
git clone https://github.com/ashvolt/kb C:\tools\kb
cd C:\tools\kb
git switch book-v2     # the book structure (business and developer books, findings, sign-offs); until it is merged
pnpm install
pnpm build
```

The branch `book-v2` holds the business book, the developer book, `kbx findings`, `kbx signoff` and `kbx impact --diff` used below. Without it (on `master`), those commands do not exist yet. To go back: `git switch master`, then `pnpm build`.

### Step 4. Make the `kbx` command

```powershell
$kbxBin = "C:\tools\kb\packages\cli\dist\bin.js"
function kbx { node $kbxBin @args }
kbx --version
```

These two lines last only for this PowerShell window. To have `kbx` in every window, add them to your profile: run `notepad $PROFILE`, paste the first two lines, and save.

---

## Part 2. Set up the KB folder (folder C)

### Step 5. Create the folder

```powershell
mkdir D:\work\my-app-kb
cd D:\work\my-app-kb
git init -b main
```

### Step 6. Write `kbx.config.json`

Create `D:\work\my-app-kb\kbx.config.json` in Notepad or VS Code:

```json
{
  "repo": "D:/work/my-app",
  "kbDir": "kb",
  "workDir": ".kbx",
  "data": "real",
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

What to change, and why:

- **`repo`**: the path to folder B. Use forward slashes (`D:/work/my-app`), double backslashes (`D:\\work\\my-app`), or a path relative to this file (`../my-app`).
- **`"data": "real"`**: tells kbx the application holds real customer data. Keep this line if it holds a copy of production data, and change it to `"test"` if it holds test data only. Without the line, kbx assumes real data when the application is not on this machine or people log in with Microsoft. `kbx privacy` shows what kbx decided and why. On real data:
  - kbx keeps no trace, network log (HAR), video or real values from recordings;
  - clicks that would change data while recording are blocked (Save, Delete and the like);
  - saved logins are kept outside this folder, in `%LOCALAPPDATA%\kbx\auth`, for 8 hours;
  - screenshots are deleted after 7 days;
  - e-mail addresses, phone numbers, IBANs, card numbers and Microsoft tenant, app and group ids are masked in everything kbx sends.
- **`"profile": "kiro"`**: every model step uses Kiro.
- **`"localOnly": true` with `"cloud": ["kiro"]`**: Kiro is the only service kbx may send data to. Any other cloud model is refused.
- **Two agents, two jobs.** The writer (`kiro-writer`) proposes and writes. The critic (`kiro-critic`) checks the writer's work. Keep `critique` on the critic: pointing it at the writer means the model checks its own work.

Later steps add settings under `"options"`. Each step says what to add, and [Appendix A](#appendix-a-a-complete-kbxconfigjson) shows the complete file.

### Step 7. Write `.gitignore`

Create `D:\work\my-app-kb\.gitignore` with one line:

```
.kbx/
```

`.kbx\` holds caches, recordings of your application and saved logins. Never commit it.

### Step 8. Create the Kiro agents

```powershell
cd D:\work\my-app-kb
kbx kiro init
```

Expected:

```
✓ agents kbx-writer, kbx-critic → D:\work\my-app-kb\.kbx\kiro\.kiro\agents
✓ kbx.config.json: profile(s) local added. Without --llm, runs use kiro as before.
```

- Both agents have no tools (`"tools": []`): they cannot read files or run commands. They only answer what kbx sends them.
- The command also adds a `local` profile to `kbx.config.json` for machines with a local model. Ignore it: `"profile": "kiro"` stays in effect.

### Step 9. Check that Kiro finds the agents

```powershell
cd D:\work\my-app-kb\.kbx\kiro
kiro-cli chat --no-interactive --agent kbx-writer "Reply with OK"
kiro-cli chat --no-interactive --agent kbx-critic "Reply with OK"
cd D:\work\my-app-kb
```

Both should print `OK`. If kiro-cli says the agent is not found, run `kbx kiro init --global` (it puts the agents in `$HOME\.kiro\agents`) and test again from any folder.

### Step 10. Pick the Kiro models

```powershell
kbx kiro models          # the models your account may use, and the ones kbx uses now
kbx kiro models --set    # asks for the writer's model, then the critic's (a number, an id, or Enter to keep)
```

- **Writer:** proposes features, modules and capabilities, reads your documents, and writes the glossary, summaries, use cases and the BRD and TDD sections. It also reads each workflow's code.
- **Critic:** accepts or rejects each proposal, drops claims about the code that its lines don't support, and checks summaries against the code. **Pick a different, strong model for the critic.** A second model catches more of the writer's mistakes.
- The numbers in the book and the reports never come from a model.
- The choice is saved in `kbx.config.json`. Answers are cached per model, so after a change the model steps run again.

For scripts: `kbx kiro models --writer 2 --critic <model id>`. For one run only: `kbx --kiro-model <id> <command>`.

### Step 11. Check the setup

```powershell
kbx connect
```

Look for:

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
- **A route says `unreachable`:** kiro-cli is not on your PATH in this window, or you are not logged in. Go back to Step 2.

---

## Part 3. Read the code (no model, nothing leaves the machine)

### Step 12. Scan the code

```powershell
kbx map
```

kbx reads the code and finds the screens, user actions, APIs, server checks, data, and the services the repository holds and how they connect. Expected:

```
created kb\kb.yaml (product "my-app"; rename it there)
✓ discovery.static brownfield files=… endpoints=… uiRoutes=… components=… apiCalls=… entities=…
✓ discovery.services brownfield services=… cross-calls=…
```

Check that the counts look like your application:

- **`endpoints`** should be close to the number of API routes you have. If it is much lower, some routes probably share a path (`/`, `/:id`) because kbx could not see where their router is mounted. `kbx ls -t Endpoint` lists what was found; report the pattern.
- **`entities`** are your tables or models, from migrations, ORM models and schema files.
- **`services`** are the codebases in the repository: a web app, an API, a worker, shared packages.

Open `kb\index.md` to browse what was found. The product name comes from folder B's name: to change it, edit the `product:` line in `kb\kb.yaml`.

### Step 13. First documents and the API description

```powershell
kbx docs
kbx export openapi
```

- `kb\_docs\` gets the documents, built from what the scan found. Part 7 adds the written sections.
- `kb\_docs\openapi.json` describes every API: parameters, request fields, the server's checks, and responses. `kb\_docs\model.schema.json` describes every data object in words any stack can use: field types, required fields, keys and what each reference points at. If the team already has an OpenAPI or Swagger file, compare it with the code: `kbx export openapi --compare path\to\openapi.json`.

### Step 14. Check what was found

```powershell
kbx verify
kbx check
```

- **`kbx verify`** checks every page against the code. It ends with a line like `checked 376 pages, 661 checks: 516 passed · 4 warnings · 0 failed · 141 notes`. `no runtime crawl yet` is expected at this point. The warnings are worth reading: for example, an insert that leaves out a required column, or a screen that calls an API that doesn't exist.
- **`kbx check`** validates the KB's format.

### Step 15. Technical debt and security reports

```powershell
kbx debt
kbx security
```

**Technical debt** (`kb\_reports\debt.md`) lists the following:
- unsupported frameworks and deprecated packages;
- packages no file imports, or one package at several versions;
- very large files, circular imports, copied blocks;
- TODO and FIXME notes;
- workflows that change data with no test;
- endpoints nothing calls.

Findings are ranked Critical, High, Medium or Low. Code that changes often moves up a level.

**Security** reports the following:
- secrets in files (their kind and place only, never the value);
- install scripts that download or run code;
- packages one letter off a popular one;
- downloads over plain http, and code that runs decoded strings;
- endpoints that change data with no access check.

**The full security report stays on this machine** (`.kbx\reports\security.md`). The KB gets only the counts. It is not a penetration test: it points at what a person should look at.

**Options:**
- `kbx debt --online` asks the npm registry which packages are outdated or deprecated.
- `kbx security --online` asks OSV.dev about known vulnerabilities.
- In both cases only public package names, and for OSV their versions, are sent.
- `kbx security --import results.sarif` adds your company scanner's results (Snyk, Semgrep, CodeQL, Trivy, `npm audit --json`).

To keep a decision about a finding: `kbx debt set DEBT-1a2b3c4d --status accepted --note "…"` (also `--level low`, `--status fixed`). Security and speed findings work the same way.

---

## Part 4. Add your documents (optional)

### Step 16. Read requirement documents

**No documents? Skip to Step 17.** The running application (Part 6) shows how the product is used, and Step 24 asks you for the goals and rules the code can't show.

If you have BRDs, PRDs, plans, notes or meeting transcripts, copy them into `D:\work\my-app-kb\intake\` and name them:

```powershell
mkdir intake
kbx ask intake\REQUIREMENTS.md intake\implementation-plan.pdf
```

Supported formats:
- Markdown (`.md`) and text (`.txt`);
- Word (`.docx`);
- PDF with selectable text (a scanned PDF needs OCR first);
- meeting transcripts (`.vtt`, `.srt`).

This is the first Kiro call (Step 17 if you skip this one). It prints a line like `☁ generate: data for this step goes to kiro (provider "kiro-writer")`, which is expected.

Every item proposed from a document must quote it word for word. A quote that isn't in the document is rejected, and listed on the document's page with Kiro's open questions. Long documents are sent in parts. If a part fails, run the same command again: the parts that worked are kept.

---

## Part 5. Features and modules

### Step 17. Propose features

```powershell
kbx group --only features
```

Kiro groups the screens, actions and APIs into features ("Export orders to CSV"). kbx checks every proposal against the code before keeping it. Each feature gets a kind (access, workflow, change, system, read). Everything stays `proposed` until you approve it in Step 26.

**Speed.** kbx runs 3 kiro-cli processes at once; the progress line shows `features 23/80 (3 running)`. Use `--jobs 4` for one run, or `"concurrency": 4` under `llm` in `kbx.config.json` for every run. The result is the same whatever the number. If Kiro answers "too many requests", kbx waits and retries by itself. If that happens often, use a lower number.

### Step 18. Group the code into modules

```powershell
kbx group --only modules
```

The scan cuts the code into small areas by URL (`login`, `signup`, `sessions`). This step groups them into modules ("Authentication"), and BRDs and TDDs are written per module. The code decides the groups; Kiro only names them.

---

## Part 6. The running application

Steps 19 and 20 open the running application in Edge or Chrome. If you can't run the application, skip to Step 22. Everything else still works, but it rests on the code alone.

### Step 19. Let kbx walk every screen

1. Tell kbx where the application runs. In `kbx.config.json`, add `record` inside `"options"`:

   ```json
   "options": {
     "record": {
       "baseUrl": "http://localhost:3000",
       "roles": [{ "name": "user" }]
     }
   }
   ```

   `baseUrl` is the address you open in the browser. `roles` names the logins to use: add one entry per kind of user (`admin`, `user`).

2. Start the application as you normally do.

3. In a second PowerShell window:

   ```powershell
   cd D:\work\my-app-kb
   kbx watch --auto --role user
   ```

4. If the application asks for a login, log in in the browser window that opens, then press **Continue**. Nothing is recorded while you log in. The login is kept in `.kbx\auth\user.json` and reused while it works.

kbx visits each module's screens, opens tabs, menus and dialogs, and takes screenshots (they stay on this machine). **It never submits a form, and it blocks requests that would change data.**

At the end it lists the screens it could not reach, and why:

| Reason | What to do |
|---|---|
| sent to the login page | The login expired, or this role may not open the page. Run again, or use another role |
| needs an id (`/orders/:id`) | Give one in `record`: `"sampleIds": { "/orders/:id": ["42"] }` |
| HTTP 500 or 404 | Open the page yourself: the application or its database has a problem |
| the login page is not recognized | Name its path in `record`: `"loginPaths": ["/my-login"]` |
| after logging in, pages ask for the login again or stay empty | Look for `blocked POST /api/…` lines: a call the app needs to get its token or read its data. Allow it in `record`: `"allowPosts": ["/api/that/path"]` |
| screens captured before they finish loading | In `record`: `"busySelectors": [".app-loader"]` (your loading indicator), or `"readySelector": "text=Dashboard"`; for a slow app, `"settleMs": 20000` |
| the window looks unlike your browser (page cut off, buttons off screen) | Update kbx. If `record.browser.viewport` is set, remove it |

**Microsoft or company single sign-on.** Log in on Microsoft's page as you always do; kbx waits until your application is back. If you must log in on every run, or kbx doesn't notice that you are logged in, add to `record` (use a text your app shows only when logged in):

```json
"browser": { "name": "msedge", "profile": true },
"loggedIn": "text=Sign out"
```

**Running it again** walks only what is missing: screens never recorded, screens whose code changed, and screens that failed last time. `kbx watch --auto --dry-run --role user` shows the list first. After a change kbx can't see in the code (data, settings, server code), add `--full` to walk everything. To walk one module: `kbx watch --auto MOD-orders --role user`.

### Step 20. Record your main workflows

The walk shows which screens open. It doesn't show how people work, so record the 3 to 5 workflows that matter most:

```powershell
kbx watch "Create project"
```

1. A browser opens with a small kbx panel. Log in if needed.
2. Press **Start** (or Ctrl+Alt+R), do the workflow, then press **Stop**. Nothing is recorded before Start.
3. If the workflow opens a new tab, continue there. The panel is in every tab, and kbx records which tab each step was in. You can drag the panel anywhere.
4. Run the command again with another name for the next workflow.

**What you do while recording really happens in the application.** Use a test environment and a test account. If the application is not on your machine, kbx refuses until you add `--yes`. If the workflow goes to another site that belongs to your application (payment, billing), add it to `record` first: `"appOrigins": ["https://billing.example.com"]`.

Each recording becomes a workflow page in `kb\functional\flows\`. It holds the following:
- the steps, cut into business steps ("Sign in", "Upload document", "Add recipient");
- what was entered, masked;
- what changed on the screen;
- the API calls, with timings and field names;
- diagrams.

kbx then checks the features and modules again against the recording. Features you approved are only flagged, never changed.

```powershell
kbx watch --list                  # what is recorded
kbx watch --open create-project   # the full trace of one recording
```

**The process flows update.** Each feature has two process diagrams, drawn from the code from Step 12 on, dashed: the **business process** in its BRD (who does what, the system's checks, what changes, the outcomes; no screens or clicks) and the **technical process** in its TDD (screens, clicks, checks, APIs, tables, timings). Every recording turns what was done solid, with a count, puts each role in its own lane and adds what the code didn't show. Under each diagram, "Not seen yet" lists the paths still to record: record those next. In Step 23, Kiro names the business boxes in business words. Each capability page also shows its **journey** (features in the order people use them), **the life of its business objects** and a **SIPOC** table, and each feature gets a **user guide** (`guide.md`: the steps of its best recording as instructions, without the values typed). On a feature's page in the studio, a business analyst can rename a box, hide it, add a missing step or confirm a step is right, and **Record this path** copies the command for a path not seen yet. `kbx verify` (Steps 14 and 25) says which confirmed steps changed since.

To read a recording as a report, open `kbx studio`, then **Runtime**, then **Report**. It switches between **Business** and **Developer**, and between **Masked** and **Real values**. To name the business steps yourself, press **Mark step** in the panel while recording.

**What is stored where:**

- **On this machine only** (`.kbx\recordings\`): the real values entered, the API data, screenshots, the trace and the video.
- **In the KB, which you commit:** masked values (`j***@x.com`), API field names and types, what changed on the screen. No screenshots, unless you set `"screenshotsInKb": true`.
- **Nowhere:** passwords and payment fields. Log in before you press **Start**.
- **With `"data": "real"`:** no trace, video, network log or real values are kept, only the masked session and screenshots. The screenshots are deleted after 7 days (`kbx privacy purge` deletes them at once). Clicks that would change data are blocked, and the terminal says `blocked POST /api/...`. If the application needs a call to show a page, allow it with `"allowPosts": ["/api/search"]` in `record`. kbx remembers the values each recording saw, as a fingerprint that can't be turned back into the values, and refuses to send any text that holds one.
- **If the application holds real customer data,** read the new pages in `kb\functional\flows\` before you commit them. kbx masks the names it saw, but a name it can't recognize can remain. `"valuesInKb": "none"` in `record` leaves entered values out completely.

### Step 21. Speed report

```powershell
kbx sla
```

From the recordings, kbx writes `kb\_reports\sla.md`. It covers the following:
- slow API calls and screens;
- failed calls;
- the likely causes it measured: calls made one after another, a slow server, the same call repeated, large downloads, a busy script;
- a suggested fix for each, with the recording steps that show it.

The default targets are an API call within 1 second and a screen ready within 2 seconds. Change them with `"sla": { "apiMs": 800, "screenMs": 1500 }` in `kbx.config.json`. It is a local measurement: it shows where the time goes, and production can be faster or slower.

---

## Part 7. Write the KB

### Step 22. Group features into capabilities

```powershell
kbx group --only capabilities
```

Kiro proposes what the business can do ("Document signing", "Billing"), and kbx checks each group against the code and your recordings. Each capability gets its own page and BRD. Run this after Step 20, so the recordings count.

- A capability that takes part in more than 9 of your workflows goes back to Kiro once to be split.
- With 10 or more capabilities, Kiro also groups them into **business areas** ("Sales", "Finance").
- To change these limits: `"capabilities": { "splitAbove": 9, "areasFrom": 10 }` under `discovery.options`.

`kbx group` without `--only` runs features, modules and capabilities in order, reusing earlier answers.

### Step 23. Write the book

```powershell
kbx book
```

This is the long step. It writes, in order:

1. **The glossary:** the words of your domain (from your data and roles, at most 60), each with a plain definition. Words you defined yourself are kept as you wrote them.
2. **A summary of each page** in plain language.
3. **A use case per feature:** actor, preconditions, main flow, alternative flows, outcome.
4. **The system overview** and a "How it works" description of each screen.
5. **The BRD and TDD sections,** and every document in `kb\_docs\`.

**How kbx keeps the writing honest:**

- **Every statement names its source.** Each sentence of a BRD or TDD section ends with links to the KB pages it comes from, for example "Signers get an email when a document is sent ([Send document](…))." A link to something the writer was not shown refuses the answer. A sentence with no source is refused once, then dropped.
- **Nothing invented.** An answer that names a screen, button, message, API path or number the facts don't contain is refused, and Kiro gets one more try.
- **Written for its readers.** Business pages (capabilities, features, workflows, screens, the BRD, the book) contain no code names. If an answer has class, file or table names, API paths or HTTP methods, Kiro is asked once more. Technical pages (components, APIs, data, modules, the TDD) name things exactly, for developers.

**Your house style (optional).** Add it to `kb\kb.yaml`, and every writer follows it:

```yaml
style:
  spelling: british               # or american
  tone: formal                    # or plain, or a few words of your own
  prefer: { customer: client }    # always "client", never "customer"
  avoid: [simply, obviously]
  notes: "Short sentences. Name the role, not 'the user'."
```

**Larger applications.** With Kiro, each section's writer gets up to 30,000 characters of facts and 150 pages of each kind. If sections on a big application still miss screens or rules, raise the limits under `discovery.options` (Appendix A): `"docs": { "maxFacts": 60000, "perKind": 300 }`. Larger limits make each call slower.

If the step stops partway (a timeout, a usage limit), run it again. Answers already received are not asked for again.

### Step 24. Answer what the code can't show

Code and recordings show what the application does, not why. Goals, users, rules and acceptance criteria come from your documents (Step 16) or from you:

```powershell
kbx ask              # answer what you can; "skip" leaves a question for later, "quit" stops
kbx book             # writes the BRD and TDD sections again with your answers
kbx check --docs     # lists the sections that are still empty or TBD
```

- `kbx ask` without files uses no model. Your answers are kept in `kb\_assets\interview\answers.md`. `kbx ask --list` shows the open questions.
- Business sections are written only from your documents and answers, and quote them. What no source covers stays **TBD**, with a question. Answer it and run the three commands again.
- People who don't use a terminal can answer the same questions in the studio, under **Work**, then **Interview**.

### Step 25. Let the critic check

```powershell
kbx verify --critique
```

The critic compares each summary with the code it describes, and each written BRD or TDD section with the facts it was written from. It also compares your recordings with the code: actions or calls the scan didn't find, failed calls, slow calls. Pages with problems go to the review queue. The command ends with exit code 1 when checks fail. That is expected.

---

## Part 8. Review, finish and share

### Step 26. Review

In the browser (recommended):

```powershell
kbx studio           # then open http://localhost:4321
```

Or in the terminal:

```powershell
kbx review                       # what waits for you
kbx review approve 'FEAT-*'      # accept proposals: an id or a pattern ('MOD-*', 'CAP-*')
kbx review reject FEAT-some-id   # turn one down; it is not proposed again
kbx review verify API-some-id    # confirm a page kbx wrote is right
kbx review deprecate FEAT-old    # retire a page the code no longer has
```

The studio's left menu has four parts:

| Part | Holds |
|---|---|
| **Read** | the book, the capability pages, the **Business book** and the **Developer book**, the other documents |
| **Reports** | speed, technical debt, security: set a finding's status, level and note |
| **Explore** | the graph, **Decisions** (findings, questions, sign-offs, the impact of a change), and three views: **Business** (capabilities, features, and what shows each working), **Technical** (services, modules, their screens, APIs and data), **Runtime** (recordings, walks, test runs, workflow reports) |
| **Work** | review queue, board, interview, change requests, whiteboards |

**Sharing from the studio.** The documents under **Read**, a workflow report and the speed and debt reports have **PDF** and **Word** buttons at the top: each takes a few seconds, with the diagrams drawn as pictures. A workflow report's file is its business view with masked values only. The security report has no button: it stays on this machine. Every diagram has **PNG**, **SVG**, **Copy code** and **.mmd** in its bar, for slides, emails, draw.io or mermaid.live.

**Findings, questions and sign-offs.** kbx compares the code with itself, with no model, and lists where it contradicts itself: a button whose word does not match what it does ("Cancel" that deletes), a form that never sends what the server requires, a button shown to everyone that only some roles may use, a change with no access check found. It also lists what the KB cannot settle alone: screens nobody recorded, parts of screens nobody owns, requirements no code is tied to.

```powershell
kbx findings                    # the business rows and the queue (--developer: every row, with code lines)
kbx findings set FND-<id> --status accepted --note "why"   # or fixed, ignored; questions: --answer "..."
kbx signoff --list              # what can be signed: screens, parts of screens, features, capabilities, rules, objects
kbx signoff PAGE-<id> --layer business --note "checked with sales"   # a business analyst or product owner
kbx signoff PAGE-<id> --layer code     # a developer
```

- A decision or a sign-off is asked again only when what it was about changes. A business sign-off is not asked again when the code is only moved; a code sign-off is not asked again when only the wording changes.
- The access-check rows read each API's own handler only. If your application checks access in one place for every request (middleware, a gateway), those rows can be wrong: confirm with a developer before acting on one.
- The same is in the studio, under **Explore**, then **Decisions**: each reader decides and signs at their own layer.

To let colleagues on your network open the studio from your machine:

```powershell
kbx studio --host 0.0.0.0 --token pick-a-long-secret
```

It prints a link such as `http://192.168.1.20:4321/?token=pick-a-long-secret`. **Anyone with the link can edit the KB**, so send it only to the people who should. When Windows asks, allow Node.js through the firewall for **Private** networks only. A shared studio shows the security counts, not where the problems are.

### Step 27. Let Kiro read the code of each workflow

After you approve capabilities:

```powershell
kbx understand
```

For each workflow of an approved capability, kbx sends Kiro the code the workflow touches (its screens, actions, APIs and data; up to 1,500 lines). Kiro writes what happens, which rules apply, what is stored and who may do it.

Each claim names a file and lines. kbx keeps a claim only when the code Kiro quoted is really on those lines, and the critic then drops what the lines don't support. The result is a "How it works in the code" section on each workflow and capability page.

This is the one step that sends source code to Kiro. Values that look like secrets are masked. `.env` files, keys, tests and files outside the repository are never sent.

### Step 28. Build the final documents

```powershell
kbx book
kbx export book
```

`kbx book` writes again only what changed since Step 24. `kbx export book` writes the book and every capability page as **PDF and Word** files, with the diagrams drawn, in `.kbx\exports\`.

The documents in `kb\_docs\`, in reading order:

| For | File | Document |
|---|---|---|
| Everyone | `book.md` | **Start here.** The whole application in one narrative, with the glossary and the data in its appendix. Its numbers come from the KB and the reports, never from a model |
| Business | `brd.md`, `application\brd.md` | Business requirements of the whole product; a short product BRD with a map of every document |
| | `capabilities\<id>\index.md`, `brd.md` | Each capability in seven parts (overview, workflows, requirements, design, proof, health, gaps), and its BRD |
| | `modules\<id>\brd.md` | Business requirements of each module (and of each feature, below it) |
| | `functional-spec.md`, `ui-spec.md` | Each feature with its use case; each screen with what users do there and what its forms check |
| Technical | `tdd.md`, `application\tdd.md` | Technical design of the product and of the application |
| | `hld.md`, `lld.md` | High-level design; low-level design with each API and the data dictionary |
| | `services\<id>\tdd.md`, `modules\<id>\tdd.md` | Technical design of each service and module |
| | `openapi.json` | OpenAPI 3.1 description of every API |
| Testing and planning | `test-strategy.md`, `traceability.md` (and `.csv`), `wbs.md` | Test strategy; requirement → feature → screen and API → data → test; work breakdown |
| Business book | `business\start-here.md` and the documents it lists | For stakeholders, product owners and business analysts: the product on a page, capabilities, people and access (who a screen shows each action to against who may use it), business objects and their statuses, the screen guide, asked for against built, where new work goes, health, what needs a decision, and a brief per feature. No code, routes or commands |
| Developer book | `developer\start-here.md` and the documents it lists | The same facts with where each is in the code: run it (configuration names only, never values), system map, roles and access checks with file and line, words to code, screen atlas, findings with evidence, change impact, test map, reference, quality |

In the documents:
- _(proposed)_ after a link means nobody has approved that item yet;
- **TBD** means no source covers that section yet;
- diagrams with more than 15 boxes are cut into an overview and smaller parts.

**Other exports:**
- `kbx export doc brd.md tdd.md -f docx` exports any documents, in that order.
- `kbx export report FLOW-<id>` exports one workflow report. The ids are in the studio, under **Runtime**.
- Exports use the masked values. `--real` puts in this machine's real values: keep such a file on this machine.

**Change a document's layout:** in the studio, open the document and press **Edit template**. Your copy is saved in `kb\_templates\` and used from then on. **Back to built-in** removes it.

### Step 29. Commit the KB

```powershell
git add -A
git commit -m "kb: my-app described"
```

Before the first commit, check the KB as if it were sent:

```powershell
kbx privacy scan
```

It lists every secret, recorded value and personal value (e-mail, phone, IBAN, card, Microsoft id) with its file and line, masked. It exits with an error when something must not leave. Take it out of the page it is in. If it is the application's own text and safe to share, such as a support address, add it to `"privacy": { "allow": ["help@example.org"] }` in `kbx.config.json`. To stop a value kbx could not have seen (a customer's name, a test account), run `kbx privacy canary add "the value"`.

**What is committed:**
- Committed: `kbx.config.json`, `.gitignore`, `intake\` and `kb\`.
- Never committed: `.kbx\` (caches, recordings, saved logins, the agents). After a fresh clone of C, run `kbx kiro init` again.

To share the KB, add a remote and push:

```powershell
git remote add origin <url>
git push -u origin main
```

### Step 30. Publish to Confluence (optional)

Add the space under `"export"` in `kbx.config.json`:

```json
"export": { "confluence": { "baseUrl": "https://<your-site>.atlassian.net/wiki", "space": "<SPACE KEY>", "parentId": "<page id to publish under>" } }
```

Set the credentials in this PowerShell window only; kbx never writes them to a file:

```powershell
$env:CONFLUENCE_EMAIL = "<you@company>"
$env:CONFLUENCE_API_TOKEN = "<API token from id.atlassian.com>"
kbx export confluence --dry-run     # lists the pages; sends nothing
kbx export confluence
```

Confluence Data Center uses a personal access token in `CONFLUENCE_API_TOKEN` alone.

The space gets this page tree:

```
<product> knowledge base          "Start here": what business readers and developers read first
├─ <product> · Documents
│  ├─ Business documents          the book, the BRD, each capability's page with its BRD, module BRDs, specs
│  ├─ Technical documents         TDD, HLD, service and module TDDs, LLD
│  └─ Testing and planning        test strategy, traceability, WBS
└─ <product> · Business, Functional, API, Data…   one page per KB page
```

- **KB pages:** only the kinds readers open are published: capabilities, features, workflows, rules, roles, glossary words, screens, APIs, data, services. Components, tests, config, source files, stakeholders (people's names) and security controls are left out. `"types": ["all"]` publishes every kind.
- **Links** in the documents, including each statement's source links, open the Confluence pages.
- **Diagrams** are drawn as pictures, with their Mermaid code folded under each one. To change this, set `"diagrams"` in `export.confluence`:

  | Value | On the page |
  |---|---|
  | `"picture+code"` (default) | the picture, with its Mermaid code folded under it |
  | `"picture"` | the picture only |
  | `"code"` | the Mermaid code only |
  | `"macro"` with `"mermaidMacro": "<name>"` | your Confluence's Mermaid app draws it; ask your admin for the macro name |

- **Updating.** Run `kbx export confluence` again after each `kbx book`: only changed pages are sent.
- **Editing.** Edit the KB, not Confluence. A page someone edited in Confluence is reported and left alone; only `--force` replaces it.
- **Sharing the mapping.** Commit `kb\_meta\publish\confluence.json` so the team shares the page mapping.
- **Data:** the space receives the masked text of every published page, and the security report is never published. Check who can open the space before the first publish.

### Step 31. Generate and run journey tests (optional)

For workflows that change data, kbx can write Playwright tests from the KB and your recordings, then run them.

**Two things differ from every step before:** the test files are written into **folder B** (`e2e\kbx\`), and running them **creates and changes data**. Use a test environment you can reset.

1. In folder B, install Playwright's test runner: `npm i -D @playwright/test`.
2. In `kbx.config.json`, add `"testEnvironment": true` inside `record`. Without it, kbx refuses to run the tests.
3. Record the workflow first (Step 20): Kiro then sees the real path, labels and messages.
4. From folder C:

   ```powershell
   kbx journeys generate FEAT-create-project   # a feature id from: kbx ls -t Feature
   kbx journeys run --role user
   ```

Read each generated test before you rely on it. A test that names a label, route or message the KB doesn't hold is refused. The results appear in the studio under **Runtime**, and the **Business** view shows each feature as tested or failing.

---

## Keeping the KB up to date

**Is the KB still true to the code?**

```powershell
kbx check --current
```

It reads the code again into a copy of the KB, with no browser and no model, and compares the copy with the KB. Every page whose facts differ from the code is listed, with what changed (`auth: + requireRole("owner"); − requireRole("admin")`), and the command ends with an error. Run it in CI on every change to the application. `kb\_meta\pin.json` records the commit and the file fingerprints the facts were read from. Every document shows "Facts from the code as of commit …" under its title, and a work pack starts with **STOP** when its pages cite code that changed since. `--strict` also fails when the code changed without changing a fact (the pin lags).

**When the application's code changes:**

```powershell
cd D:\work\my-app
git pull

cd D:\work\my-app-kb
kbx map
kbx watch --auto --role user   # walks only the screens whose code changed
kbx group
kbx verify --critique
kbx book
kbx status                     # anything left to do?
git add -A
git commit -m "kb: refresh"
```

Only what changed is sent to Kiro again. Pages someone edited by hand are never overwritten. When a workflow's screens changed, record it again under the same name; the newest recording is used. Then look at what the change reopened:

```powershell
kbx findings                   # new findings, and decisions asked again because their code changed
kbx signoff                    # sign-offs to check again, per layer, with what changed
```

**For a pull request of the application:** in folder B, switch to the pull request's branch; then in folder C:

```powershell
kbx map                        # the KB reads the branch's code
kbx impact --diff main --pr    # main: the branch the pull request goes into
```

It prints a block for the pull request's description: the capabilities, features, screens and parts, workflow steps, findings and tests the changed files touch, and the sign-offs to check again. Switch folder B back and run `kbx map` again before the next refresh.

**A change request through the KB** (the KB inside folder B, see [Limits of this setup](#limits-of-this-setup)):

1. `kbx cr new "Cancel only before shipping"` opens a branch and a CR page. Fill in its three sections:
   - **Asked:** the request in the words of whoever asked.
   - **Acceptance criteria:** one line each, such as `- AC-1: Given a pending order, when the customer cancels it, then it is cancelled [RULE-…, API-…]`. The ids in brackets name what the criterion checks.
   - **To be:** how it works after the change.
2. Edit or add the pages the change needs: a rule, a planned API, a state.
3. `kbx cr submit`. Each criterion becomes a page the reviewers approve with the change.
4. `kbx cr approve --by <name>` plans the stories. Then `kbx work pack STORY-…` gives the builder its spec.
5. Build it. Name each criterion in the test that proves it: `test("a shipped order is refused [AC-2]", …)`.
6. `kbx work done STORY-… --commit <sha>` for work merged without a pull request.
7. `kbx map`, `kbx verify`, then `kbx cr accept`. The KB is written back:
   - the features and rules get "What was asked and changes made";
   - each criterion is linked to its test;
   - the pages next to the change are listed on the CR under "Check these after the change".

   Accept refuses while a planned page isn't found in the code, a criterion has no test, the code changed since it was read, or the change left a feature it touches less ready (`kbx ready --cr CR-…` shows which item fell). `--force --reason "…"` accepts all the same and keeps the reason.

**Is a feature ready to build from the KB alone?**

```powershell
kbx ready                                             # every feature, items 0 to 13
kbx ready --feature FEAT-… --confirm-scope --by <name> # the product owner confirms which pages the feature includes
kbx ready --feature FEAT-… --rebuild                  # for a new app: each finding also needs fix, keep or drop
kbx findings set FND-… --rebuild fix --note "why"
```

Each item says yes, partly or no, and what is missing. Where there is truly nothing (no integrations, no states), write it on the feature, `none: [integrations]` under `attrs`, and it counts as answered. Expect low scores at first: keys, roles and API contracts come from later kbx steps.

**When kbx itself changes:**

```powershell
cd C:\tools\kb
git pull
pnpm install
pnpm build
cd D:\work\my-app-kb
kbx version
```

- `kbx version` shows the version of each step. The changes are listed in `CHANGELOG.md` in folder A. When a writing step's version changed, the next `kbx book` rewrites what that step writes.
- To rewrite all summaries in a new style too, run `kbx book --force-enrich`. It costs a few hundred Kiro calls.

**To start again from nothing,** commit C first, then delete `kb\` (not `.kbx\`):

```powershell
Remove-Item -Recurse -Force kb
```

- **Lost:** everything in `kb\`, including your edits, approvals and interview answers. Copy `kb\_assets\interview\answers.md` first to keep the answers.
- **Kept:** `.kbx\`, which holds your recordings and Kiro's cached answers. After Step 18, `kbx watch --import` puts the recordings back into the KB.

---

## What leaves the machine

| Commands | Leaves the machine? |
|---|---|
| `kbx connect`, `map`, `docs`, `verify`, `check`, `debt`, `security`, `sla`, `ask` (questions), `review`, `status`, `studio`, `export openapi`, `export book`, `export doc`, `export report` | **No.** (`kbx connect` asks kiro-cli for its version only) |
| `kbx ask <files>`, `group`, `book`, `verify --critique` | **To Kiro:** facts from the code (names, routes, fields, checks), the text of your documents, KB text including your answers. Each run prints a `☁` line |
| `kbx understand` | **To Kiro:** excerpts of the code of each workflow (up to 1,500 lines), with secret-like values masked; never `.env` files, keys, tests or files outside the repository |
| `kbx watch` | The recording stays on the machine. The recheck of features afterwards may ask Kiro, with the same kind of facts (`--no-recheck` skips it) |
| `kbx journeys generate` | **To Kiro:** facts from the code and your recordings' steps (labels, routes, messages, masked); never entered values or API data |
| `kbx export confluence` | **To your Confluence space:** the masked text of the published pages and the diagram pictures |
| `kbx debt --online`, `kbx security --online` | **To the npm registry / OSV.dev:** public package names (and versions for OSV), nothing else |

Apart from `kbx understand` and short excerpts used for summaries, kbx never sends source code. It never sends screenshots, traces or videos, and Kiro's agents have no tools to read files.

**One check before anything leaves.** Every model call, Confluence page, tracker issue, work pack (`kbx work pack`), Word or PDF file and OpenAPI file goes through the same check first:
- A secret (a private key, a token, a password in a connection string) or a value a recording saw stops it. The message names the line and the kind of thing, never the value.
- On real data, e-mail addresses, phone numbers, IBANs, card numbers and Microsoft ids are masked, keeping their shape (`j***@c***`, `+## ## #### ####`).
- A work pack never quotes `.env` files, keys or saved logins. On real data, it also leaves out seed, fixture and dump files.

Each hand-over is written to `.kbx\egress\<day>.jsonl`: when, to whom, what for, its size and its SHA-256 fingerprint, with what was masked or stopped. The log holds no values. `kbx privacy log` prints it.

This check does not see what Kiro reads by itself in the IDE. When Kiro works in folder C, it reads `kb\` directly, so run `kbx privacy scan` before you open the KB in Kiro.

---

## Limits of this setup

- **Change requests.** `kbx cr`, `kbx work` and `kbx agent` create branches in the repository the KB lives in. Here that is folder C, not B. To use them, keep the KB inside B: run kbx from B with `"repo": "."`.
- **Code links point into B.** Keep B at the same path on every machine that reads the KB, or the links won't open.
- **Recordings stay on the machine that made them.** Others see the workflow pages, not the raw traces.
- **Supported stacks.** Full detail (APIs, screens, user actions, server checks, access checks, data reads and writes) for:
  - **front ends:** Angular, React (with Redux), Next.js;
  - **back ends:** Express, NestJS, FastAPI, Flask, Spring;
  - **data:** SQL migrations and queries (`pg`, knex), TypeORM, Mongoose, Prisma, Sequelize, SQLAlchemy, JPA.

  Other stacks get files, modules and services, but fewer APIs and screens.

---

## If something fails

First, run the failing command again with `--debug` (for example `kbx verify --critique --debug`). The log in `.kbx\logs\` lists every step and every Kiro call, with its time and any error. When you report a problem, send that log and the output of `kbx version`.

| You see | What to do |
|---|---|
| `kbx` is not recognized | Run Step 4 again in this window |
| `No kbx.config.json found` | You are not in folder C: `cd D:\work\my-app-kb` |
| `LLM profile "kiro" is not defined`, or an error about JSON | A typo in `kbx.config.json`: compare it with Step 6. VS Code marks a missing comma or quote |
| `kiro-cli did not answer --version` | kiro-cli is not on your PATH in this window |
| Exit code 4, or "agent not found" | `kbx kiro init --global` (Step 9) |
| `printed no answer`, or a timeout | Run `kiro-cli login` again, then the test in Step 2 |
| Pages contain stray text, colour codes or "Thinking…" | kiro-cli printed more than the answer. Keep the output of Steps 2 and 9 and report it |
| "too many requests" or "throttling" | kbx retries by itself. If calls still fail, use `--jobs 2`, or `"concurrency": 2` under `llm` |
| `kbx map` finds 0 endpoints | `repo` points to the wrong folder, or the stack is not supported |
| `kbx map` finds far fewer endpoints than you have | Routes share a path because their router mount was not seen. `kbx ls -t Endpoint` shows them; report the pattern |
| `kbx map` seems stuck | A file over 30 seconds is skipped by itself, with a warning. If it is still stuck, press Ctrl+C, run `kbx map --debug`, and read the last line of the newest log in `.kbx\logs\`. Exclude generated code in `discovery.options`: `"static": { "exclude": ["**/dist/**", "**/*.min.js"] }` |
| `the model started repeating itself`, or `model call(s) failed, so nothing was changed` | Run the same command again: answers that worked are kept. For documents, send smaller parts: `"intake": { "chunkChars": 4000 }` under `discovery.options` |
| `no readable text in the PDF`, or `the PDF is encrypted` | Export the document again as `.docx`, or without a password; a scan needs OCR |
| `nothing answers at http://…` | The application isn't running, or `baseUrl` in `record` is wrong (Step 19) |
| `no role "user"` | Add `"roles": [{ "name": "user" }]` to `record` (Step 19) |
| `no login for user` | Run `kbx watch --auto --role user` once and log in |
| No browser opens | Install Edge or Chrome, or set `"browser": { "name": "chrome" }` in `record` |
| The studio lacks a view this guide mentions | Update kbx ([Keeping the KB up to date](#keeping-the-kb-up-to-date)) and start the studio again |

---

## Appendix A. A complete kbx.config.json

All the settings this guide mentions, in one file. Only `repo` and the `llm` part are required; add the rest when the step that uses them comes.

```json
{
  "repo": "D:/work/my-app",
  "kbDir": "kb",
  "workDir": ".kbx",
  "data": "real",
  "discovery": {
    "plugins": ["static"],
    "options": {
      "record": {
        "baseUrl": "http://localhost:3000",
        "roles": [{ "name": "user" }, { "name": "admin" }],
        "browser": { "name": "msedge", "profile": true },
        "loggedIn": "text=Sign out"
      },
      "capabilities": { "splitAbove": 9, "areasFrom": 10 },
      "docs": { "maxFacts": 30000, "perKind": 150 },
      "understand": { "maxLines": 1500 },
      "static": { "exclude": ["**/dist/**", "**/*.min.js"] }
    }
  },
  "llm": {
    "localOnly": true,
    "profile": "kiro",
    "concurrency": 3,
    "profiles": {
      "kiro": {
        "providers": {
          "kiro-writer": { "kind": "kiro", "agent": "kbx-writer" },
          "kiro-critic": { "kind": "kiro", "agent": "kbx-critic" }
        },
        "routes": { "summarize": "kiro-writer", "generate": "kiro-writer", "critique": "kiro-critic", "code": "kiro-writer" },
        "cloud": ["kiro"]
      }
    }
  },
  "sla": { "apiMs": 1000, "screenMs": 2000 },
  "export": {
    "confluence": { "baseUrl": "https://<your-site>.atlassian.net/wiki", "space": "<SPACE KEY>", "parentId": "<page id>", "diagrams": "picture+code" }
  }
}
```

Every other setting is described in [how-to-use.md](how-to-use.md).

## Appendix B. The agent files

These are exactly the files `kbx kiro init` writes in Step 8. Create them by hand only if you can't run the command, in `D:\work\my-app-kb\.kbx\kiro\.kiro\agents\` (or `$HOME\.kiro\agents\`).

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

To pin a model, add a line such as `"model": "<id>",` to either file, or use `kbx kiro models --set` (Step 10).
