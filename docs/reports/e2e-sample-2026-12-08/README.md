# Sample app with the new documents, 8 December 2026: snapshot

The knowledge base and command output from the sample-app run in [the report](../documents-and-kiro-2026-12-08.md). The run used `examples/sample-app` with local models only: qwen2.5:7b writes, qwen2.5:14b critiques.

| Path | Content |
|---|---|
| `kb/_docs/` | The seven generated documents in their new form (start here) |
| `kb/` | The knowledge base: 51 pages, with use cases on 9 of 11 features |
| `kbx.config.json` | The configuration used |
| `output/` | What each command printed, in order (see below) |

The commands in `output/`, in order:
1. `01-discover`
2. `02-intake`
3. `03-features-enrich`: the first use cases, before the checks for invented screen names and status codes existed
4. `04-verify-critique`
5. `05-review`
6. `07-usecases-v2`: use cases rewritten with those checks
7. `09-usecases-repair`: one repair round added

Places to start:
- [Functional spec, section 4](kb/_docs/functional-spec.md#4-features-in-detail): each feature with its use case, screens, APIs, data, rules and acceptance criteria
- [LLD, API details](kb/_docs/lld.md#3-api-details): parameters, body fields, responses and access checks per API, then the data dictionary
- [Test strategy, section 4](kb/_docs/test-strategy.md#4-test-scenarios-from-the-specification): test scenarios that follow from status codes, access checks and use cases
- [BRD](kb/_docs/brd.md): document control, scope by area, and the system overview

This is a frozen copy. Code links point into `examples/sample-app`, so they do not resolve from here.
