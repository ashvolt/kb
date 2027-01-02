/**
 * Versions of kbx's steps, to tell which code produced a KB page, a debug log or a run.
 *
 * kbx as a whole has one version (packages/cli/package.json, shown by `kbx --version`). Each step
 * below also has its own, so a change to one step is visible on its own. When a change alters what
 * a step produces or how it behaves, bump that step here and add a line to CHANGELOG.md:
 *   - patch (1.0.x): a fix; same kind of output
 *   - minor (1.x.0): new things found or written; old output still valid
 *   - major (x.0.0): output changes shape, or a rerun changes existing pages
 *
 * These are not the prompt versions inside steps (features-1, intake-2, critique-3): those are part of
 * cache keys and change only when a prompt changes, so cached model answers are not reused.
 */
export const STEP_VERSIONS = {
  /** discover: reading code (tree-sitter, worker + watchdog), routes, call graph, checks */
  scan: "1.11.0",
  /** discover: facts -> pages (drafts), ids, links */
  derive: "3.0.0",
  /** discover: writing pages into the KB (reconcile) */
  reconcile: "2.0.0",
  /** features: proposing features from a code-only KB (split across model instances) */
  features: "1.5.1",
  /** capabilities: grouping features into business capabilities (judged by code, journeys and a critic) */
  capabilities: "1.1.0",
  /** modules: grouping the code's areas (cut by URL) into modules (declared, or by weighted code ties) */
  modules: "1.0.1",
  /** services: the codebases a repo holds (any language or layout), their roles, deployment and connections */
  services: "1.3.1",
  /** discover --enrich / enrich: page summaries */
  enrich: "1.4.0",
  /** enrich: use cases, overview, component "How it works" */
  narratives: "1.3.0",
  /** discover -p glossary: the product's words, defined for new readers */
  glossary: "1.1.0",
  /** intake: BRDs, PRDs, notes, PDFs -> business pages */
  intake: "1.4.0",
  /** verify: evidence checks, thread, probe */
  verify: "2.1.0",
  /** verify --critique: second model checking machine-written text */
  critique: "1.2.1",
  /** docs: composed documents and layouts (sdlc) */
  docs: "4.1.0",
  /** process: the process flow of each feature, from the code, marked by recordings, tests, rules and people */
  process: "1.0.0",
  /** discover -p screens: names in business words for each screen and its parts (kb/_screens/names.json) */
  screens: "1.0.0",
  /** findings: the findings register (code against code, no model), the questions queue, the impact of a change */
  findings: "1.3.0",
  /** discover -p docs: BRD/TDD sections the templates declare (fill blocks), tech stack */
  sections: "2.0.0",
  /** studio: the browser editor */
  studio: "1.18.1",
  /** discover -p runtime: crawling the running app (pages, calls, links, menu and header, local screenshots) */
  crawl: "2.0.0",
  /** kbx record: recording a workflow in the running app (panel, capture, session file) */
  record: "2.8.0",
  /** discover -p journeys: e2e tests, HAR, traces and recorded sessions -> UserFlow pages */
  journeys: "3.2.0",
  /** kbx journeys generate: Playwright journey tests from the KB, every name checked against it */
  "journeys-generate": "1.5.2",
  /** kbx connect, map, watch, group, ask, book and status: the steps of building a KB, and where each stands */
  steps: "1.1.0",
  /** kbx understand: a model reads the code of each workflow; claims with file and lines, each checked against the code */
  understand: "1.1.0",
  /** kbx sla: the speed report from the recordings (levels, causes, fixes, decisions) */
  sla: "1.0.0",
  /** kbx debt: the technical debt report from the code (packages, files, circles, copies, notes, tests) */
  debt: "1.0.0",
  /** kbx security: the security report (secrets by place, packages, obfuscation, access checks, OSV, other scanners) */
  security: "1.0.0",
  /** kbx export book, doc and report: Word and PDF files, diagrams drawn in a headless browser */
  "word-pdf": "1.2.0",
  /** kbx export confluence: the page tree published to a Confluence space */
  confluence: "1.3.0",
  /** llm: providers, routing, concurrency, retries */
  llm: "1.3.0",
  /** privacy: the real-data mode, the check before anything leaves (secrets, canary, masking), the egress log */
  privacy: "1.0.0",
  /** currency: the app pin (kb/_meta/pin.json), drift, kbx check --current, "facts as of" on documents and packs */
  currency: "1.0.0",
  /** flow: change requests (Asked, criteria, To be), the plan, work states, and the write-back at accept */
  flow: "2.1.0",
  /** ready: the checklist a feature must pass to be built from the KB alone (items 0 to 13), before and after a CR */
  ready: "1.1.0",
  /** model: the stack-neutral data model (attrs.model, asBuilt) and API contract (attrs.contract), model.schema.json */
  model: "1.0.0",
} as const;

export type StepName = keyof typeof STEP_VERSIONS;
