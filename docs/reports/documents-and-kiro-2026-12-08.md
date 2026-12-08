# Report: fuller documents, and Kiro as the model

_8 December 2026 · snapshots: [sample app](e2e-sample-2026-12-08/README.md), [Documenso](e2e-documenso-2026-12-08/README.md)_

## 1. Summary

- **The generated documents now read like documents, not lists.**
  - Every document opens with document control and an introduction.
  - The functional spec describes each feature in full, with a use case.
  - The LLD gives each API's parameters, responses and access checks, and adds a data dictionary.
  - The test strategy lists the test scenarios that follow from the specification.
  - Size, before → after (lines): sample app 767 → 1,297; Documenso 1,507 → 2,907; Documenso's functional spec alone 81 → 1,380.
- **Use cases come from a model, under checks.** With local qwen2.5:7b:
  - sample app: 9 of 11 features got one;
  - Documenso: 29 of 32 features got one;
  - the rest were refused, and their pages say why.
  - The checks caught invented buttons ("Export to CSV", "Add Recipient") and status codes no API returns. After one repair round, the models described those flows through the real APIs.
- **Kiro can replace the local models on a machine that has none.**
  - Switch with `kbx --llm kiro …`. The local setup is unchanged, and runs without the flag behave exactly as before.
  - Kiro is reached through `kiro-cli` (no API needed).
  - Tested with a stand-in `kiro-cli` through the real `kbx` binary. Not yet tried against the real Kiro service.
- **Tests:** 114 of 114 pass. The static benchmark is still 100% on all four test apps.

## 2. Document formats: what the market does, what kbx now does

The templates follow the common structure of each document type, at a lighter depth. Sections the KB cannot fill yet say what is missing and how to add it.

