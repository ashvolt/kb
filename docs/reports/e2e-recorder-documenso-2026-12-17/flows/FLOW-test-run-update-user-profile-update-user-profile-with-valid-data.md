---
id: FLOW-test-run-update-user-profile-update-user-profile-with-valid-data
type: UserFlow
title: 'Test run: Update user profile › Update user profile with valid data'
status: draft
confidence: 0.6
origin: discovery.journeys
tags:
  - journey
  - trace
attrs:
  file: >-
    .kbx/test-results/update-user-profile-Update-0f9e2-ser-profile-with-valid-data/trace.zip
  source: trace
  steps:
    - 'n': 1
      kind: open
      text: open /settings/profile
      page: PAGE-settings-profile
    - 'n': 2
      kind: fill
      text: fill “Full Name”
    - 'n': 3
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 312
    - 'n': 4
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 8
    - 'n': 5
      kind: call
      text: GET /api/auth/session (200)
      unmatched: true
      status: 200
      ms: 39
    - 'n': 6
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 10
    - 'n': 7
      kind: call
      text: GET /api/users/me (200)
      endpoint: API-get-api-users-me
      status: 200
      ms: 11
    - 'n': 8
      kind: click
      text: click “Save”
      unmatched: true
    - 'n': 9
      kind: call
      text: PATCH /api/users (200)
      endpoint: API-patch-api-users
      status: 200
      ms: 23
    - 'n': 10
      kind: see
      text: see “Saved!”
edges:
  calls:
    - API-get-api-users-me
    - API-patch-api-users
  navigates_to:
    - PAGE-settings-profile
evidence:
  runtime:
    - >-
      recorded in
      .kbx/test-results/update-user-profile-Update-0f9e2-ser-profile-with-valid-data/trace.zip
updated: '2026-12-17'
---

# Test run: Update user profile › Update user profile with valid data

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
<!-- /kbx:auto:summary -->

## Steps
<!-- kbx:auto:journey -->
Playwright trace `.kbx/test-results/update-user-profile-Update-0f9e2-ser-profile-with-valid-data/trace.zip`.

1. open /settings/profile → [Settings › Profile](../../ux/pages/PAGE-settings-profile.md)
2. fill “Full Name”
3. GET /api/users/me (200) → [GET /api/users/me](../../api/API-get-api-users-me.md)
4. GET /api/users/me (200) → [GET /api/users/me](../../api/API-get-api-users-me.md)
5. GET /api/auth/session (200) _(not found in the KB)_
6. GET /api/users/me (200) → [GET /api/users/me](../../api/API-get-api-users-me.md)
7. GET /api/users/me (200) → [GET /api/users/me](../../api/API-get-api-users-me.md)
8. click “Save” _(not found in the KB)_
9. PATCH /api/users (200) → [PATCH /api/users](../../api/API-patch-api-users.md)
10. see “Saved!”
<!-- /kbx:auto:journey -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
