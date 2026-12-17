---
id: FLOW-walk-documents
type: UserFlow
title: 'Walk: Documents'
status: needs-review
confidence: 0.55
origin: discovery.journeys
tags:
  - journey
  - recording
  - autopilot
attrs:
  durationMs: 6417
  file: .kbx/recordings/2026-12-17-walk-documents/walk-documents.kbx-session.json
  mode: auto
  module: MOD-documents
  recordedAt: '2026-12-17T07:03:24.041Z'
  role: user
  source: recording
  steps:
    - 'n': 1
      kind: open
      text: open /dashboard
      page: PAGE-dashboard
      t: 0
      shot: _assets/discovery.journeys/flows/FLOW-walk-documents/001.jpg
      screen: Dashboard | Documenso
    - 'n': 2
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 17
      causedBy: 1
      t: 36
    - 'n': 3
      kind: call
      text: GET /api/auth/session (200)
      unmatched: true
      status: 200
      ms: 12
      causedBy: 1
      t: 37
    - 'n': 4
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 50
      causedBy: 1
      t: 86
    - 'n': 5
      kind: see
      text: arrive at /documents
      page: PAGE-documents
      t: 243
      shot: _assets/discovery.journeys/flows/FLOW-walk-documents/002.jpg
      screen: Documents
    - 'n': 6
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 56
      causedBy: 5
      t: 276
    - 'n': 7
      kind: call
      text: GET /api/documents (200)
      endpoint: API-get-api-documents
      status: 200
      ms: 95
      causedBy: 5
      t: 280
    - 'n': 8
      kind: call
      text: GET /api/auth/session (200)
      unmatched: true
      status: 200
      ms: 52
      causedBy: 5
      t: 281
    - 'n': 9
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 29
      causedBy: 5
      t: 350
    - 'n': 10
      kind: see
      text: 'arrive at /documents/:param'
      page: PAGE-documents-detail
      t: 1341
      shot: _assets/discovery.journeys/flows/FLOW-walk-documents/003.jpg
      screen: Open Source Waiver (Example PDF)
    - 'n': 11
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 59
      causedBy: 10
      t: 1369
    - 'n': 12
      kind: call
      text: GET /api/auth/session (200)
      unmatched: true
      status: 200
      ms: 37
      causedBy: 10
      t: 1370
    - 'n': 13
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 78
      causedBy: 10
      t: 1445
    - 'n': 14
      kind: call
      text: 'GET /api/documents/:param (200)'
      endpoint: API-get-api-documents-by-id
      status: 200
      ms: 89
      causedBy: 10
      t: 2125
    - 'n': 15
      kind: see
      text: 'arrive at /documents/:param/sign'
      page: PAGE-documents-detail-sign
      t: 3515
      shot: _assets/discovery.journeys/flows/FLOW-walk-documents/004.jpg
      screen: Documenso
    - 'n': 16
      kind: call
      text: GET /api/auth/session (200)
      unmatched: true
      status: 200
      ms: 26
      causedBy: 15
      t: 3547
    - 'n': 17
      kind: call
      text: 'GET /api/documents/:param (401)'
      endpoint: API-get-api-documents-by-id
      status: 401
      ms: 31
      causedBy: 15
      t: 3936
    - 'n': 18
      kind: see
      text: 'arrive at /documents/:param/signed'
      page: PAGE-documents-detail-signed
      t: 4872
      shot: _assets/discovery.journeys/flows/FLOW-walk-documents/005.jpg
      screen: It's done!
    - 'n': 19
      kind: call
      text: GET /api/auth/session (200)
      unmatched: true
      status: 200
      ms: 35
      causedBy: 18
      t: 4888
    - 'n': 20
      kind: see
      text: 'arrive at /documents/:param/recipients'
      page: PAGE-documents-detail-recipients
      t: 5650
      shot: _assets/discovery.journeys/flows/FLOW-walk-documents/006.jpg
      screen: Open Source Waiver (Example PDF)
    - 'n': 21
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 29
      causedBy: 20
      t: 5694
    - 'n': 22
      kind: call
      text: GET /api/auth/session (200)
      unmatched: true
      status: 200
      ms: 26
      causedBy: 20
      t: 5697
    - 'n': 23
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 27
      causedBy: 20
      t: 5728
edges:
  calls:
    - API-get-api-documents
    - API-get-api-documents-by-id
    - API-get-api-users-me
  navigates_to:
    - PAGE-dashboard
    - PAGE-documents
    - PAGE-documents-detail
    - PAGE-documents-detail-recipients
    - PAGE-documents-detail-sign
    - PAGE-documents-detail-signed
evidence:
  runtime:
    - >-
      recorded in
      .kbx/recordings/2026-12-17-walk-documents/walk-documents.kbx-session.json
updated: '2026-12-17'
---

# Walk: Documents

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Steps
<!-- kbx:auto:journey -->
Autopilot walk `.kbx/recordings/2026-12-17-walk-documents/walk-documents.kbx-session.json`, as **user**, on 2026-12-17. 0:06 · 6 steps · 17 calls · slowest GET /api/documents 95 ms.

