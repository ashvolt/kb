# Technical Design Document Template — Web App and Backend

Dec 16, 2026 · @ashvolt

## 1. Document control and traceability

This TDD explains how the web app, backend and database deliver the approved BRD. Every design choice traces to a kbx ID. kbx already composes much of it from the code: the **HLD** (system overview, components, modules, services, integrations, data model, access checks, ADRs, quality targets), the **LLD** (API reference and details, data dictionary, UI components), the **UI specification** and **openapi.json**. This template adds what people must decide and keeps both in one shape.

| Use | Scope | Fill |
| --- | --- | --- |
| **System TDD** (master) | The whole web app + backend | All sections; refreshed after each accepted change |
| **Change-request TDD** | One kbx `CR` / Jira ticket | Section 1, only the changed rows of 3–5 (before → after), the test plan in 7, and any new ADR |

**Who fills what:** ⚙️ kbx fills from the KB (correct it in the KB) · ✍️ people write · ⚙️✍️ both.

- Diagrams over paragraphs, tables over lists; link to kbx's LLD, OpenAPI and Figma rather than copying them.
- Target length 6–12 pages plus appendices. Replace `[bracketed]` placeholders; delete *italic* guidance before review.

```yaml
---
id: SVC-[system] # or CR-[jira-key]-[slug] for a change-request TDD
type: Service    # or CR
title: [System name] technical design
status: proposed
owner: [team]
edges:
  decided_by: [ADR-…]
---
```

| Field | Value |
| --- | --- |
| System / feature | \[Name\] |
| TDD ID | \[TDD-PROJ-001\] |
| Version / status | \[v0.1 · Draft / In review / Approved\] |
| Linked BRD | \[Link, BRD ID and version\] |
| Tech lead / author | \[Name\] |
| Reviewers | \[Architect, security, DBA, QA, DevOps\] |
| Repositories | \[Frontend repo\] · \[Backend repo\] |

**Approvals**

| Role | Name | Decision | Date |
| --- | --- | --- | --- |
| Solution architect | \[Name\] | \[Approved / Changes requested\] | \[Date\] |
| Security | \[Name\] |  |  |
| Tech lead | \[Name\] |  |  |

**Requirement traceability** ⚙️ *(kbx writes the full matrix to `kb/_docs/traceability.md` and `.csv`; list only the rows this design must call out)*

| Requirement / feature | Screen and action | API | Tables | Test |
| --- | --- | --- | --- | --- |
| REQ-\[…\] / FEAT-\[…\] | PAGE-\[…\] · ACT-\[…\] | API-\[post-api-…\] | ENT-\[…\] | TC-\[…\] |
| NFR-\[performance\] | — | CDN, query indexes | — | TC-\[perf-…\] |

## 2. Technical summary and architecture

⚙️✍️ *kbx's HLD gives the system overview, components, services, integrations and database engine from the code. People write the design choices, risks and the reasons for the stack.*

**Summary (3–5 bullets)**

- **What we are building:** \[One line\]
- **Key design choice:** \[e.g. Stateless REST API behind a load balancer; single relational DB\]
- **Biggest technical risk:** \[One line\]
- **Out of scope technically:** \[e.g. No change to legacy billing system\]

*Diagram: Only the backend API talks to the database (reference architecture · web app, backend, database)*

*Replace with your own diagram (draw.io, Lucid or the Confluence diagram macro). Keep the rule: the browser never reaches the database directly.*

**Tech stack**

| Layer | Technology | Version | Why chosen |
| --- | --- | --- | --- |
| Frontend | \[React + TypeScript\] | \[ \] | \[Team skill, ecosystem\] |
| Backend | \[Node.js / Spring Boot / .NET\] | \[ \] | \[ \] |
| Database | \[PostgreSQL\] | \[ \] | \[Relational data, ACID\] |
| Cache / queue | \[Redis / RabbitMQ\] | \[ \] | \[ \] |
| Hosting | \[AWS / Azure / GCP / on-prem\] | — | \[ \] |
| CI/CD | \[GitHub Actions / Jenkins\] | — | \[ \] |

