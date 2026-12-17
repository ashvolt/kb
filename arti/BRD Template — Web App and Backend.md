# BRD Template — Web App and Backend

Dec 16, 2026 · @ashvolt

## How to use this template

This BRD answers one question: what must the web app and backend do for the business, and how will we know it works? The Technical Design Document (TDD) answers how it is built. It is used two ways:

| Use | Scope | Fill |
| --- | --- | --- |
| **Capability BRD** (master) | One business capability, e.g. Project management | All sections; kept current after every change |
| **Change-request BRD** | One Jira ticket / kbx `CR` | Sections 1, 2, 5 and 6 only, written as before → after; folded into the master when the CR is accepted |

**Who fills what.** Each section is marked:

- ⚙️ **kbx fills** from the KB (code scan, intake, interview). Review it; correct it in the KB, not here.
- ✍️ **People write.** kbx cannot find this in code.
- ⚙️✍️ **Both.** kbx drafts, a person completes.

**Rules**

- Every item carries a kbx ID (`CAP`, `REQ`, `FEAT`, `RULE`, `AC`, `NFR`, `ROLE`, `PAGE`, `API`, `ENT`) so the TDD, tests and agents trace back to it.
- Sentences under 25 words; tables over paragraphs; "TBD + owner" instead of a gap.
- Target length 4–8 pages. Replace `[bracketed]` placeholders and delete *italic* guidance before review.

**Front matter** (top of the Markdown file, for kbx and agents):

```yaml
---
id: CAP-[name]            # or CR-[jira-key]-[slug] for a change-request BRD
type: Capability          # or CR
title: [Name]
status: proposed          # proposed → approved → verified
owner: [team]
edges:
  part_of: [PRD-[product]]
external:
  jira: [PROJ-1234]
---
```

## 1. Document control

✍️ *People write.*

| Field | Value |
| --- | --- |
| Capability / change | \[Name\] |
| KB ID | \[CAP-… or CR-…\] |
| Jira | \[PROJ-1234 or epic link\] |
| Version | \[v0.1\] |
| Status | \[Proposed / Approved / Verified\] *(matches the kbx status)* |
| Business owner | \[Name, role\] |
| Author | \[Name\] |
| Linked TDD | \[Link\] |
| KB pages | \[Link to kb/ folder or Confluence page tree\] |
| Target release | \[Release or date\] |

**Approvals**

| Role | Name | Decision | Date |
| --- | --- | --- | --- |
| Business sponsor | \[Name\] | \[Approved / Changes requested\] | \[Date\] |
| Product owner | \[Name\] |  |  |
| Tech lead / architect | \[Name\] |  |  |
| QA lead | \[Name\] |  |  |

**Changes applied** ✍️ *(one row per accepted change request)*

| CR / Jira | Date accepted | KB IDs changed | Summary |
| --- | --- | --- | --- |
| \[CR-proj-1234-…\] / \[PROJ-1234\] | \[Date\] | \[REQ-…, RULE-…, FORM-…\] | \[One line\] |

## 2. One-page snapshot

⚙️✍️ *kbx drafts an overview with `--enrich`; a person writes the value, measure and decision. Fill this last: a busy executive should understand the project from this table alone.*

|  |  |
| --- | --- |
| **Problem** | \[One sentence: who is hurt, how, and how often\] |
| **Proposed solution** | \[One sentence: what the web app and backend will do\] |
| **Who benefits** | \[User groups / teams\] |
| **Business value** | \[Revenue, cost saved, risk reduced — with a number\] |
| **Success measure** | \[Primary KPI: from X to Y by date\] |
| **In scope (headline)** | \[3–5 words each, comma-separated\] |
| **Out of scope (headline)** | \[Top exclusions\] |
| **Target date** | \[Date\] |
| **Top risk** | \[One line\] |
| **Decision needed** | \[What approval or input is required, and from whom\] |

## 3. Problem, objectives and success metrics

✍️ *People write. Code shows what the system does, never why or how success is measured.*

**Problem statement**

- **Current state:** \[How it works today, including manual steps or workarounds\]
- **Pain:** \[Measured impact: hours lost, error rate, revenue at risk, complaints\]
- **Root cause:** \[Why it happens\]

**Objectives**

| ID | Objective | Linked business goal |
| --- | --- | --- |
| OBJ-01 | \[Verb + outcome, e.g. Reduce order processing time\] | \[Company or department OKR\] |
| OBJ-02 | \[ \] | \[ \] |

**Success metrics (KPIs)**

| ID | Metric | Baseline | Target | Measured by | Review date |
| --- | --- | --- | --- | --- | --- |
| KPI-01 | \[e.g. Avg. time to submit request\] | \[12 min\] | \[3 min\] | \[Analytics event / DB report\] | \[Date\] |
| KPI-02 | \[ \] |  |  |  |  |

## 4. Scope, stakeholders and users

⚙️✍️ *Scope is written by people. Stakeholders and roles: kbx lists `ROLE` pages from the code and crawl; `kbx interview` adds stakeholders and personas.*

**Scope**

| In scope | Out of scope | Future phase |
| --- | --- | --- |
| \[Web app: screens / journeys\] | \[Mobile native app\] | \[Phase 2 items\] |
| \[Backend: services, APIs, data stored\] | \[Third-party system changes\] |  |
| \[Reports / exports\] | \[Data migration of legacy records\] |  |

**Stakeholders (RACI)**

| Stakeholder | Role | R | A | C | I |
| --- | --- | --- | --- | --- | --- |
| \[Name / team\] | Business sponsor |  | ✓ |  |  |
| \[Name / team\] | Product owner | ✓ |  |  |  |
| \[Name / team\] | Engineering | ✓ |  |  |  |
| \[Name / team\] | Security / compliance |  |  | ✓ |  |
| \[Name / team\] | Support / operations |  |  |  | ✓ |