| # | When | Step | Screen | Action | API | Status | ms | Shot |
|---|---|---|---|---|---|---|---|---|
| 1 | 0:00 | open /dashboard | [Dashboard Page](../../ux/pages/PAGE-dashboard.md) |  | GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md)<br>GET /api/auth/session _(not in the KB)_<br>GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md) | 200<br>200<br>200 | 17<br>12<br>50 | ![step 1](../../_assets/discovery.journeys/flows/FLOW-walk-documents/001.jpg) |
| 2 | 0:00 | arrive at /documents | [Documents Page](../../ux/pages/PAGE-documents.md) |  | GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md)<br>GET /api/documents → [GET /api/documents](../../api/API-get-api-documents.md)<br>GET /api/auth/session _(not in the KB)_<br>GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md) | 200<br>200<br>200<br>200 | 56<br>95<br>52<br>29 | ![step 2](../../_assets/discovery.journeys/flows/FLOW-walk-documents/002.jpg) |
| 3 | 0:01 | arrive at /documents/:param | [Documents Detail Page](../../ux/pages/PAGE-documents-detail.md) |  | GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md)<br>GET /api/auth/session _(not in the KB)_<br>GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md)<br>GET /api/documents/:param → [GET /api/documents/:param](../../api/API-get-api-documents-by-id.md) | 200<br>200<br>200<br>200 | 59<br>37<br>78<br>89 | ![step 3](../../_assets/discovery.journeys/flows/FLOW-walk-documents/003.jpg) |
| 4 | 0:04 | arrive at /documents/:param/sign | [Sign Page](../../ux/pages/PAGE-documents-detail-sign.md) |  | GET /api/auth/session _(not in the KB)_<br>GET /api/documents/:param → [GET /api/documents/:param](../../api/API-get-api-documents-by-id.md) | 200<br>⚠️ 401 | 26<br>31 | ![step 4](../../_assets/discovery.journeys/flows/FLOW-walk-documents/004.jpg) |
| 5 | 0:05 | arrive at /documents/:param/signed | [Signed](../../ux/pages/PAGE-documents-detail-signed.md) |  | GET /api/auth/session _(not in the KB)_ | 200 | 35 | ![step 5](../../_assets/discovery.journeys/flows/FLOW-walk-documents/005.jpg) |
| 6 | 0:06 | arrive at /documents/:param/recipients | [Recipients Page](../../ux/pages/PAGE-documents-detail-recipients.md) |  | GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md)<br>GET /api/auth/session _(not in the KB)_<br>GET /api/users/me → [GET /api/users/me](../../api/API-get-api-users-me.md) | 200<br>200<br>200 | 29<br>26<br>27 | ![step 6](../../_assets/discovery.journeys/flows/FLOW-walk-documents/006.jpg) |

### Sequence

```mermaid
sequenceDiagram
  actor U as User
  participant P1 as Dashboard Page
  participant P2 as Documents Page
  participant P3 as Documents Detail Page
  participant P4 as Sign Page
  participant P5 as Signed
  participant P6 as Recipients Page
  participant API
  U->>P1: open /dashboard
  P1->>API: GET /api/users/me
  API-->>P1: 200, 17 ms
  P1->>API: GET /api/auth/session
  API-->>P1: 200, 12 ms
  P1->>API: GET /api/users/me
  API-->>P1: 200, 50 ms
  P1->>P2: go to /documents
  P2->>API: GET /api/users/me
  API-->>P2: 200, 56 ms
  P2->>API: GET /api/documents
  API-->>P2: 200, 95 ms
  P2->>API: GET /api/auth/session
  API-->>P2: 200, 52 ms
  P2->>API: GET /api/users/me
  API-->>P2: 200, 29 ms
  P2->>P3: go to /documents/:param
  P3->>API: GET /api/users/me
  API-->>P3: 200, 59 ms
  P3->>API: GET /api/auth/session
  API-->>P3: 200, 37 ms
  P3->>API: GET /api/users/me
  API-->>P3: 200, 78 ms
  P3->>API: GET /api/documents/:param
  API-->>P3: 200, 89 ms
  P3->>P4: go to /documents/:param/sign
  P4->>API: GET /api/auth/session
  API-->>P4: 200, 26 ms
  P4->>API: GET /api/documents/:param
  API-->>P4: 401, 31 ms
  P4->>P5: go to /documents/:param/signed
  P5->>API: GET /api/auth/session
  API-->>P5: 200, 35 ms
  P5->>P6: go to /documents/:param/recipients
  P6->>API: GET /api/users/me
  API-->>P6: 200, 29 ms
  P6->>API: GET /api/auth/session
  API-->>P6: 200, 26 ms
  P6->>API: GET /api/users/me
  API-->>P6: 200, 27 ms
```

### Screen flow

```mermaid
flowchart LR
  S1["Dashboard Page"]
  S2["Documents Page"]
  S3["Documents Detail Page"]
  S4["Sign Page"]
  S5["Signed"]
  S6["Recipients Page"]
  S1 --> S2
  S2 --> S3
  S3 --> S4
  S4 --> S5
  S5 --> S6
```

_Raw trace, HAR, video kept on the machine that recorded it (not in the KB): `kbx record --open 2026-12-17-walk-documents` replays it in the Playwright trace viewer._
<!-- /kbx:auto:journey -->

## Verification
<!-- kbx:auto:verification -->
- ⚠️ **recording**: 6 recorded call(s) match no endpoint in the KB: GET /api/auth/session (a route the scan missed, or an external API)
- ⚠️ **recording**: GET /api/documents/:param answered 401 during the recording
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
