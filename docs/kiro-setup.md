# Running kbx with Kiro on another repository

This guide sets up kbx on a machine that has **Kiro (kiro-cli) but no local or cloud models**, and uses it to describe an application whose code lives in **a separate repository**.

You create two small files by hand. One command writes the Kiro agents, and kbx writes everything else.

kbx only reads your application's repository; it never writes to it.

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
    intake\                             optional: your BRDs, notes, transcripts
    kb\                                 kbx writes it: the knowledge base
        _docs\                          kbx writes it: BRD, specs, HLD, LLD, test strategy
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

### Step 7. Write `.gitignore`

Create `D:\work\my-app-kb\.gitignore` with this one line:

```
.kbx/
```

`.kbx\` holds caches and is not committed.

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
| `kbx kiro init --model <id>` | to pick the Kiro model for both agents (list them with `kiro-cli chat --list-models`) |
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

---

## Part 3: Describe the application

Run every command from folder C:

```powershell
cd D:\work\my-app-kb
```

### Step 10. Check the setup

```powershell
kbx doctor
```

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

### Step 11. Scan the code

This step uses no model and sends nothing off the machine.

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
- The product name is taken from B's folder name. To rename it, edit the `product:` line in `kb\kb.yaml`.

### Step 12. Add requirement documents (optional)

If you have BRDs, PRDs, notes or meeting transcripts:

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
   kbx intake intake\brd.md intake\kickoff-meeting.vtt
   ```

Each item proposed from a document must quote its source. Made-up quotes are rejected.

### Step 13. Propose features (the first Kiro run)

```powershell
kbx discover -p features
```

You will see a line like this, which is expected:

```
☁ generate: data for this step goes to kiro (provider "kiro-writer")
```

Check that features appear in `kb\` and that no errors are printed. This is the first real test of Kiro, so note how long it takes.

### Step 14. Summaries, use cases and the system overview

```powershell
kbx discover -p features --enrich
```

This is the long step: a medium-sized application takes a few hundred Kiro calls.

If it stops partway (a timeout, a usage limit), run the same command again. Answers already received are cached and not asked for again.

### Step 15. Check the results with the critic

```powershell
kbx verify --critique
```

The critic compares each summary with the code it describes.

If some checks fail, the command ends with exit code 1. That is normal: the failures go to the review queue.

### Step 16. Review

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

### Step 17. Build the documents

```powershell
kbx docs
```

The documents are written to `D:\work\my-app-kb\kb\_docs\`:

| File | Document |
|---|---|
| `brd.md` | Business requirements |
| `functional-spec.md` | Functional specification: each feature with its use case |
| `hld.md` | High-level design |
| `lld.md` | Low-level design: each API's parameters, responses and access checks; data dictionary |
| `wbs.md` | Work breakdown |
| `traceability.md` | Traceability matrix |
| `test-strategy.md` | Test strategy and test scenarios |

### Step 18. Commit the KB

```powershell
git add -A
git commit -m "kb: my-app described"
```

- **Committed:** `kbx.config.json`, `.gitignore`, `intake\` and `kb\`.
- **Not committed:** `.kbx\`. After a fresh clone of C, run `kbx kiro init` again to recreate the agents. You can skip that if they are in `$HOME\.kiro\agents`.

To share the KB, add a remote and push:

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

kbx never sends whole source files, and Kiro's agents have no tools to read them.

## Limits of this setup

- **No change-request flow.**
  - `kbx cr …`, `kbx work …` and `kbx agent …` create branches in the repository the KB sits in. Here that is C, not B.
  - To use them, put the KB inside B instead: run kbx from B, with `"repo": "."` in `kbx.config.json`.
- **Code links point into B.** Keep B at the same path on every machine that reads the KB, or the links won't open.
- **Supported stacks.**
  - Full detail (APIs, screens, parameters, status codes, access checks): Express, Next.js, React, FastAPI, Flask and Spring, with Mongoose data.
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
| `discover` finds 0 endpoints | `repo` points to the wrong folder, or the stack is not one listed above. |
| `kbx` is not recognized | Run Step 4 again in this window. |

kbx's connection to Kiro has only been tested with a stand-in for kiro-cli, not with the real service. Steps 9 and 13 are the first real checks.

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
