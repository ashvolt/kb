# End-to-end run on Documenso, 7 December 2026: snapshot

The knowledge base and command output from the run described in [the report](../documenso-2026-12-07.md). Source: Documenso (github.com/Rubriclab/documenso, commit `517dfec`), a Next.js 13 pages-router app with Prisma. The run read only the code; the repo's README and docs were excluded on purpose.

| Path | Content |
|---|---|
| `kb/` | The generated knowledge base, 142 pages: 24 endpoints, 19 pages, 41 components, 9 entities, 16 modules, 32 proposed features, 1 product. Generated documents are in `kb/_docs` (BRD, functional spec, HLD, LLD, WBS, traceability, test strategy) |
| `kbx.config.json` | The configuration used: writer `qwen2.5:7b`, critic `qwen2.5:14b`, both on local Ollama, `localOnly: true`, docs excluded from the scan |
| `output/` | What each command printed, in order: `01-discover-static`, `02-features-enrich`, `03-verify-critique`, `04-review`, `05-docs` |

Places to start:
- [Functional spec](kb/_docs/functional-spec.md): the 32 proposed features, each linked to the endpoint, page or component it was found in
- [POST /api/documents/:param/send](kb/api/API-post-api-documents-by-id-send.md): an endpoint with its summary, relationships and an advisory critic note
- [ResetPasswordPage](kb/ux/components/CMP-reset-password-page.md): the one page the critic sent back for review
- [LLD](kb/_docs/lld.md): every endpoint, entity and component with its fields and links

This is a frozen copy. Code links (`apps/web/...`, `packages/...`) are relative to the Documenso repo, so they do not resolve from here. The scanner changes made after the run (a shared module for error pages) are not reflected: the snapshot still has the `404` and `500` modules.
