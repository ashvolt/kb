# End-to-end run, 6 December 2026: snapshot

The knowledge base and command output from the end-to-end run described in [the report](../discovery-to-spec-2026-12-06.md). It was made from `examples/sample-app` with qwen2.5:7b on a laptop CPU.

| Folder | Content |
|---|---|
| `kb/` | The generated knowledge base: about 60 pages (endpoints, pages, components, entities, features, rules, roles, requirements, sources) and the generated documents in `kb/_docs` (BRD, functional spec, HLD, LLD, WBS, traceability, test strategy) |
| `output/` | What each command printed, in order: `01-discover` (code scan + running app), `02-interview`, `03-verify` and `04-review` (before any model), `05-intake`, `06-features-enrich`, `07-verify-critique`, `08-review`, `09-docs` |

Places to start:
- [BRD](kb/_docs/brd.md)
- [Functional spec](kb/_docs/functional-spec.md)
- [Export orders to CSV](kb/functional/features/FEAT-export-orders-to-csv.md): a feature from the BRD, linked to the endpoint found in the code
- [DELETE /api/orders/:param](kb/api/API-delete-api-orders-by-id.md): an endpoint with its code facts, summary and checks

This is a frozen copy. Code links on the pages (`backend/src/...`) are relative to `examples/sample-app`, so they do not resolve from here. To make a live KB, run the steps in the report's appendix on a copy of the sample app.
