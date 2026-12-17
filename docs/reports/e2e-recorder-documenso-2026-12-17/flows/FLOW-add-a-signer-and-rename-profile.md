---
id: FLOW-add-a-signer-and-rename-profile
type: UserFlow
title: Add a signer and rename profile
status: needs-review
confidence: 0.55
origin: discovery.journeys
tags:
  - journey
  - recording
attrs:
  background:
    - count: 3
      method: GET
      p95Ms: 8
      path: /api/auth/session
      status: 200
    - count: 8
      method: GET
      p95Ms: 19
      path: /api/users/me
      status: 200
  durationMs: 9904
  file: >-
    .kbx/recordings/2026-12-17-add-a-signer-and-rename-profile/add-a-signer-and-rename-profile.kbx-session.json
  mode: manual
  recordedAt: '2026-12-17T08:44:50.501Z'
  role: user
  source: recording
  steps:
    - 'n': 1
      kind: open
      text: open /dashboard
      page: PAGE-dashboard
      t: 0
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/001.jpg
      screen: Dashboard
    - 'n': 2
      kind: click
      text: click “Documents”
      unmatched: true
      t: 811
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/002.jpg
    - 'n': 3
      kind: see
      text: arrive at /documents
      page: PAGE-documents
      t: 836
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/003.jpg
      screen: Documents
    - 'n': 4
      kind: call
      text: GET /api/documents (200)
      endpoint: API-get-api-documents
      status: 200
      ms: 18
      causedBy: 3
      t: 860
    - 'n': 5
      kind: click
      text: click “Open Source Waiver (Example PDF)”
      unmatched: true
      t: 1858
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/004.jpg
    - 'n': 6
      kind: see
      text: 'arrive at /documents/:param/recipients'
      page: PAGE-documents-detail-recipients
      t: 1891
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/005.jpg
      screen: Open Source Waiver (Example PDF)
    - 'n': 7
      kind: click
      text: click “Add Signer”
      unmatched: true
      t: 4778
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/006.jpg
      shows:
        - Saved.
    - 'n': 8
      kind: call
      text: 'POST /api/documents/:param/recipients (200)'
      endpoint: API-post-api-documents-by-id-recipients
      status: 200
      ms: 17
      causedBy: 7
      t: 4788
    - 'n': 9
      kind: fill
      text: fill `signers.4.email`
      t: 5842
    - 'n': 10
      kind: call
      text: 'POST /api/documents/:param/recipients (200)'
      endpoint: API-post-api-documents-by-id-recipients
      status: 200
      ms: 21
      causedBy: 9
      t: 5914
    - 'n': 11
      kind: fill
      text: fill `signers.4.name`
      t: 6264
    - 'n': 12
      kind: call
      text: 'POST /api/documents/:param/recipients (200)'
      endpoint: API-post-api-documents-by-id-recipients
      status: 200
      ms: 17
      causedBy: 11
      t: 6297
    - 'n': 13
      kind: see
      text: arrive at /settings/profile
      page: PAGE-settings-profile
      t: 7375
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/009.jpg
      screen: Settings
      mark: signer added
    - 'n': 14
      kind: fill
      text: fill “Full Name”
      t: 8505
    - 'n': 15
      kind: click
      text: click “Save”
      unmatched: true
      t: 8570
      shot: >-
        _assets/discovery.journeys/flows/FLOW-add-a-signer-and-rename-profile/011.jpg
      shows:
        - Saved!
    - 'n': 16
      kind: call
      text: PATCH /api/users (200)
      endpoint: API-patch-api-users
      status: 200
      ms: 10
      causedBy: 15
      t: 8577
edges:
  calls:
    - API-get-api-documents
    - API-patch-api-users
    - API-post-api-documents-by-id-recipients
  navigates_to:
    - PAGE-dashboard
    - PAGE-documents
    - PAGE-documents-detail-recipients
    - PAGE-settings-profile
evidence:
  runtime:
    - >-
      recorded in
      .kbx/recordings/2026-12-17-add-a-signer-and-rename-profile/add-a-signer-and-rename-profile.kbx-session.json
updated: '2026-12-17'
---

# Add a signer and rename profile

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Steps
<!-- kbx:auto:journey -->
Recorded session `.kbx/recordings/2026-12-17-add-a-signer-and-rename-profile/add-a-signer-and-rename-profile.kbx-session.json`, as **user**, on 2026-12-17. 0:10 · 11 steps · 5 calls · slowest POST /api/documents/:param/recipients 21 ms.

