---
id: MOD-test-sign
type: Module
title: Test Sign
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: test-sign
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Test Sign

## Summary
<!-- kbx:auto:summary -->
The Test Sign module is part of the Documenso Monorepo and is used by the API endpoint `GET /api/test-sign/:param`. This module is not shown in the code, but it is referenced as being part of the Monorepo and is integrated with the specified API endpoint.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [GET /api/test-sign/:param](../../api/API-get-api-test-sign-by-id.md)

```mermaid
flowchart LR
  MOD_test_sign{{"Test Sign"}}
  API_get_api_test_sign_by_id(["GET /api/test-sign/:param"])
  API_get_api_test_sign_by_id -.->|part of| MOD_test_sign
```

**Evidence**
<!-- /kbx:auto:details -->

## Proposed features
<!-- kbx:auto:feature-proposals -->
Features found in this module's code:

- [Fetch test sign by ID](../../functional/features/FEAT-fetch-test-sign-by-id.md)

**Not proposed** (the model suggested it, the checks did not support it):

- Fetch a test sign: cites no page, component, form or endpoint of this module (API-GET-api-test-sign-by-id)
<!-- /kbx:auto:feature-proposals -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