**Key request flow** *(one numbered list per critical journey)*

1. User submits \[form\] in the web app.
2. Web app validates input and calls `POST /api/v1/[resource]` with a bearer token.
3. Backend checks the token and role, applies business rules (RULE-xx).
4. Backend writes to \[table\] in one transaction and returns `201` with the new ID.
5. Web app shows confirmation; backend publishes \[event\] for notifications.

## 3. Frontend (web app) design

⚙️✍️ *kbx finds every screen, route, component, user action and form check, and the API each action calls (UI specification). People write the frontend decisions.*

**Pages and routes**

| Page (kbx ID) | Route | Access (role) | Key actions | APIs called | Feature |
| --- | --- | --- | --- | --- | --- |
| PAGE-\[login\] | `/login` | Public | ACT-\[sign-in\] | IdP redirect | FEAT-\[…\] |
| PAGE-\[projects-new\] | `/projects/new` | ROLE-\[user\] | ACT-\[create-project-submit\] | API-\[post-api-projects\] | FEAT-\[create-project\] |

**Frontend decisions**

| Concern | Decision |
| --- | --- |
| State management | \[Redux / Zustand / React Query\] |
| Component library / design system | \[MUI / internal DS\] · \[Figma link\] |
| Form validation | \[Client-side rules mirror backend; backend is the source of truth\] |
| Error handling | \[Toast for recoverable errors; error page for 5xx; no stack traces shown\] |
| Auth token handling | \[HttpOnly cookie / in-memory; refresh flow\] |
| Accessibility | \[WCAG 2.1 AA; keyboard navigation; labelled fields\] |
| Responsiveness | \[Breakpoints: 360, 768, 1280 px\] |
| Localisation | \[Languages, date and currency format\] |
| Performance budget | \[LCP < 2.5 s; JS bundle < 300 KB gzipped\] |
| Analytics events | \[Event name → KPI it feeds\] |

## 4. Backend services and APIs

⚙️✍️ *kbx's LLD and openapi.json list every endpoint with parameters, request fields, the server's checks, status codes, handler chain and the tables it touches. People write the conventions, contracts that matter and background jobs.*

**Services / modules**

| Service | Responsibility | Owns data | Talks to |
| --- | --- | --- | --- |
| \[Auth service\] | \[Token validation, roles\] | \[users, roles\] | \[IdP\] |
| \[Order service\] | \[Create, update, approve orders\] | \[orders\] | \[Payment API, queue\] |

**API conventions** *(state once, apply everywhere)*

- Base URL: `https://[host]/api/v1` · versioned in the path
- Format: JSON, `camelCase` fields, ISO 8601 UTC dates
- Auth: `Authorization: Bearer <token>` on every non-public call
- Pagination: `?page=1&size=20`; response carries `total`
- Errors: `{ "code": "ORDER_LIMIT", "message": "…", "traceId": "…" }`
- Idempotency: `Idempotency-Key` header on POSTs that create money or records
- Full spec: \[Swagger / OpenAPI link\]

**Endpoint catalogue**

| kbx ID | Method | Path | Purpose | Role | Success | Errors | Writes / reads | Feature |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| API-\[get-api-projects\] | GET | `/[resources]` | List | ROLE-\[user\] | 200 | 401, 403 | reads ENT-\[…\] | FEAT-\[…\] |
| API-\[post-api-projects\] | POST | `/[resources]` | Create | ROLE-\[user\] | 201 | 400, 409 | writes ENT-\[…\] | FEAT-\[…\] |
| API-\[patch-…\] | PATCH | `/[resources]/{id}` | Update | Owner | 200 | 404, 409 | writes ENT-\[…\] | FEAT-\[…\] |
| API-\[delete-…\] | DELETE | `/[resources]/{id}` | Soft delete | ROLE-\[admin\] | 204 | 404 | writes ENT-\[…\] | FEAT-\[…\] |