| Document | Reference format | Added |
|---|---|---|
| All seven | Document control and introduction (common to BRD, SRS, arc42, IEEE 829) | Control table: product, date, KB size, how settled the content is (confirmed / draft / proposed / waiting for review), where it came from (code, documents, interview, models, people). Introduction: purpose, audience, how to read the status marks, scope by functional area with counts, out of scope (rejected features) |
| BRD | Slite / Asana 7-part BRD; ISO 29148 business requirements | Executive summary (the product's vision, plus "what the system does" from the code), features at a glance by area, business rules, quality expectations |
| Functional spec | Cockburn "fully dressed" use case | One section per feature: description, use case (actor, goal, preconditions, trigger, main flow, alternative and error flows, outcome), what it is built from (screens, APIs with 🔒 where the code checks access, data, rules, requirements, tests), acceptance criteria, open questions |
| HLD | arc42 (introduction, context, building blocks, crosscutting concepts, decisions, quality, risks) | System overview, security table (APIs whose code checks access), quality requirements, risks and open questions |
| LLD | API reference practice | Per API, grouped by area: path and query parameters, body fields, responses with their meaning, access checks, data read and written, callers, feature, code. Data dictionary per entity |
| Test strategy | IEEE 829 / ISO 29119-3 test plan | Approach, coverage, and **test scenarios from the specification**: one per status code and access check of each API, and one per main and alternative flow of each use case |
| WBS, traceability | – | Document control and introduction |

### 2.1 Where the new content comes from

| Content | Source | Model? |
|---|---|---|
| API parameters, body fields, status codes, access checks | Read from each handler's code during the scan, for Express, Next.js, FastAPI, Flask and Spring. Shared code (middleware, base handlers) is not followed, so the LLD says "not in the handler", not "none" | No |
| Feature area | The feature's module, or for features from documents, the module most of its screens and APIs belong to | No |
| Test scenarios | Status codes, access checks and use cases already in the KB | No |
| Use case per feature | The writer model, from the feature's linked screens, APIs, rules and summaries | Yes |
| System overview | The writer model, from modules, features and data | Yes |

### 2.2 How model-written use cases are kept honest

Each answer passes deterministic checks before it is written. A refused answer gets **one repair round**: the model is told what was refused and why.

1. The actor must be a role the KB has; otherwise it becomes "User".
2. Every API path or route it names must be linked to the feature.
3. Every quoted name ('Send' button, "Orders" section) must appear in the facts the model was shown. *New: this caught the invented screens.*
4. Every status code it names must be one a linked API returns (401/403 when one checks access). *New.*
5. It may not use guessing words.
6. At least one step must touch the feature's screens or APIs.

**Ownership** follows the rules for other generated blocks:
- each use case records a hash of its inputs, so a rerun on unchanged input changes nothing;
- one a person edited is never overwritten;
- when a rewrite is refused, an outdated use case is replaced by a note saying why, not left in place.

| | Sample app | Documenso |
|---|---|---|
| First attempt (before checks 3 and 4) | 10 of 11; several with invented buttons and sections | – |
| With checks 3 and 4 | 7 written, 4 refused | 21 written, 11 refused |
| With the repair round | 9 of 11 | 29 of 32 |
| Refused, and why | "Create Order", "Promote to Manager" named but not in the facts | 2× steps not tied to the feature, 1× "Delete" button not in the facts |

**Example: Export orders to CSV, sample app**
- *First attempt:* "The user navigates to the 'Export Orders' section. The user clicks on the 'Export to CSV' button." Neither exists in the code.
- *Now:* "Send a GET request to /api/orders/export/csv. The system checks the user's role. If the user is a manager, the system retrieves all orders…" This is what the code does, and the manager-role precondition comes from its `requireRole("manager")` check.

**What still gets through**, for the reviewer to catch:
- **A name that also appears in an API path.** "Click the 'Send' button" passes because "send" is in `/api/documents/[id]/send`.
- **A real status code tied to the wrong cause.** "No permission → 400" passes because the API does return 400, but for a different reason.
- **Use cases inherit wrong links from the proposed feature.** "Cancel an order" (from the BRD) was linked to the delete endpoint, so its use case requires the admin role. That contradiction is visible in the spec and is exactly what a BA should catch.

Every use case says it was written by a model, and every feature stays `proposed` until someone approves it.

## 3. Runs with local models

Machine: laptop, i7-1165G7, 16 GB, no GPU, Ollama 0.35.1. Writer qwen2.5:7b, critic qwen2.5:14b.

**Sample app**, from scratch: code scan, then intake of the BRD and meeting transcript, then features, summaries, use cases and overview, then critique, then docs.

| Step | Time | Result |
|---|---|---|
| Code scan | 16 s | 12 APIs (now with interfaces), 3 screens, 6 components, 4 entities |
| Intake | 2.6 min | 9 proposals from the two documents |
| Features + summaries + use cases + overview | 17.8 min | 8 features from code, 31 summaries, 10 first-version use cases, overview |
| Critique (14b) | 11.6 min | 56 checks: 43 passed, 13 advisory notes, nothing sent back |
| Use cases with the new checks; then with repair | 5.6 + 5.4 min | 9 of 11 use cases |

**Documenso**, continuing the 7 December KB:

| Step | Time | Result |
|---|---|---|
| Rescan + use cases + overview | 25 min | 24 APIs with interfaces (12 show `getUserFromToken` checks), `errors` module, 21 use cases |
| Critique (14b) | 27 min | 188 checks: 137 passed, 50 advisory notes, 1 sent back (the same ResetPasswordPage summary as before) |
| Use cases with repair (two passes) | 11 min + one long pass | 29 of 32 |

One summary call (module Sessions) hung until the 15-minute model timeout. It was reported and skipped; the run went on. The four module summaries that the earlier run refused for guessing were refused again for the same reason, which is correct for modules with almost no code behind them.

## 4. Kiro as the model (option A)

On a machine with no local or cloud models, only Kiro, kbx runs the same steps through `kiro-cli`. Setup and use:

```bash
kiro-cli login                     # once
kbx kiro init                      # agents kbx-writer and kbx-critic; profiles "local" and "kiro" in kbx.config.json
kbx --llm kiro doctor              # each step shows kiro-writer / kiro-critic, reachable
kbx --llm kiro discover -p features --enrich
kbx --llm kiro verify --critique
```

| Concern | How it is handled |
|---|---|
| No API | Each prompt runs as `kiro-cli chat --no-interactive --v3 --agent kbx-writer` (or `kbx-critic`): the prompt goes in on stdin (no length limit), and the answer is read from stdout with colour codes and spinner frames removed |
| Kiro touching the code | The kbx agents have no tools; kbx passes no `--trust-*` flag, so a headless run refuses any tool use. kiro-cli runs in `.kbx/kiro`, a folder that holds no code |
| Switching | Profiles: `--llm kiro` or `KBX_LLM=kiro` per run, or `llm.profile` as the default. A config without profiles behaves exactly as before |
| Privacy | The `kiro` profile approves Kiro (`cloud: ["kiro"]`) and nothing else: any other cloud provider is still refused. Each run says, once per provider, which step's data goes where |
| Repeatability | Kiro has no seed; kbx's answer cache and the input hashes on generated blocks keep reruns from changing the KB |
| Writer and critic | Two agents; `kbx kiro init --model … --critic-model …` puts them on different models |
| Errors | Non-zero exits, timeouts and empty answers are reported, never used as an answer; exit 4 (agent not found) suggests `kbx kiro init --global` |
| Other CLIs | The same mechanism works for any command-line model (`kind: "command"`) |

**Not verified yet** (needs the Kiro machine):
1. That kiro-cli's plain-text output is only the answer.
2. That an agent with `"tools": []` answers without trying tools.
3. Whether agents in `.kbx/kiro/.kiro/agents` are found without workspace trust. The fallback is `--global`.
4. Speed, and the usage limits for about 230 calls on an app like Documenso.

## 5. Changes

| Area | Change |
|---|---|
| `@kbx/llm` | `command` provider (any CLI) and the `kiro` preset; LLM profiles (`llm.profiles`, `llm.profile`, `resolveLlmConfig`); per-service cloud approval; providers report the service they send data to |
| `@kbx/cli` | Global `--llm <profile>`; `kbx kiro init [--global] [--model] [--critic-model]`; doctor shows the profile and approved services; runs say where data goes; `--enrich` also writes use cases and the system overview |
| `@kbx/discovery` | API interface from handler code (`static/contract.ts`); `writeUseCases` and `writeOverview` with checks, one repair round, input stamps, refused-note replacement |
| `@kbx/docs` | New directives `control`, `scope`, `overview`, `features`, `endpoints`, `dictionary`, `testideas`; table option `only:`; column `area`; all seven templates rewritten |
| Docs | kb-format §6.1 (directives and generated blocks), getting-started (Kiro section, `--enrich` outputs), test plan (S-16, D-05…D-09, L-13…L-15) |
| Tests | 114 (was 104): Kiro end to end with a stand-in CLI, command provider, profiles and privacy, use-case checks and repair, document content |

## 6. Next

- **Try Kiro on the Kiro machine** and settle the four open points in section 4.
- **Option C, Kiro Crew:** a crew agent that drives the kbx steps end to end and hands back the review queue.
- **Close the leaks in section 2.2:**
  - check quoted names against screen and component names rather than any word in the facts;
  - tie each status code a use case names to the cause the code shows for it.
- **After a rescan, rerun `kbx discover -p features`** so features follow modules that moved (Documenso's `404` and `500` into `errors`).
