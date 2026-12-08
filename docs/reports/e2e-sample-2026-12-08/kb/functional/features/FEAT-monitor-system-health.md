---
id: FEAT-monitor-system-health
type: Feature
title: Monitor system health
status: proposed
confidence: 0.6
origin: discovery.features
tags:
  - inferred
edges:
  part_of:
    - MOD-health
updated: '2026-12-07'
---

# Monitor system health

## Summary
<!-- kbx:auto:summary -->
Check the health status of the application.
<!-- /kbx:auto:summary -->

## Why kbx proposes this
<!-- kbx:auto:inferred -->
Inferred from the code by a model and checked against the KB. Approve it if it is a real feature, edit the title and summary to the business's words, or reject it.

Implemented by:

- Endpoint [GET /health](../../api/API-get-health.md)

Evidence: `/health`
<!-- /kbx:auto:inferred -->

## Use case
<!-- kbx:auto:usecase -->
<!-- kbx:usecase inputs=52964e31ecf5c0e1 out=dd689a3beec12589 -->
- **Actor:** User
- **Goal:** Check the health status of the application
- **Preconditions:** none shown in the code
- **Trigger:** The user needs to verify that the application is running without issues

**Main flow**

1. Open the browser or use a tool to send a GET request to the endpoint /health
2. Review the JSON response to confirm that the 'ok' field is set to true
3. If 'ok' is true, the application is healthy; if not, investigate the issues

**Outcome:** The user confirms the application's health status or identifies issues that need to be addressed

_Written by a model from the screens, APIs and rules linked to this feature. Check it before approving the feature._
<!-- /kbx:auto:usecase -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
