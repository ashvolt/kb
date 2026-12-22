# Changelog

kbx has one version for the whole tool (`kbx --version`) and a version for each step (`kbx version`;
the list is in `packages/spec/src/versions.ts`). Every debug log and every line of `.kbx/runs.jsonl`
records both, with the git commit kbx was built from, so a result can be traced to the code that
made it.

How versions move:
- **kbx**: minor (0.x.0) for a release with new features, patch (0.x.y) for fixes only. All packages
  share it.
- **steps**: patch for a fix, minor when a step finds or writes more, major when its output changes
  shape or a rerun changes existing pages. Bump the step in `versions.ts` in the same commit as the
  change, and add a line here under "Unreleased".

When reporting a problem, include the output of `kbx version` and the debug log of the run
(`kbx <command> --debug`, then `.kbx/logs/`).

## Unreleased

- **studio 1.10.1: documentation trees only when used.** The left menu shows a documentation tree (such as SDLC) only when `kb.yaml` lists it under `layouts` or its folder (`kb/_sdlc`) is already written; `kbx docs --layout sdlc` still writes it. The Kiro guide no longer asks for the SDLC tree.
- **glossary 1.0.0, enrich 1.3.0, narratives 1.2.0, sections 1.2.0, docs 3.3.0: a glossary, and each page written for its readers.** `kbx book` first writes the product's glossary (`discover -p glossary`): the words of its domain, found without a model in the data the application keeps (its tables, by name, without machinery such as sessions and migrations) and the roles people have, at most 60, the most used first. The writer defines each in one or two plain sentences from what the KB shows about it (its fields, the screens and features that use it, what their summaries say), as a Term page; a word the KB does not explain gets no entry, and words people defined (`kbx ask`, the interview, the studio) are kept as they wrote them. Answers are cached; without a model the definitions made before stay. The glossary is in the BRD and in the book's new appendix E. Every writer now writes for the page's readers: business pages (capabilities, features, workflows, screens, roles, rules, the BRD and the book) for people who never saw the code, with no class, file, table or column names, API paths or HTTP methods: an answer with them is asked for once more. Pages about the code (components, APIs, data, modules, services) and the TDD, HLD and LLD sections for developers, with exact names. A template's fill can set its readers with `for: business` or `for: technical`. Each prompt gets the glossary words its facts use, with their definitions, so a word means the same on every page. The prompts changed: the next `kbx book` writes the sections again; `kbx book --force-enrich` writes the summaries again too. `kbx book --no-glossary` skips the glossary.
- **record 2.5.3: the watch window is a normal browser window.** Every page was 1280×800 pixels, also in a window someone looks at: the page did not follow the window, zooming did not behave as in a browser, and on a laptop screen with display scaling (1280×720 usable at 150%) the bottom of the page, often its buttons, was off screen. A visible window now opens maximized and its page is the window's size, as in the person's own browser; `record.browser.viewport` still sets a fixed size, and a `--window-size` or `--start-…` switch in `record.browser.args` is used instead of maximizing. Headless runs keep 1280×800, so their screenshots have the same size each run.
- **record 2.5.2: the recording panel no longer changes the app's page.** Since 2.5.1 the panel moved itself inside an open modal dialog of the app, so the app's own CSS (`:last-child`, `:empty`, child counts) and its framework saw an extra element there, and the dialog could look different while recording. The panel is now never inside the app's elements: it is the first child of `<html>`, in the browser's top layer, where it takes no room and no rule of the app reaches it. It looks and moves as before and is still shown over the app's dialogs; while a modal dialog is open the browser keeps clicks inside that dialog, so Ctrl+Alt+R starts and stops then.
- **record 2.5.1: the recording panel is always there, and movable.** The panel (Start, Pause, Mark step, Stop) could be hidden: under the app's own dialog or popup (which sit above any z-index), off screen when the app's page has a `transform`, `filter` or `zoom`, or gone when the app removed what was beside its body. It is now in the browser's top layer, inside an open modal dialog of the app while one is shown (everything else is inert then), put back when removed, and kept inside the window when dragged or when the window gets smaller. Where it was dragged is kept by kbx, not in the app's storage, so the next page and new tabs show it there. Its clicks, keys and drags no longer reach the app (a menu that closes on an outside click stays open). Dragging works by the title line, and by the dot when collapsed.
- **record 2.5.0: the login is kept for the pages that follow.** kbx changes nothing in the app, so it blocked every POST, PUT and DELETE to it, during the login and the walk, except to known login sites. An app that gets its token from its own backend after the Microsoft sign-in (`/api/auth/…`, `/token`, `/session`, `/authenticate`, `/refresh`), or that reads with a POST (a search, a list, a GraphQL query, `GetOrders` in .NET), then had no token or no data, and its pages did not load. These now go through; a GraphQL mutation and other changes are still blocked. Each blocked call is said once, with the setting that lets it through: `record.allowPosts` (path globs). After the login kbx waits until the app has stored its token (what it keeps has not changed for 1.5 s, at most 15 s) before saving it, says what was saved by name and count only (cookies by site, local and session storage keys; never a value), and warns when no token or login cookie is among them.
- **record 2.4.2: a setting kbx does not use is said.** A name in `discovery.options.record` that is not a kbx setting (`settleMS`, `settle`, `readyselector`) was ignored without a word; kbx now warns, with the name it is closest to. A name written twice in one object of `kbx.config.json` (two `"record"` blocks, say) was cut to the last one by JSON; kbx now warns that only the last one is used.
- **record 2.4.1: the walk waits for its own tab; kbx says how long it waits for a page, and why a page was not ready.** The wait of `kbx watch --auto` looked at the tab kbx last saw opening: with a browser profile, a start page or restored tab Chrome opens beside the walk was found ready at once, and the walk went on while its page was still loading. It now waits for the tab it drives. `kbx watch --auto` prints at the start how long it waits for each page (`record.settleMs`) and, when a page is still not ready at that time, once per page and reason: a request still loading (and which), a loading indicator showing (and which), the page still changing, or the `readySelector` not shown. `record.settleMs` and `record.pageTimeoutMs` take `30000` or `"30s"`; a bare number under 100 is refused, saying it is in milliseconds.
- **record 2.4.0: pages are walked and shot once they have loaded and painted.** The wait before each click, scroll and screenshot (`kbx watch --auto`, `kbx record`) ended as soon as no API call was in flight, often right after the page's HTML, while its scripts, chunks or spinner were still there. It now waits for the load event, for every request the page needs (scripts, chunks, images, fonts and API calls; a long poll or stream is not waited for), until no loading indicator shows (`aria-busy`, progress bars, spinners, skeletons) and the page has not changed for 400 ms, then for a painted frame. At most `record.settleMs`, now 10 s by default (was 2 s). New in `record`: `readySelector`, something shown only when the page is ready, and `busySelectors`, the app's own loading indicators.
- **word-pdf 1.0.0: the book, documents and workflow reports as Word and PDF.** `kbx export book` writes the book with its capability pages as chapters, `kbx export doc <files...>` any documents from `kb/_docs`, and `kbx export report <FLOW-id>` a workflow report (`--developer` adds every event with its element and API calls; `--real` the real values from this machine's recording, with a warning). `--format pdf|docx|both` (default both), `--out` a file or folder; by default the files go to `.kbx/exports`, outside the KB. The diagrams are drawn with Mermaid in a headless browser (the one kbx records with, `record.browser`) and the PDF is printed by it; the Word file is written by kbx itself, with headings in Word's navigation pane, a contents list, tables whose header repeats on each page, lists, code, page numbers and the diagrams as pictures. Links between chapters stay links in both files; a link to another KB page becomes its text; web links stay. A diagram that cannot be drawn is shown as its text, and said so. Nothing is sent anywhere.
- **capabilities 1.1.0, spec 0.1.7: business areas, and capabilities too big for one page.** When the application has 10 or more capabilities (`areasFrom` in `discovery.options.capabilities`, 0 turns it off), `kbx group` asks the model to group them into business areas; each area needs 2 or more known capabilities, its title may not be a capability's, and there must be at least 2 areas. Areas are new pages (`AREA-…`, `business/areas`), proposed for review, with `part_of` links from their capabilities (a capability from a document or a person gets the link only). A proposed capability whose features take part in more than 9 recorded or tested workflows (`splitAbove`) is sent back to the model once to be split into 2 to 4; one still that big, or one a person approved, gets a "Could be split" section instead.
- **docs 3.2.0: business steps in the book, big diagrams cut, areas.** The workflows of a capability page list each workflow's business steps ("1. Sign in · 2. Upload document · 3. Add recipient"). A diagram with more than 15 boxes is cut into an overview and one diagram per part: the capability map (one per capability, with the areas in the overview), use cases (per capability), the screen flow (by module, then by what links the screens; the overview counts the moves between parts), the sequence (up to 4 screens and 8 APIs a diagram, where before it showed the first 10 APIs only) and the data model (by module, each part listing its links to the others). The book's appendix A groups capabilities by business area, and its next steps say when a capability has more than 9 workflows or when 10 or more capabilities have no areas. The workflow report's code moved from the studio to `@kbx/docs`.
- **studio 1.10.0: business steps in the workflow report.** A run without names of its own is cut into business steps, found from the steps alone with no model: a step ends when data is sent, a form is submitted or a dialog with work in it closes; moving to another screen after work starts the next; clicks that only move between screens join the step they lead to. Its name is the button's own when it says what is done ("Upload document"), else what the call that sent data does ("Send document" for `POST /documents/:id/send`), else the fields entered; the same step twice in a row is one. Each shows a line of what happened ("On Sign in: enters Email, Password; clicks “Sign in”") and, in red, what did not work. Names marked while recording still win. The Business view shows each capability's business area.
- **studio 1.9.0: a menu in four parts, and the reports.** Read (home, the book, the capability pages, the other documents, documentation trees), Reports (speed, technical debt, security, with a count of open critical and high findings), Explore (the graph, the lenses, pages by kind) and Work (review queue, board, change requests, interview, whiteboards). A report page lists findings by level with why, fix, where and workflows; status, a level of your own (or back to the measured one) and a note are kept in `kb/_reports/decisions.json`, the same file `kbx <report> set` writes, also for several findings at once. The full security report is shown only by a studio on the machine that ran `kbx security`; a shared studio (`--host`) shows its counts. The graph can colour features and capabilities by what shows them working (tested, recorded, walked only, test failing, no runs).
- **docs 3.1.0, sections 1.1.0: the book.** `kbx book` (and `kbx docs`) now writes `kb/_docs/book.md`: one narrative for the whole application, a few pages read from start to end (what it is for, what people can do with it, how it is built, how well it works, what is not known yet and what to do next), with the data in an appendix (A: capabilities with their workflows, screens, APIs and the rules checked in the code, and the capability map; B: requirements; C: design; D: gaps and open questions). Sections 1 to 3 are drafted by the model from the KB and the sources; every number (proof, the reports' open findings by level, gaps) and the next steps are written by kbx from the KB, the reports in `kb/_reports` and `kb/_understand`, never by a model. Security appears as counts only, from `security-summary.json`. Each capability also gets `kb/_docs/capabilities/<id>/index.md` with the same seven parts: overview, workflows (the claims `kbx understand` checked, the workflows people or tests took, screen flow, sequence), requirements, design (APIs, data, states), proof, health (its open speed and technical debt findings) and gaps. The book is written for every KB unless `kb.yaml` says `book: false`. The model that drafts sections now also sees the capabilities and the claims checked in their code. Stale capabilities are left out. TBD notes name `kbx book` instead of `kbx discover -p docs`.
- **understand 1.0.0, steps 1.1.0: step 5, kbx understand.** For each workflow of an approved capability (its recorded or tested journeys; its features' code when it has none), kbx picks the code the workflow touches (its screens, actions, components, APIs and data), masks secret-shaped values and sends numbered excerpts to the code model (default 700 lines per workflow, `--max-lines`). A short file that only passes code on (a re-export, a wrapper) is followed to the code it imports, also into the monorepo's own packages; database migrations are left out (the schema says the same once). The model answers with claims (a step, rule, data, permission, error or outside service), each naming a file and lines and copying the code it rests on. kbx keeps a claim only when that code is on those lines, layout and quote marks aside, with `...` allowed for code left out (a miscounted line moves to where the quote is; the lines recorded are where the code really starts and ends), drops guesses, and lets the critic drop claims their lines do not support (`--no-critic` skips it); a rejection whose reason names numbers or code the lines do not hold does not count. The model may ask once for up to three more files; `.env` files, keys, tests, dependency folders and paths outside the repository are never sent. Answers are cached, and cached claims are checked again on every run, so a claim whose code changed is dropped. Results: `kb/_understand/understanding.json` and `.md`, and a "How it works in the code" section on each workflow and capability page. `kbx status` shows the step.
- **security 1.0.0: the security report.** `kbx security` looks for signs of risk on this machine, without a model and without the network: secrets written in files (reported as kind, file and line, never the value), `.env` files in git, packages that run a script when installed (critical when the script downloads or runs something from outside), names one letter off a popular package, packages from git, tarballs, plain http or other registries, obfuscated code (a decoded string run as code, long encoded blobs, packed scripts) and endpoints that change data with no access check in their handler. Each finding is ranked on the report's own scale. The full report stays in `.kbx/reports/security.md`; the KB gets only the counts (`kb/_reports/security-summary.json`), unless `--share`. `--online` asks OSV.dev about known vulnerabilities for the exact public versions in the lockfile; `--import` adds SARIF (Snyk, Semgrep, CodeQL, Trivy, …) and `npm audit --json` results. Lockfiles read: package-lock.json, pnpm-lock.yaml (also pnpm's two-document files) and yarn.lock. Not an antivirus, and it says so.
- **debt 1.0.0: the technical debt report.** `kbx debt` reads the code and the package files, with no model and without the network, and writes `kb/_reports/debt.md` and `debt.json`: frameworks that get no more fixes (critical), deprecated packages, packages no file imports, one package at several versions, files over 1000 lines, files that import each other in a circle (type-only imports left out), copied blocks, TODO and FIXME notes per folder, features without a test and endpoints nothing calls. Each finding has its own level, an effort, and how often its files changed in the last 12 months: code that changes often moves up a level, code untouched for a year moves down, and what changes most comes first. `--online` also asks the npm registry which packages are outdated or deprecated, for public package names only, and later runs keep its answers. `kbx debt set` keeps decisions like `kbx sla set`.
- **sla 1.0.0, record 2.3.0: the speed report.** Recordings now measure, per step, how long until the screen was ready (its calls answered and the screen stopped changing), a full page load (first byte, first paint, largest paint), the files downloaded, long tasks and layout shift, as the browser itself reports them (times, sizes and file paths only). `kbx sla` turns the recordings into `kb/_reports/sla.md` and `sla.json`: slow API calls and screens, failures and timeouts, calls repeated on a screen, screens that move, a busy script, each ranked critical (a recorded workflow failed or timed out), high (over twice the target), medium (over) or low (close), with the likely causes it measured (calls one after another, a slow server, repeats, downloads, the script, drawing after the data), a suggested fix and where it was seen. Targets default to 1 s for a call and 2 s for a screen, an NFR linked to an endpoint wins, and `"sla"` in `kbx.config.json` changes them. Only the newest recording of a workflow, and the newest walk of a screen, count. `kbx sla set <id>` keeps a status (open, accepted, fixed, ignored), a level of your own and a note in `kb/_reports/decisions.json`. A local measurement, said so on the report.
- **steps 1.0.0: one command per step, and `kbx status`.** Building a KB for an existing application now has eight steps with a command each: `kbx connect` (settings, KB folder, checks; was init and doctor), `kbx map` (the code scan and the services), `kbx watch` (the new name of `kbx record`), `kbx group` (features, modules, capabilities; `--only` for some), `kbx verify`, `kbx ask` (the interview; with files, intake), `kbx book` (summaries and use cases, BRD and TDD sections, documents, OpenAPI). `kbx understand` comes later. `kbx status` shows each step as done, partly, to do or to run again because the code, the recordings or the answers changed since, with what the KB holds (pages, APIs, walks, pages not walked yet, proposals waiting, open questions) and the command to run next; `--json` for scripts. Each step ends with that next command. On an app with more than 40 pages and no modules, it says to group the modules before the walk, which otherwise covers only 40 pages. The older commands work as before and print, on stderr, the step they belong to now. The KB format is unchanged.
- **record 2.2.0: logging in with Microsoft and other login sites, browser settings.** `kbx record --auto` recognises a login on another site (Microsoft, Google, Okta, a company's own), in the page or a popup, waits until the app has its token, and keeps the login, now with the session storage where Microsoft's library keeps it. A login that runs out during a walk is renewed and the page opened again; an answer posted back to the app (`/signin-oidc`) is no longer blocked. New settings: `loggedIn` (how to see that someone is logged in), `loginOrigins`, and `browser` as an object: `name`, `path`, `profile`, `viewport`, `locale`, `timezone`, `proxy`, `ignoreCertificateErrors`, `args`, `slowMo`. Recording by hand starts with the saved login. Without a window (`--headless`) a needed login is an error at once, not a wait of 10 minutes.
- **record 2.2.0, privacy fix: a password typed before Start is no longer in the HAR.** When a person logged in by hand in the recording window, the raw `session.har` on that machine held the login. Now only the app's own requests after Start are kept in it, without cookies and tokens. **Recordings made earlier:** delete their `raw/session.har` files; kbx does not need them.
- **journeys-generate 1.5.1:** a new `playwright.config.ts` can use the browser program set in `record.browser.path`.
- **studio 1.8.0: diagrams can be zoomed.** Every diagram has buttons to zoom in and out, show it at 100%, fit it, and open it in full screen; drag to move it. Ctrl+wheel (or a trackpad pinch) zooms on the page, the wheel alone in full screen; `+`, `-`, `0` and Esc work from the keyboard. Text stays sharp at any size. Fixed: table cells showed `<br>` instead of a new line.
- **record 2.1.0, journeys 3.1.0, studio 1.7.1: the autopilot walks only what is missing.** `kbx record --auto` leaves out a page that a recording by a person, an earlier walk or a journey test already shows in the same role, as long as the page's code has not changed since. It walks a page never recorded, one whose code changed, one not reached or with a failed call last time, and actions nobody tried yet. With nothing to walk it opens no browser. `--dry-run` lists the pages to walk with the reason, and those left out; `--full` walks everything. Each recording now stores a fingerprint of the code behind its pages; recordings made before this have none, so the first walk after the upgrade covers everything once. Walks of one module are merged in its flow page (each page as last walked) instead of the newest replacing the older ones; recordings by people are never merged. The workflow report takes each step's values and screenshot from the walk it came from. Fixed: what the first screen shows was sometimes listed twice, or missing when the recording was slow to start.
- **studio 1.7.0: workflow report.** Every recorded session, walk and test run has a report (**Report** in the Runtime view, **Workflow report** on its flow page), told for two readers with a switch. **Business**: where it starts and ends, the parts of the workflow (your marks, or else one per screen) with what the person did, what the app did and which data was sent or loaded, a screenshot per part, and a table of the information entered; no paths or codes. **Developer**: every event with its time, tab, element, links to the action and screen in the KB, screen changes, and each API call with status, time, fields and the real request and response. On the machine that recorded it, a second switch shows real values or masked ones; a shared studio (`--host`) never serves real values, API data or the recording's screenshots.
- **record 2.0.1: an app's own token does not cost the trace.** The trace and HAR are dropped only when a password or payment field was used, not when a request carries a field named like `token` (its value is still redacted).
- **record 2.0.0, journeys 3.0.0, journeys-generate 1.5.0: what was entered, what changed on the screen, what the API carried.** A recording now has the value typed, selected or ticked in each step, Enter and double-clicks, and what the screen did after it: dialogs opened and closed, field errors, fields the app filled in, table row counts, buttons enabled or disabled. Each API call has its query parameter names and the names and types of the fields it sent and returned. **Real values and API data stay on the machine that recorded them** (`raw/details.json`); the session, the KB and prompts get masked values (`j***@x.com`), and clicked table rows and messages have data masked too. Passwords and payment fields are never kept: when one was used while recording, the trace and HAR are dropped. `record.valuesInKb` is `masked` (default), `real` or `none`; `record.values: false` reads no values or API bodies. Flow pages show the values and screen changes in the step table and a new "Data exchanged" table. **Screenshots are no longer put in the KB by default**, because they show real data: a rerun takes them out unless `screenshotsInKb` is true or `valuesInKb` is `real`. Generated journey tests find masked text by its shape. Recordings made before this version keep the row text they had: record again, or check their flow pages before committing. **A workflow can move between browser tabs:** a tab that opens (a link, a popup window, Ctrl+click), a switch to another tab and closing one are steps of their own; each step, API call, screen change and screenshot belongs to its own tab, and actions are matched on the page that tab shows. Popups opened with `window.open` are recorded (before, nothing in them was). Another site (a payment page, single sign-on) is a step with the site's name only, and nothing done there is kept, unless it is in the new `record.appOrigins`. Clicking the panel during a screenshot no longer reaches the app. `journeys generate` still plans tests for one tab. Not covered yet: iframes, WebSockets, GraphQL field names.
- **studio 1.6.0: Business and Technical lenses.** Beside Runtime, the sidebar has two views of the same KB. **Business** lists capabilities and their features (and features not in a capability yet), each with its kind, module and how well runs show it: tested (with passed/total), test failing, recorded, walked by the autopilot only, or no runs; open one to see its runs. A flow shows a feature when it tests it (its test case verifies the feature), takes one of its actions or calls one of its APIs; opening a screen is not enough, and a screen or API that implements more than two features (a list page) counts for none. **Technical** lists services with their folder and what they depend on, then modules with their areas and the features, screens, components, APIs and data in each. Pages kbx no longer finds are left out and counted. On Documenso: 17 features, Send a document 1 of 2 tests passing, Sign up and manage user profile 2 of 2.
- **journeys 2.1.1: screen flows parse.** A screen-flow arrow's label is quoted, so a click on “Open Source Waiver (Example PDF)” no longer breaks the diagram (Mermaid read the parenthesis as a shape).
- **studio 1.5.0, journeys 2.1.0: where the runs are.** `kbx journeys run` also writes Playwright's HTML report (`.kbx/playwright-report/index.html`) and a JSON result file; each imported test run carries its outcome (passed, failed, timed out, how long, the first line of the error), shown as **Outcome:** on its flow page. The studio has a **Runtime** view: test runs, recorded sessions and autopilot walks, newest first, with outcome, steps, calls and failed calls, and a link to the report it serves from that folder only.
- **studio 1.4.0: one tree, no emoji.** A documentation tree (SDLC) is one link in the sidebar; its folders and pages are in the tree beside the page, not listed twice. The studio's menus, badges and tree carry words instead of emoji; a status shows as a coloured dot and its name.
- **docs 3.0.0, verify 2.0.0, derive 2.0.0, journeys 2.0.0: words, not emoji.** Documents, SDLC pages and KB pages no longer carry emoji marks. An item not yet approved shows its status after its link (_(proposed)_, _(draft)_…); approved and verified items carry none. Sections a model drafts are marked _(drafted)_; what comes from the KB as it is carries no mark; TBD and pages written by people say so in words. APIs that check access are marked (access checked), gaps in the traceability matrix **Gap:**, verification checks (passed), (warning), (failed), failed calls in flows (error). Diagrams show actors by name. A rerun rewrites existing documents and pages.
- **scan 1.8.0, services 1.3.0, journeys-generate 1.4.0: fuller generated tests.** react-hook-form rules (`register("x", { required, pattern, minLength, … })`) are field checks, with their own message or the text the form shows under the field on error ("Invalid Email"). What an inline handler shows (`toast.error(…)` in `onClick={() => …}`) is that action's. Services traces each action's own lines through the helpers it imports, so a button calling `sendSigningRequests(doc)` from another package calls POST …/send (the screen-wide call list no longer stands in for it). Generated tests blur a field before expecting its message, use the newest of same-named elements (`.last()`: a dialog's "Send"), and the prompt says how to break a check. A click that opens a dialog (`setOpen(true)` with `<Dialog open={open} title=…>`) says so, and the dialog's own buttons are marked as in it. A plan is checked page by page: an element another page shows must be reached first, by a link, a recorded click or a table row ("Add Signer" is on the recipients page, not on /documents), and a refusal names the click that leads there. A click that opens a dialog followed by an API its button calls gets that button's click added. On Documenso, the recipients screen now shows Send → POST /send, Email → POST recipients, and the "Invalid Email" check; the generated happy path sends the document (POST /send 200, with a local SMTP sink in the test environment).
- **enrich 1.2.0: no summaries nobody reads, and shorter answers.** A screen's actions and the tests get no summary (no document shows one; `--only` still asks): on Documenso that is 76 of 275 model calls, ~40 min on a laptop CPU. An answer is capped at 320 tokens (was 1024: a rambling one took 3 min), and a summary cut off mid-sentence is refused. A refused summary is asked again once with the reason (four Documenso modules failed on "appears to be" every run). The enrich output says how long each part took.
- **narratives 1.1.1: punctuation inside quotes is the sentence's.** A use case or "How it works" quoting “Name,” or “Back to home,” (the comma inside the quotes) is no longer refused as naming something the facts do not hold.
- **journeys-generate 1.3.0: plans are kept.** The model's answers are kept in `.kbx/journeys/plans/` by prompt, and the file stamp carries a render version: a rendering fix rewrites unedited files from the kept plans with no model call (the Documenso plan took 8–32 min to write). A plan that passed only when asked again is kept for the first question too, so a model whose first answer breaks is not asked it every run. Roles the model invents (`tr`) become text locators, and data rows are described as clicked by their text. `--force` asks again.
- **scan 1.7.0: links and clicks handed to components are actions.** `<Link href>` and `<a href>` with no handler are navigation actions, labelled by all the text inside (`<Link><a>Settings</a></Link>`); links mapped from a const array in the same file (`navigation.map((item) => <Link href={item.href}>{item.name}</Link>)`) give one action per entry. A click or submit handed to a component (`<Button onClick>Save</Button>`) is an action on that component; its other props stay its API. Documenso: 48 new actions.
- **journeys 1.4.0: recorded clicks match by tag when their text is data.** A click on a table row showing a document's title matches the only unlabelled click action on that tag on the page (from the recording's tag and selector). Chained Playwright locators (`a.or(b).first()`) are read by their first locator, not `nth=0`, and the framework's own requests (`/_next/data/…`) are dropped from traces as the recorder already did. Documenso: the recorded workflow's unmatched clicks 4 → 1 (two "Save" buttons on one screen), verify warnings 8 → 5.
- **journeys-generate 1.2.2: components named like buttons and links get those roles** (`Button`, `IconButton`, `NavLink`).
- **features 1.5.1, modules 1.0.1, capabilities 1.0.2: a critic's rejection must be about what it was shown.** A rejection whose reason names specific words its facts never mention (a small model copying the example in its instructions) is asked again once, saying so; a second such answer does not count, and the page says the code's evidence was kept.
- **Same versions: one more recorded session no longer re-asks the critics.** Their prompts said "3 of 9 sessions" or "40% of pairs"; they now say only the kind of evidence (none yet, used together, never together; some or most pairs), so a session changes a prompt only when it changes what the sessions show.
- **journeys-generate 1.2.1: fields found when their label is not tied to them, and saved on blur.** A label fill falls back to the first field after a `<label>` with exactly that text and takes the newest row (Documenso's labels point at `htmlFor="name"`, so its inputs have no accessible name). A fill followed by an awaited API answer blurs the field, for fields that save on `onBlur`. The Documenso "Send a document" tests pass (3 of 3).
- **scan 1.6.0: React fields with no handler are actions.** `<label>Email</label><input {...register(...)} />` (react-hook-form, uncontrolled inputs) had no fact, so journey tests could not type into Documenso's signer fields. `input`, `select` and `textarea` become `input` actions labelled by a wrapping or preceding `<label>`, else `aria-label` or `placeholder`; the control is the `register("…")` or `name`, never a template string. Hidden and button inputs are left out.
- **journeys-generate 1.2.0: roles come from the code.** A click the model calls a link or button gets the role its tag gives it in the KB; a label known only from a recording (a clickable table row) becomes a link-or-button-or-text locator. The Documenso test had waited on `getByRole("link")` for a table row.
- **features 1.5.0: tidier feature sets.** A feature lives in the module most of its parts declare (a settings screen that also opens the Stripe portal took "Update user profile" to Stripe). A merge the critic or the checks turn down still lets each of its features pair with a nearly-same-title feature tied by the code ("Sign documents" and "Sign a document"), judged and criticised again. A title that only leads somewhere ("Navigate to settings", "Redirect users based on session") over code that only redirects or links, with no API part, is navigation, not a feature. Documenso: 17 features, from 20.
- **features 1.4.2: the prompt holds code facts only.** Page summaries (written by `--enrich`) were in it, so a rerun after enrich changed every prompt, missed the cache (54 min on Documenso) and proposed a different set (25 instead of 18, 16 gone). Summaries are model text, so the checks no longer ground on them either. how-to-use: run services, modules, features, capabilities before `--enrich`.
- **features 1.4.1: a page and its child route hang together.** `/auth/reset` and `/auth/reset/:token` had no edge, so "Reset password" was rejected as unconnected; pages one route segment apart (the root page excepted) now count as linked.
- **sections 1.0.2: prose sections are no longer held to the 400-character line cap.** The whole prose answer was one line, so anything past ~65 words was dropped although 160 words are allowed (4 Design overviews in the Documenso run). The cap stays for list items.
- **journeys 1.3.2: recorded calls match every-method handlers.** `GET /api/auth/session` matched no endpoint because `ANY /api/auth/:param` (a Next.js API route) was skipped on method; an exact method on the same path still wins.
- **KB format 0.1.6, docs 2.1.0: diagrams in the document set, drawn from the KB.** New `diagram:` kinds:
  `capabilities` (capability map, product BRD), `usecases` (who uses which feature; capability, module
  and feature BRDs), `screenflow` (screens and the recorded moves between them, with what was clicked;
  module and feature BRDs), `sequence` (user, screens, APIs, data with the states they move, outside
  services; feature TDD), `states` (status fields and the screens and APIs that move them; feature and
  module TDDs), `deployment` (platforms, what each runnable bundles, data stores, outside services;
  application TDD). `modules` and `er` take `within: this` (a service's modules, a module's areas and
  data model). Every diagram is built from links and attributes, never written by a model.
- **scan 1.5.0: Prisma enums.** A field typed with an enum gets its `values` (in declared order) and
  its `@default`; entity field tables show the values.
- **services 1.2.0: entity states.** For each status-like enum field (`status`, `state`, `stage`,
  `phase`), the moves the code of each screen and API makes (`attrs.states` on the Entity): what it
  sets, and the state it checks first (`=== X`, `!== X`, `where: { … }` or a condition object built
  for one). With no check, the move is assumed to start from the state declared before the latest one
  it sets, and is marked `assumed`.
- **KB format 0.1.5, docs 2.0.0: the document set, grouped by module.** New built-in documents: a short
  product BRD with the map of every document (`application/brd.md`), the application TDD (services, modules,
  data, deployment), a TDD per service, a BRD and a TDD per module (`modules/<id>/`) and per feature
  (`modules/<module>/features/<id>/`). A feature's TDD is full for workflow, change and system features and
  short for access and read ones. Stale pages get no document and are left out of these documents. Templates
  gain `out` for single documents, `{module}`, `top`, `current` and `<!-- kbx:if -->` parts; new `facts`,
  `moduledeps` and `docmap` directives; scopes for features, modules and services. Major: the built-in
  document list grows (new KBs get the set; a `kb.yaml` that lists its documents adds the new names).
- **services 1.1.0:** records the APIs each screen and component calls as `calls` links, following the
  helpers it uses (`signDocument()` in a shared package), with the method of each call and paths built in
  pieces (`"/api/documents/" + id + "/fields"`); a path several endpoints match goes to the most specific.
- **sections 1.0.1:** document sections are written for top modules only when a template says `top: true`.
- **services 1.0.0: services from any repo shape.** `kbx discover -p services` finds the codebases a repo
  holds from their manifests (package.json, pyproject/requirements, go.mod, pom/gradle, Cargo, csproj,
  Gemfile, composer, pubspec, Dockerfile): one app, a monorepo, or one package split into client/ and
  server/. Each gets a role (web, api, fullstack, worker, function, cli, mobile, library, database), its
  framework, language, ports, deployment (Docker, Compose, Render, Vercel, Fly, Procfile, serverless…), data
  stores, integrations and config key names (never values); what it holds (screens, endpoints, data, by
  module); and its connections: workspace packages it uses and the APIs of other services its screens call.
  The product page gets a container diagram (Mermaid) and a table. No model.
- **modules 1.0.0: modules from areas.** `kbx discover -p modules` groups the areas the static scan cuts by URL
  into modules. Modules the code declares (NestJS/Angular modules, Django apps, `modules/` folders) are used
  as they are; otherwise the code groups areas by weighted ties with average linkage, a model only names each
  group, and a critic may reject it. Technical areas go to a Platform module. Approved modules keep their
  areas, and new areas tied to them join them. Documenso: 15 areas -> 4 modules plus 2 areas on their own.
- **features 1.4.0:** the code read for a feature follows the components a screen renders (`<Settings />`,
  default and `dynamic()` imports) two levels deep, and finds the data it touches through ORM calls
  (`prisma.passwordResetToken.create`, `User.objects.filter`) when the static scan did not link it.
  Merges: the code suggests merges too (a part or write API only a few features share, or nearly the same
  title), since small models rarely propose them; every merge needs that strong evidence (shared data, a
  shared screen, a shared read API or one session are capability evidence, not one goal); at most 4 pieces;
  a title the pieces do not support falls back to the biggest piece's title.
- **reconcile 1.3.0:** a block a producer wrote before and no longer writes is removed, with its heading
  (a merge undone, a duplicate note resolved). `removeAutoBlock` in `@kbx/spec`.
- **record 1.4.1:** the recheck after new sessions includes modules.
- **features 1.3.0: features tidied.** Each feature gets a `kind` from its code (access, workflow, change,
  system, read; navigation, display and technical are not features and are listed on the module page instead),
  following imported helpers through workspace packages and barrel files. The model proposes merges of pieces of
  one goal; a merge is kept when the code ties the pieces, it does not mix a person's action with a system's, the
  recorded sessions do not argue against it and the critic accepts it. Documenso: 28 features became 21.
- **record 1.4.0: sessions recheck the KB.** After `kbx record` and `kbx journeys run` import sessions,
  features and capabilities are judged again from the cached model answers (`--no-recheck` to skip).
- **capabilities 1.0.1:** a grouping rejected in the first round but accepted in the second is no longer
  listed as rejected.
- **reconcile 1.2.0: a tool's unreviewed guess follows its tool.** A `proposed` node tagged `inferred` is
  withdrawn (`stale`) when its producer stops making it, even if others link to it, and returns to review when
  made again; its confidence follows the producer until someone reviews it.
- **capabilities 1.0.0: capabilities proposed from features.** `kbx discover -p capabilities` has the `generate` model
  group features by business purpose and judges each grouping twice: the code (shared data, APIs, screens, module,
  graph distance) and the recorded journeys (features used together; the autopilot's walks do not count), then a
  critic model. Rejected groupings are asked about once more with the reasons. Capabilities are `proposed` with
  `realizes` links; features found twice (named by the model or with nearly the same title) are noted when their code overlaps; the product page lists the outcome.
- **KB format 0.1.4, reconcile 1.1.0, derive 1.3.0, studio 1.3.1: parts.** Interactions and forms are parts of a page: still nodes in the
  graph (traceability, verify and journeys use them as before), stored under `kb/_parts/` and shown inside their
  component or screen, not listed as pages in the studio, the tree or Confluence. A KB from before moves its
  `ux/interactions` and `ux/forms` files there on the next `kbx discover`, keeping what people wrote. The static scan
  no longer writes an action that names nothing, calls nothing and shows nothing (a `props.onClick` passed on, a
  state setter): on Documenso that removed 2 of 11.
- **journeys 1.3.1, journeys-generate 1.1.1: journey runs on a machine without Playwright's browsers.** `kbx journeys
  run` uses the browser kbx finds here (Edge, Chrome) through `KBX_BROWSER_CHANNEL`; the generated config reads it.
  The config is written whenever it is missing and there are tests, not only when a file was just written. A
  field's label clicked as a link or button is refused. Test-run flows take the test's own title from the trace
  instead of Playwright's shortened folder name.
- **record 1.3.0, journeys 1.3.0, journeys-generate 1.1.0: messages, and tests from what was recorded.** The recorder
  keeps the messages the app shows after a step (toasts and alerts: `role=alert|status`, `aria-live`; route
  announcers left out; emails and long numbers scrubbed); flow pages show them in the step table and the sequence
  diagram. `kbx journeys generate` finds a feature's screens through its APIs too (the actions and recorded runs
  that call them), and gives the model the recorded walk-throughs: the way into pages with an id, and the labels,
  fields and messages a person met. An invented message is left out of a test that still checks something else,
  a broken model answer is asked once more, and the prompt's example has only placeholders (a 7B model copied it).
- **record 1.2.0, journeys 1.2.1: fixes from a live Documenso run.** `kbx record` and `kbx record --auto` import
  their sessions again (the `--import`/`--no-import` pair left the flag unset). The autopilot takes ids from the
  app's own JSON lists (`GET /api/documents` → `/documents/1`) for apps that open rows by script, logs in with a
  configured login in a clean browser (a saved login made the login page redirect away), counts `/404` and `/500`
  pages as reached, and keeps the KB's route templates in "not reached" as written. Framework requests
  (`/_next/data/…`, Vite, webpack) are no longer API calls. The panel is hidden in screenshots. A field with several
  `<label for>` takes the first one. The screen flow labels an arrow only with the action right before it.
- **journeys-generate 1.0.0, journeys 1.2.0: journey tests generated from the KB.** `kbx journeys generate [ids...]`
  writes one Playwright test file per feature (`e2e/kbx/<feature>.spec.ts`) for the workflows that change data. A
  model gets what the KB knows about the feature's screens (routes, actions with labels, controls and test ids, field
  checks and their messages, the APIs each action calls, the acceptance criteria) and answers with a JSON plan; kbx
  checks every locator, route, API and message against the KB, asks once more about what it refused, and renders the
  rest as code. Files carry a stamp: unchanged facts skip the model, and a file you edited is never written over.
  `kbx journeys run` runs them with tracing against a test environment (`testEnvironment: true` required) as a role,
  then imports the runs: the journeys plugin now reads `.kbx/test-results` traces as timed test runs, links generated
  tests to their feature and to the criteria in their `// covers:` comment, and no longer picks up files under `.kbx`
  through its repo globs.
- **verify 1.3.0: recordings checked against the code.** `kbx verify` reads the recorded flows (kbx record, the
  autopilot, HAR files, traces) and reports: recorded actions and calls the code scan did not find (warn), calls
  that answered 4xx/5xx or failed during the recording (warn; calls the autopilot blocked on purpose are not), calls
  slower than the NFR linked to their endpoint (warn on the endpoint) or than `record.slowMs`, default 1000 ms
  (note), and actions that called a different API than the code says (warn) or an API the scan found no call for
  (note). Pages, endpoints and actions a recording confirmed get a pass. Warnings send the page to review.
  `kbx check` warns when git tracks raw recording files (trace, HAR, video).
- **record 1.1.0: `kbx record --auto`, the autopilot.** Walks every module of the KB (or the ones named, e.g.
  `kbx record --auto MOD-projects`) in a visible browser by itself. You only log in: a saved login
  (`.kbx/auth/<role>.json`) is reused while it works; otherwise kbx notices the login wall (sent to a login route,
  a password field, or 401/403 from the API), shows "log in as admin, then press Continue", records nothing while
  you do, and saves the login for the next run. Each module's pages are opened (pages with ids filled from links
  seen on earlier pages, or `record.sampleIds`), scrolled to the bottom so lazy parts load, and each safe tab, menu
  or dialog is opened once. Changing requests are blocked, actions that call a changing API or match `avoid`
  (delete, save, pay, log out…) are never clicked, and forms are never submitted. One session per module, imported
  as a "Walk: <module>" UserFlow tagged `autopilot`, with the pages it could not reach and why. The panel offers
  Pause, Skip page and Stop.
- **record 1.0.0, journeys 1.1.0: `kbx record`, a workflow recorder.** `kbx record "Create project" [--role admin]`
  opens the running app in a visible browser with a small kbx panel (Start · Pause · Mark step · Stop; Ctrl+Alt+R,
  Ctrl+Alt+M) in a closed Shadow DOM, so the app's styles are untouched. Nothing is captured before Start. kbx
  records each click, submit, select, check and field the person used (its label, role, test id or form control:
  never the value), every screen change with its title, each API call with status and duration, attached to the
  step that caused it (polling and prefetch go to "background"), and a screenshot after each step (password fields
  masked). Login runs first in a context of its own, so no typed credential reaches the trace. The session is
  written scrubbed and byte-stable to `.kbx/recordings/<date>-<name>/`, with the raw trace, HAR and video next to
  it in `raw/` (local only, `--no-raw` to skip). It is imported at once: the UserFlow page gets a step table (when,
  step, screen, action, API, status, ms, screenshot), a sequence diagram, a screen-flow diagram, the background
  calls, and links to the pages, actions and endpoints found in the code. Screenshots go to
  `kb/_assets/discovery.journeys/flows/<flow>/`. Recording the same workflow again replaces its steps. Also
  `kbx record --list`, `--import [session…]` and `--open <session>` (the Playwright trace viewer). An app not on
  this machine needs `--yes` or `testEnvironment: true`. HAR imports now keep each call's duration.
- **docs 1.4.0: documents link to the per-node documents.** A new `docs` table column links each node to the
  documents made for it (its capability BRD, a CR's page), labelled from the template's title. The product BRD
  (section 4), the SDLC Capability catalogue and Capability maps, and the Governance change-request table use it.
- **studio 1.3.0: edit documents and tree pages, and open them from the sidebar.** Composed documents get an
  **Edit template** button and the SDLC tree's generated pages an **Edit layout** button: the template opens as
  plain text (with its `kbx` blocks), and saving writes the KB's own copy in `kb/_templates/` (documents) or
  `kb/_templates/layouts/<tree>/` (tree pages), which wins over the built-in. **Back to built-in** removes the copy.
  A tree page that only shows a document (04-Analysis/BRD) edits that document's template. In the sidebar, the
  per-node documents are listed under their template (each capability's BRD, each CR's page), and the SDLC tree
  opens in place to its 00–15 folders and the subfolders of the open one. Links to `_docs/capabilities/<id>/brd.md`
  and `_docs/crs/<id>.md` open the document in the studio.
- **verify 1.2.0, critique 1.2.0: `kbx verify --critique` checks the BRD and TDD sections too.** Each section
  a model wrote with `kbx discover -p docs` (not TBD, not edited by you) goes to the critic with the facts its
  writer was given (the source excerpts, the KB facts or the config files) and what the section must say.
  The critic reports statements the facts do not show and statements that do not answer the section (an
  in-scope feature under "Out of scope", the problem restated as its root cause). "Unsupported" is a failed
  `section` check and sends the page to review; "partly" is a note unless `--strict-critique`. Verdicts are
  cached like the summary critiques.
- **llm 1.2.0: pick the Kiro models from kiro-cli's list.** `kbx kiro models` shows the models kiro-cli
  offers your account (`kiro-cli chat --list-models`, JSON when supported, plain text otherwise), numbered,
  with the ones kbx's writer and critic use. `kbx kiro models --set` asks for both (a number or an id; answers
  may be piped in); `--writer <n|id>` and `--critic <n|id>` set them without questions, `default` clears one.
  Ids not in Kiro's list are refused unless `--force`. The choice goes into `kbx.config.json` and every call
  passes `--model <id>`. For one run, `kbx --kiro-model <id> …` (all Kiro steps) and `--kiro-critic-model <id>`
  (verify --critique); also `KBX_KIRO_MODEL`, `KBX_KIRO_CRITIC_MODEL`. `kbx doctor` shows each step's model.
- **sections 1.0.0, docs 1.3.0, intake 1.4.0, spec 0.1.3: BRD and TDD from your templates.** New built-in
  documents: `brd-capability` (one BRD per capability, `_docs/capabilities/<id>/brd.md`), `tdd` (the system
  technical design) and `cr` (one per change request, `_docs/crs/<id>.md`). Add them to `docs:` in `kb.yaml`
  (new KBs get them by default). A template may now say `each: Capability` (render once per node), filter with
  `within: this` (only the node's scope: its features, objectives, KPIs, risks, requirements, rules, screens,
  APIs, data, roles, owners and CRs), and declare generated sections with `fill` blocks.
  `kbx discover -p docs` writes those sections onto the capability or product page: `from: sources` only from
  your documents and interview answers (quoted word for word, every number in a quote), `from: kb` and
  `from: code` from the KB and the repository's manifest and config files (never `.env` values). What no source
  states is written TBD, with an open question in the documents; a person's edit is kept; a section a person
  writes on the page is shown as it is. The TDD's tech stack table is read from the manifests without a model.
  `kbx check --docs` lists the sections still TBD or not written. New `changes` directive ("Changes applied",
  from accepted CRs) and `block` directive. New types Objective (OBJ), Kpi (KPI) and Risk (RISK), which
  intake now proposes from documents (quote-checked like the rest).
- **studio 1.2.0, docs 1.2.0: SDLC tree in the studio.** The left menu now has a **Documentation trees**
  section. Its **SDLC** view shows the 00–15 folder tree, with every README built from the KB as it is
  now, so `kbx docs` doesn't have to run first. When part of a page is empty, the page says which kind
  of KB page is missing and the command that adds it. In folders written by people, **+ Add page here**
  starts a new page from the folder's template. Templates, samples and added pages can be edited in
  place, and saving refuses to overwrite a file that changed on disk in the meantime.

## 0.2.0 — 2026-12-09

### Speed
- **One step, several model instances at once.** features, enrich (summaries, use cases, component
  "How it works"), intake and `verify --critique` split their model calls across several kiro-cli
  processes or API requests. Set `llm.concurrency` in `kbx.config.json` or `--jobs N` per run. Default:
  3 for Kiro and other cloud providers, 1 for a local model. Answers are applied in a fixed order, so the
  result is the same however many run at once. (llm 1.1.0, features 1.2.0, enrich 1.1.0, narratives
  1.1.0, intake 1.3.0, critique 1.1.0)
- When a provider says it is rate limited (429, throttling), the call waits and retries (5 s, 10 s,
  20 s, 40 s). (llm 1.1.0)

### Debugging and versions
- `--debug` on every command: `.kbx/logs/<time>-<command>.log` gets each step, its timing, and every
  model call (task, provider, sizes, time, errors) as it happens, plus the step it was on when stopped
  with Ctrl+C and the stack of an error. The last 30 logs are kept.
- `.kbx/runs.jsonl`: one line per command (when, arguments, kbx version and commit, time taken, exit
  code, debug log).
- `kbx version`: kbx version, commit, Node, KB format and each step's version.

### Fixes
- discover: endless loop making ids for actions or user flows with long names (froze at "turning N
  facts into pages"). (derive 1.2.1)
- discover: a file that never finishes parsing is skipped after 30 s instead of stalling the scan;
  quadratic spots in CSS imports, handler checks and page links removed; every step after the scan
  is named in the progress line, with its seconds when it runs long. (scan 1.4.0)
- studio: `--host 0.0.0.0` prints links with this machine's network addresses. (studio 1.1.0)

### Added since 0.1.0
- intake: PDF sources; a part whose answer loops is split in half and asked again. (intake 1.3.0)
- discovery: NestJS DTOs, TypeORM query builders, Redux connect; patterns from a real Angular +
  Express + PostgreSQL app (zod 4, in-handler safeParse, mount factories). (scan 1.4.0)
- Component specs written by a model with deterministic checks and a critic. (narratives 1.1.0,
  critique 1.1.0)

## 0.1.0

First version: discover (static, runtime, journeys, intake, features, figma), KB format, docs and
layouts, verify, studio, flow (change requests, stories, PRs), exports.