**Sample contract** *(one for each critical endpoint)*

```json
POST /api/v1/orders
{ "customerId": "c_123", "items": [{ "sku": "A1", "qty": 2 }] }

201 Created
{ "id": "o_789", "status": "PENDING_APPROVAL", "createdAt": "2026-01-05T10:00:00Z" }
```

**Background jobs and integrations**

| Job / integration | Trigger | Frequency | Failure handling |
| --- | --- | --- | --- |
| \[Send notification\] | \[Order created event\] | \[On event\] | \[Retry 3× with backoff, then dead-letter queue\] |
| \[Nightly report\] | \[Scheduler\] | \[Daily 02:00 IST\] | \[Alert on failure\] |

## 5. Database design

⚙️✍️ *kbx's data dictionary lists tables, columns, types, keys, references and which API reads or writes each. People write the data decisions: backup, retention, encryption, migration.*

**Entity relationship diagram:** \[Link or embedded ERD — dbdiagram.io, draw.io or Confluence macro\]

**Tables** *(one row per table; full column spec in the appendix or migration files)*

| Table (kbx ID) | Purpose | Primary key | Key relationships | Est. rows (yr 1) | Contains PII? |
| --- | --- | --- | --- | --- | --- |
| ENT-\[user\] | App users | `id` (UUID) | 1:N ENT-\[project\] | \[10k\] | Yes |
| ENT-\[project\] | Projects | `id` (UUID) | N:1 ENT-\[user\] | \[50k\] | No |

**Column specification (per table)**

| Column | Type | Null | Default | Constraint / index | Notes |
| --- | --- | --- | --- | --- | --- |
| `id` | UUID | No | `gen_random_uuid()` | PK |  |
| `status` | VARCHAR(20) | No | `'PENDING'` | CHECK in (…) | Enum values listed in RULE-xx |
| `created_at` | TIMESTAMPTZ | No | `now()` | INDEX | UTC |
| `deleted_at` | TIMESTAMPTZ | Yes | NULL |  | Soft delete |

**Data decisions**

| Concern | Decision |
| --- | --- |
| Migrations | \[Flyway / Liquibase / Prisma\]; every change is a versioned script |
| Indexing | \[Index on every foreign key and frequent filter column\] |
| Transactions | \[Which operations must be atomic\] |
| Soft vs hard delete | \[Soft delete with `deleted_at`; purge after N days\] |
| Encryption | \[At rest: disk/TDE; column-level for \[fields\]\] |
| Backup and restore | \[Daily full + PITR; RPO \[15 min\], RTO \[1 h\]; restore tested quarterly\] |
| Retention / archival | \[Per BRD data table\] |
| Seed / reference data | \[Source and load method\] |
| Data migration | \[From \[legacy\], volume, validation and rollback plan\] |

## 6. Security, non-functional design and observability

⚙️✍️ *kbx lists the access checks it finds in the code (which roles guard which pages and APIs) and existing `NFR` and `SEC` pages. People write the rest and set targets.*

**Security**

| Area | Design |
| --- | --- |
| Authentication | \[SSO via OAuth 2.0 / OIDC; token lifetime \[15 min\], refresh \[8 h\]\] |
| Authorisation | \[RBAC: roles × permissions matrix in appendix; checked in backend, never only in UI\] |
| Data in transit | \[TLS 1.2+ everywhere, HSTS\] |
| Data at rest | \[Encrypted DB and backups; secrets in \[Vault / Key Vault / Secrets Manager\]\] |
| Input safety | \[Server-side validation; parameterised queries; output encoding\] |
| OWASP Top 10 | \[SAST/DAST in pipeline; dependency scanning\] |
| Audit trail | \[Who, what, when, before/after values for \[entities\]\] |
| Rate limiting | \[N requests/min per user / IP\] |
| Privacy | \[PII fields masked in logs; consent; DPDP / GDPR handling\] |