**User personas**

| Persona | Goal | Frequency of use | Access level |
| --- | --- | --- | --- |
| \[e.g. Customer\] | \[What they want done\] | \[Daily / weekly\] | \[Standard user\] |
| \[e.g. Admin\] | \[ \] |  | \[Admin\] |

## 5. Requirements

⚙️✍️ *kbx proposes requirements, features and rules from intake and the interview, and finds screens and features in the code. People confirm, add priority and write acceptance criteria. Priority uses MoSCoW: Must, Should, Could, Won't. In a change-request BRD, add a* **Change** *column (add / modify / remove) and show before → after.*

**Business requirements**

| ID | Requirement | Priority | Linked objective | Source | KB status |
| --- | --- | --- | --- | --- | --- |
| REQ-\[slug\] | \[The system shall allow users to …\] | Must | OBJ-01 | \[SRC-… / stakeholder / regulation\] | \[proposed / approved / verified\] |
| REQ-\[slug\] | \[ \] | Should |  |  |  |

**User journeys (current vs future)**

| Journey | Today | After this project |
| --- | --- | --- |
| \[e.g. Submit request\] | \[Email + spreadsheet, 12 min\] | \[Web form, auto-validated, 3 min\] |

**Features** *(kbx plans the user stories from these when a change request is approved)*

| ID | Feature | Who (role) | Satisfies | Priority | Screens / APIs |
| --- | --- | --- | --- | --- | --- |
| FEAT-\[slug\] | \[What the user can do\] | ROLE-\[…\] | REQ-\[…\] | Must | PAGE-\[…\], API-\[…\] |
| FEAT-\[slug\] |  |  |  |  |  |

**Acceptance criteria (one block per story)**

*FEAT-\[slug\]: \[Feature title\]* — each line becomes an `AC-` page that tests verify

- **Given** \[starting condition\], **when** \[user action\], **then** \[expected result\].
- **Given** \[invalid input\], **when** \[user submits\], **then** \[clear error shown, nothing saved\].
- **Given** \[no permission\], **when** \[user opens the page\], **then** \[access denied message\].

**Screens and UI expectations**

| Screen (kbx ID) | Purpose | Key fields and actions | Mock-up |
| --- | --- | --- | --- |
| PAGE-\[route\] | \[Step 1 of Create project …\] | FORM-\[…\], ACT-\[…\] | \[Figma link\] |

*kbx's UI specification lists every screen, its actions and its form checks; reference it rather than copying.*

## 6. Business rules, data and quality expectations

⚙️✍️ *kbx finds rules the code enforces (form checks, server checks) and the tables it reads and writes. People add the why, retention, and targets.*

**Business rules**

| ID | Rule | Example | Enforced at | Applies to |
| --- | --- | --- | --- | --- |
| RULE-\[slug\] | \[e.g. Project names are unique within a workspace\] | \[Duplicate name → "Name already exists"\] | \[UI form + API check\] | FEAT-\[…\] |

**Data the business needs** *(what, not how — tables and schemas go in the TDD)*

| Data item | Stored in (kbx ID) | Created by | Used by | Retention | Sensitive? |
| --- | --- | --- | --- | --- | --- |
| \[Project owner contact\] | ENT-\[project\] | \[Create project, step 2\] | \[Notifications, reports\] | \[7 years\] | \[Yes — PII\] |

**Reports and notifications**

| Output | Audience | Frequency | Channel |
| --- | --- | --- | --- |
| \[Daily summary\] | \[Ops manager\] | \[Daily 9 AM\] | \[Email / in-app\] |

**Non-functional expectations (business view)**

| ID | Area | Expectation |
| --- | --- | --- |
| NFR-\[performance\] | Performance | \[Pages load in under 2 s for 95% of users\] |
| NFR-\[availability\] | Availability | \[99.5% during business hours\] |
| NFR-\[scale\] | Scale | \[Up to N concurrent users, M records/year\] |
| NFR-\[access\] | Security & access | \[Role-based access; SSO\] |
| NFR-\[compliance\] | Compliance | \[DPDP Act / GDPR / internal policy\] |
| NFR-\[accessibility\] | Accessibility | \[WCAG 2.1 AA\] |
| NFR-\[audit\] | Audit | \[Who changed what and when is recorded\] |
| NFR-\[browsers\] | Browser / device | \[Latest 2 versions of Chrome, Edge, Safari; responsive\] |

## 7. Assumptions, dependencies, risks and timeline

✍️ *People write. kbx lists open questions from intake and the interview; copy the ones that block this capability.*

**Assumptions**

- &#91;e.g. Users already have company SSO accounts\]

**Dependencies**

| Dependency | Owner | Needed by | Status |
| --- | --- | --- | --- |
| \[Payment gateway API access\] | \[Team\] | \[Date\] | \[Open / Done\] |

**Risks**

| ID | Risk | Likelihood | Impact | Mitigation | Owner |
| --- | --- | --- | --- | --- | --- |
| RISK-01 | \[ \] | \[H/M/L\] | \[H/M/L\] | \[ \] | \[Name\] |

**Milestones**

| Milestone | Target date | Exit criteria |
| --- | --- | --- |
| BRD approved | \[Date\] | All approvers signed |
| TDD approved | \[Date\] | Architecture review passed |
| UAT complete | \[Date\] | All Must stories pass acceptance criteria |
| Go-live | \[Date\] | KPI tracking live |

**Open questions**

- [ ] &#91;Question\] — Owner: \[Name\], due \[Date\]

**Glossary**

| Term | Meaning |
| --- | --- |
| \[Term\] | \[Plain-language definition\] |
