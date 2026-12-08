# Running kbx with Kiro on another repository

This guide sets up kbx on a machine that has **Kiro (kiro-cli) but no local or cloud models**, and uses it to describe an application whose code lives in **a separate repository**. Every file is created by hand, so you can see exactly what goes where.

Your application's repository is only read. kbx never writes to it.

## The three folders

| | Folder | What it is |
|---|---|---|
| **A** | `C:\tools\kb` | kbx itself (cloned from github.com/ashvolt/kb and built) |
| **B** | `D:\work\my-app` | the repository to describe |
| **C** | `D:\work\my-app-kb` | the knowledge base (KB) and its configuration, a new git repository |

The paths are examples. Wherever they appear below, use your own.

When you are done, C looks like this:

```
D:\work\my-app-kb\
    kbx.config.json                     file 1: settings, including the path to B
    .gitignore                          file 2
    .kbx\kiro\.kiro\agents\
        kbx-writer.json                 file 3: Kiro agent that writes
        kbx-critic.json                 file 4: Kiro agent that checks
    intake\                             optional: your BRDs, notes, transcripts
    kb\                                 created by kbx: the knowledge base
        _docs\                          created by kbx: BRD, specs, HLD, LLD, test strategy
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

It should print `OK`, and only that. Keep the output if there is anything else around it; see [If something fails](#if-something-fails).

### Step 3. Get kbx and build it (folder A)

```powershell
git clone https://github.com/ashvolt/kb C:\tools\kb
cd C:\tools\kb
pnpm install
pnpm build
```

To update later, run `git pull`, `pnpm install` and `pnpm build` in `C:\tools\kb`.

### Step 4. Make the `kbx` command

Run these two lines in every new PowerShell window:

```powershell
$kbxBin = "C:\tools\kb\packages\cli\dist\bin.js"
function kbx { node $kbxBin @args }
```

Check it works:

```powershell
kbx --version
```

To avoid typing them each time, add the two lines to your PowerShell profile: run `notepad $PROFILE`, paste them, save.

---

## Part 2: Create the KB folder (folder C)

### Step 5. Create the folders

```powershell
mkdir D:\work\my-app-kb
mkdir D:\work\my-app-kb\.kbx\kiro\.kiro\agents
cd D:\work\my-app-kb
git init -b main
```

### Step 6. File 1: `kbx.config.json`

Create `D:\work\my-app-kb\kbx.config.json` (Notepad or VS Code) with this content:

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

What to change, and what it means:

- **`repo`**: the path to folder B. Use forward slashes (`D:/work/my-app`) or double backslashes (`D:\\work\\my-app`). A relative path such as `../my-app` also works; it is read relative to this file.
- **`"profile": "kiro"`**: every model step uses Kiro, so you never need `--llm kiro`.
- **`localOnly: true` with `"cloud": ["kiro"]`**: Kiro is the only service kbx may send data to. Any other cloud model would be refused.

### Step 7. File 2: `.gitignore`

Create `D:\work\my-app-kb\.gitignore` with this one line:

```
.kbx/
```

`.kbx\` holds caches, and is not committed.

### Step 8. File 3: the writer agent

Create `D:\work\my-app-kb\.kbx\kiro\.kiro\agents\kbx-writer.json` with this content:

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

### Step 9. File 4: the critic agent

Create `D:\work\my-app-kb\.kbx\kiro\.kiro\agents\kbx-critic.json` with this content:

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

`"tools": []` means the agents cannot read files or run commands: they only answer the prompt kbx sends.

**Optional: choose the models.** List them with `kiro-cli chat --list-models`. Then add a line such as `"model": "<id>",` to file 3, file 4 or both. A critic on a different model from the writer catches more mistakes.

Files 3 and 4 are exactly what `kbx kiro init` writes. You can run that command instead of Steps 8 and 9, but it also adds a `local` profile to file 1.

### Step 10. Check that Kiro finds the agents

```powershell
cd D:\work\my-app-kb\.kbx\kiro
kiro-cli chat --no-interactive --agent kbx-writer "Reply with OK"
kiro-cli chat --no-interactive --agent kbx-critic "Reply with OK"
cd D:\work\my-app-kb
```

Both should print `OK`.

If kiro-cli says the agent is not found, copy the two files to your global Kiro agents folder and run the test again:

```powershell
mkdir $HOME\.kiro\agents -Force
copy D:\work\my-app-kb\.kbx\kiro\.kiro\agents\*.json $HOME\.kiro\agents\
```

---

## Part 3: Describe the application

Run every command from folder C:

```powershell
cd D:\work\my-app-kb
```

### Step 11. Check the setup

```powershell
kbx doctor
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

- **`repo` is wrong:** fix `repo` in file 1.
- **A route says `unreachable`:** kiro-cli is not on your PATH, or not logged in. Go back to Step 2.

### Step 12. Scan the code

No model is used and nothing leaves the machine.

```powershell
kbx discover
```

Expected:

```
created kb\kb.yaml (product "my-app"; rename it there)
✓ discovery.static brownfield files=… endpoints=… uiRoutes=… components=… apiCalls=… entities=…
✓ documents: 8 written, 0 unchanged (kb\_docs)
```

- Open `kb\index.md` to see what was found: APIs, pages, components and data.
- The product name comes from the folder name of B. To rename it, edit the `product:` line in `kb\kb.yaml`.