**Non-functional design** *(answer each NFR from the BRD)*

| BRD NFR | Target | How the design meets it | How we prove it |
| --- | --- | --- | --- |
| NFR-01 Performance | \[p95 API < 300 ms\] | \[Indexes, caching, pagination\] | \[Load test, k6 / JMeter\] |
| NFR-02 Availability | \[99.5%\] | \[2+ instances, health checks, managed DB with failover\] | \[Uptime monitor\] |
| NFR-03 Scale | \[N concurrent users\] | \[Stateless API, horizontal autoscaling\] | \[Soak test\] |

**Observability**

| Signal | Tool | What we capture | Alert when |
| --- | --- | --- | --- |
| Logs | \[ELK / CloudWatch\] | \[Structured JSON, `traceId`, no PII\] | \[Error spike > N/min\] |
| Metrics | \[Prometheus / Datadog\] | \[Latency, error rate, DB connections\] | \[p95 > target for 5 min\] |
| Traces | \[OpenTelemetry\] | \[Browser → API → DB\] | — |
| Frontend | \[Sentry / RUM\] | \[JS errors, Core Web Vitals\] | \[New error type\] |

## 7. Delivery: environments, deployment, testing and decisions

✍️ *People write. kbx adds test cases found in e2e tests and its test strategy; ADRs are `ADR` pages in the KB.*

**Environments**

| Environment | Purpose | URL | Data | Deploys on |
| --- | --- | --- | --- | --- |
| Dev | Daily development | \[ \] | Synthetic | Every merge |
| QA / Staging | Testing, UAT | \[ \] | Masked copy | Release candidate |
| Production | Live users | \[ \] | Real | Approved release |

**Deployment**

1. Pull request → code review + automated tests + security scan.
2. Merge → build container / bundle → deploy to Dev.
3. Release candidate → Staging → QA and UAT sign-off.
4. Production via \[blue-green / rolling / canary\]; DB migrations run first and stay backward compatible.
5. Rollback: \[redeploy previous version; down-migration or forward fix\]; target \[< 15 min\].

**Testing strategy**

| Level | Scope | Tool | Owner | Exit criteria |
| --- | --- | --- | --- | --- |
| Unit | Functions, components | \[Jest / JUnit\] | Devs | \[≥ 80% coverage on business logic\] |
| Integration / API | Endpoints + DB | \[Postman / REST Assured\] | Devs / QA | \[All endpoints in catalogue pass\] |
| End-to-end | Key journeys | \[Playwright / Cypress\] | QA | \[All Must stories pass\] |
| Performance | NFR targets | \[k6 / JMeter\] | QA | \[Targets met\] |
| Security | OWASP | \[ZAP / Snyk\] | Security | \[No high or critical open\] |
| UAT | Business acceptance | Manual | Business | \[Sign-off\] |

**Architecture decisions (ADR log)**

| ID | Decision | Options considered | Reason | Date |
| --- | --- | --- | --- | --- |
| ADR-01 | \[Use PostgreSQL\] | \[MySQL, MongoDB\] | \[Relational data, JSONB support, team skill\] | \[Date\] |

**Technical risks and open questions**

| ID | Risk / question | Impact | Mitigation / owner |
| --- | --- | --- | --- |
| TR-01 | \[ \] | \[H/M/L\] | \[ \] |

**Changes applied** ✍️

| CR / Jira | Date accepted | KB IDs changed | Design impact |
| --- | --- | --- | --- |
| \[CR-proj-1234-…\] / \[PROJ-1234\] | \[Date\] | \[API-…, ENT-…, FORM-…\] | \[One line\] |

**Appendices:** RBAC matrix · full column specs · OpenAPI file · runbook · glossary
