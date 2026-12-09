# Sample app after P4–P9, 9 December 2026: snapshot

The knowledge base from `examples/sample-app` after the verify thread, traceability, per-role crawl, journeys, the SDLC documentation tree, component specs and OpenAPI. It starts from the 8 December knowledge base ([snapshot](../e2e-sample-2026-12-08/README.md)), so the use cases and summaries written then by local models are kept. No model ran for this snapshot: every step below is deterministic.

| Path | Content |
|---|---|
| `kb/_docs/` | The composed documents, now with the UI spec (`ui-spec.md`), `openapi.json` and `traceability.csv` |
| `kb/_sdlc/` | The 00–15 documentation tree rendered from the `sdlc` layout |
| `kb/` | The knowledge base: 52 pages, consistent with spec 0.1.2 |
| `kbx.config.json` | The configuration used |
| `output/` | What each command printed, in order (see below) |

The commands in `output/`, in order:
1. `01-discover`: static scan and the runtime crawl (two mutating requests blocked, as the app is not marked as a test environment)
2. `02-docs-sdlc`: `kbx docs --layout sdlc`, run again after `ui-spec` was added to `docs` in `kb.yaml`, so it shows one file written
3. `03-export-openapi`: `kbx export openapi`, 13 operations
4. `04-verify`: 74 checks, 53 passed, 3 warnings, 0 failed, 18 notes
5. `05-check`: the KB against the format specification

Places to start:
- [UI spec](kb/_docs/ui-spec.md): what the user can do on each screen, its events, and the checks in its forms
- [OpenAPI](kb/_docs/openapi.json): one operation per endpoint, with parameters, body fields and validation
- [SDLC tree](kb/_sdlc/README.md): the documentation tree, with the composed documents embedded where they belong
- [Traceability](kb/_docs/traceability.md): requirement to feature to code to test

This is a frozen copy. Code links point into `examples/sample-app`, so they do not resolve from here.