### Step 13. Add requirement documents (optional)

If you have BRDs, PRDs, notes or meeting transcripts:

1. Create the folder:

   ```powershell
   mkdir D:\work\my-app-kb\intake
   ```

2. Copy your files into `D:\work\my-app-kb\intake\`. Supported: Markdown (`.md`), text (`.txt`), Word (`.docx`) and meeting transcripts (`.vtt`, `.srt`).
3. Run, naming your files:

   ```powershell
   kbx intake intake\brd.md intake\kickoff-meeting.vtt
   ```

Every item proposed from a document has to quote it; made-up quotes are rejected.

### Step 14. Propose features (first Kiro run)

```powershell
kbx discover -p features
```

You will see a line like this. It is expected:

```
☁ generate: data for this step goes to kiro (provider "kiro-writer")
```

Check that features appear in `kb\` and that no errors are printed. This is the first real test of Kiro, so note how long it takes before going on.

### Step 15. Summaries, use cases and the system overview

```powershell
kbx discover -p features --enrich
```

This is the long step. A medium application takes a few hundred Kiro calls.

If it stops partway (a timeout, a usage limit), run the same command again. Answers already received are cached and not asked again.

### Step 16. Check the results with the critic

```powershell
kbx verify --critique
```

The critic compares each summary with the code it describes. If some checks fail, the command ends with exit code 1. That is normal: the failures go to the review queue.

### Step 17. Review

```powershell
kbx review                       # list what waits for you
kbx review approve 'FEAT-*'      # accept proposals (an id or a pattern)
kbx review reject FEAT-some-id   # turn one down; it is not proposed again
kbx review verify API-some-id    # confirm a machine-written page is right
```

Or review in the browser:

```powershell
kbx studio                       # then open http://localhost:4321
```

### Step 18. Build the documents

```powershell
kbx docs
```

The documents are in `D:\work\my-app-kb\kb\_docs\`:

| File | Document |
|---|---|
| `brd.md` | Business requirements |
| `functional-spec.md` | Functional specification: each feature with its use case |
| `hld.md` | High-level design |
| `lld.md` | Low-level design: each API's parameters, responses, access checks; data dictionary |
| `wbs.md` | Work breakdown |
| `traceability.md` | Traceability matrix |
| `test-strategy.md` | Test strategy and test scenarios |

### Step 19. Commit the KB

```powershell
git add -A
git commit -m "kb: my-app described"
```

This commits `kbx.config.json`, `.gitignore`, `intake\` and `kb\`. `.kbx\` is not committed. On a fresh clone of C, create files 3 and 4 again (Steps 8 and 9), unless you copied them to `$HOME\.kiro\agents` in Step 10.

To share it, add a remote and push:

```powershell
git remote add origin <url>
git push -u origin main
```

---

## Keeping the KB up to date

When the code in B changes:

```powershell
cd D:\work\my-app
git pull

cd D:\work\my-app-kb
kbx discover
kbx discover -p features --enrich
kbx verify --critique
kbx docs
git add -A
git commit -m "kb: refresh"
```

Only what changed is sent to Kiro again. Pages someone edited by hand are not overwritten.

---

## What goes where

| Step | Leaves the machine? |
|---|---|
| `kbx discover` (code scan), `kbx verify`, `kbx review`, `kbx docs`, `kbx studio` | No |
| `kbx intake`, `kbx discover -p features`, `--enrich`, `kbx verify --critique` | Yes, to Kiro: facts from the code (names, paths, routes, fields) and KB text. Each run prints a `☁` line saying so |

The application's source files are never sent whole, and Kiro's agents have no tools to read them.

## Limits of this setup

- **No change-request flow.** `kbx cr …`, `kbx work …` and `kbx agent …` create branches in the repository the KB sits in, here C, not B. To use them, put the KB inside B instead: run kbx from B with `"repo": "."`.
- **Code links point into B.** Keep B at the same path on every machine that reads the KB, or the links will not open.
- **Stacks.** Full detail (APIs, screens, parameters, status codes, access checks) for Express, Next.js, React, FastAPI, Flask and Spring, with Mongoose data. Other stacks get files and modules, but fewer APIs and screens.

## If something fails

| You see | What to do |
|---|---|
| `No kbx.config.json found` | You are not in C: `cd D:\work\my-app-kb`. |
| `LLM profile "kiro" is not defined` | File 1 has a typo; compare it with Step 6. |
| An error about JSON in `kbx.config.json` | A missing comma or quote in file 1; open it in VS Code, which marks the spot. |
| `kiro-cli did not answer --version` | kiro-cli is not on your PATH in this window. |
| Exit code 4, or "agent not found" | Copy files 3 and 4 to `$HOME\.kiro\agents` (Step 10). |
| `printed no answer`, or a timeout | Run `kiro-cli login` again, then the test in Step 2. |
| Pages contain stray text, colour codes or "Thinking…" lines | kiro-cli printed more than the answer. Keep the output of Steps 2 and 10 and report it. |
| `discover` finds 0 endpoints | `repo` points to the wrong folder, or the stack is not one listed above. |
| `kbx` is not recognized | Run Step 4 again in this window. |

kbx's connection to Kiro has been tested with a stand-in for kiro-cli, not yet with the real service. Steps 10 and 14 are the first real checks.