| # | When | Step | Screen | Action | API | Status | ms | Shot |
|---|---|---|---|---|---|---|---|---|
| 1 | 0:00 | open /dashboard | [Dashboard Page](../../ux/pages/PAGE-dashboard.md) |  |  |  |  | ![step 1](../shots/001.jpg) |
| 2 | 0:01 | click “Documents” _(not in the KB)_ | [Dashboard Page](../../ux/pages/PAGE-dashboard.md) |  |  |  |  | ![step 2](../shots/002.jpg) |
| 3 | 0:01 | arrive at /documents | [Documents Page](../../ux/pages/PAGE-documents.md) |  | GET /api/documents → [GET /api/documents](../../api/API-get-api-documents.md) | 200 | 18 | ![step 3](../shots/003.jpg) |
| 4 | 0:02 | click “Open Source Waiver (Example PDF)” _(not in the KB)_ | [Documents Page](../../ux/pages/PAGE-documents.md) |  |  |  |  | ![step 4](../shots/004.jpg) |
| 5 | 0:02 | arrive at /documents/:param/recipients | [Recipients Page](../../ux/pages/PAGE-documents-detail-recipients.md) |  |  |  |  | ![step 5](../shots/005.jpg) |
| 6 | 0:05 | click “Add Signer” _(not in the KB)_<br>shows “Saved.” | [Recipients Page](../../ux/pages/PAGE-documents-detail-recipients.md) |  | POST /api/documents/:param/recipients → [POST /api/documents/:param/recipients](../../api/API-post-api-documents-by-id-recipients.md) | 200 | 17 | ![step 6](../shots/006.jpg) |
| 7 | 0:06 | fill \`signers.4.email\` | [Recipients Page](../../ux/pages/PAGE-documents-detail-recipients.md) |  | POST /api/documents/:param/recipients → [POST /api/documents/:param/recipients](../../api/API-post-api-documents-by-id-recipients.md) | 200 | 21 |  |
| 8 | 0:06 | fill \`signers.4.name\` | [Recipients Page](../../ux/pages/PAGE-documents-detail-recipients.md) |  | POST /api/documents/:param/recipients → [POST /api/documents/:param/recipients](../../api/API-post-api-documents-by-id-recipients.md) | 200 | 17 |  |
| 9 | 0:07 | **signer added**<br>arrive at /settings/profile | [Settings › Profile](../../ux/pages/PAGE-settings-profile.md) |  |  |  |  | ![step 9](../shots/009.jpg) |
| 10 | 0:09 | fill “Full Name” | [Settings › Profile](../../ux/pages/PAGE-settings-profile.md) |  |  |  |  |  |
| 11 | 0:09 | click “Save” _(not in the KB)_<br>shows “Saved!” | [Settings › Profile](../../ux/pages/PAGE-settings-profile.md) |  | PATCH /api/users → [PATCH /api/users](../../api/API-patch-api-users.md) | 200 | 10 | ![step 11](../shots/011.jpg) |

### Sequence

```mermaid
sequenceDiagram
  actor U as User
  participant P1 as Dashboard Page
  participant P2 as Documents Page
  participant P3 as Recipients Page
  participant P4 as Settings › Profile
  participant API
  U->>P1: open /dashboard
  U->>P1: click “Documents”
  P1->>P2: go to /documents
  P2->>API: GET /api/documents
  API-->>P2: 200, 18 ms
  U->>P2: click “Open Source Waiver (Example PDF)”
  P2->>P3: go to /documents/:param/recipients
  U->>P3: click “Add Signer”
  P3->>API: POST /api/documents/:param/recipients
  API-->>P3: 200, 17 ms
  P3-->>U: “Saved.”
  U->>P3: fill signers.4.email
  P3->>API: POST /api/documents/:param/recipients
  API-->>P3: 200, 21 ms
  U->>P3: fill signers.4.name
  P3->>API: POST /api/documents/:param/recipients
  API-->>P3: 200, 17 ms
  Note over U: signer added
  P3->>P4: go to /settings/profile
  U->>P4: fill “Full Name”
  U->>P4: click “Save”
  P4->>API: PATCH /api/users
  API-->>P4: 200, 10 ms
  P4-->>U: “Saved!”
```

### Screen flow

```mermaid
flowchart LR
  S1["Dashboard Page"]
  S2["Documents Page"]
  S3["Recipients Page"]
  S4["Settings › Profile"]
  S1 -->|“Documents”| S2
  S2 -->|“Open Source Waiver (Example PDF)”| S3
  S3 --> S4
```

<details><summary>Background calls (11): not caused by a step (polling, prefetch)</summary>

| Call | Times | Status | p95 ms |
|---|---|---|---|
| GET /api/auth/session | 3 | 200 | 8 |
| GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md) | 8 | 200 | 19 |

</details>

_Raw trace, HAR, video kept on the machine that recorded it (not in the KB): `kbx record --open 2026-12-17-add-a-signer-and-rename-profile` replays it in the Playwright trace viewer._
<!-- /kbx:auto:journey -->

## Verification
<!-- kbx:auto:verification -->
- ⚠️ **recording**: 4 recorded action(s) match no action found in the code: click “Documents”, click “Open Source Waiver (Example PDF)”, click “Add Signer”, click “Save” (a dynamic template or a third-party component the scan cannot read?)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
