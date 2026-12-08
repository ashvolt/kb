# Documenso with the new documents, 8 December 2026: snapshot

The Documenso knowledge base from [the 7 December run](../e2e-documenso-2026-12-07/README.md), carried forward with the changes described in [the report](../documents-and-kiro-2026-12-08.md). The repo is github.com/Rubriclab/documenso at `517dfec`; only its code was read. Models were local only: qwen2.5:7b writes, qwen2.5:14b critiques.

What changed since 7 December:
- **Rescan:** every API now shows the interface its handler's code reveals: parameters, body fields, status codes and access checks. The 404 and 500 pages are in the shared `errors` module.
- **Use cases:** 29 of the 32 proposed features now have one. The other 3 were refused by the checks, and their pages say why.
- **Overview:** a system overview was added to the product page.
- **Documents:** all seven were regenerated with the new templates.

| Path | Content |
|---|---|
| `kb/_docs/` | The seven generated documents (start here) |
| `kb/` | The knowledge base: 143 pages |
| `kbx.config.json` | The configuration used |
| `output/` | What each command printed, in order (see below) |

The commands in `output/`, in order:
1. `06-rescan-usecases`
2. `07-verify-critique`
3. `09-usecases-repair`
4. `11-usecases-final`

Places to start:
- [Functional spec, section 4](kb/_docs/functional-spec.md#4-features-in-detail)
- [LLD, API details](kb/_docs/lld.md#3-api-details): for example, the Documents APIs with `getUserFromToken` access checks and their status codes
- [HLD, security](kb/_docs/hld.md#8-security-access-checks-found-in-the-code)

The `404` and `500` modules still appear next to `errors`. The feature proposals made on 7 December still point at them, and the static scan does not remove a page another step still uses. Running `kbx discover -p features` again moves those features into `errors`.
