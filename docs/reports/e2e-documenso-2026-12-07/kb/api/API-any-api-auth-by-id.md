---
id: API-any-api-auth-by-id
type: Endpoint
title: 'ANY /api/auth/:param'
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - nextjs-pages
attrs:
  framework: nextjs-pages
  method: ANY
  path: '/api/auth/:param'
  rawPath: '/api/auth/[...nextauth]'
edges:
  part_of:
    - MOD-auth
evidence:
  code:
    - 'apps/web/pages/api/auth/[...nextauth].ts#L1-L92'
updated: '2026-12-07'
---

# ANY /api/auth/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint handles authentication requests using NextAuth in a Next.js application. It supports multiple authentication providers, including credentials and GitHub. The endpoint validates user credentials by checking the email and password against the database. If the credentials are correct, it returns a session object containing the user's ID, email, and name. Notable validations include checking for a valid email and password, and ensuring the password is correct before returning a session.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `ANY` | `/api/auth/:param` | nextjs-pages | inline |

**Relationships**

- Part of: [Auth](../business/modules/MOD-auth.md)

**Evidence**

- `apps/web/pages/api/auth/[...nextauth].ts#L1-L92`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/pages/api/auth/[...nextauth].ts#L1-L92` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
