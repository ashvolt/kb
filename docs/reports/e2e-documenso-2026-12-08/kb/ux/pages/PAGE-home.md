---
id: PAGE-home
type: Page
title: Redirect Page
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ux
attrs:
  component: RedirectPage
  framework: nextjs-pages
  rawRoute: /
  route: /
edges:
  implements:
    - FEAT-redirect-users-based-on-session
evidence:
  code:
    - apps/web/pages/index.tsx#L1-L19
updated: '2026-12-07'
---

# Redirect Page

## Summary
<!-- kbx:auto:summary -->
The Redirect Page (`/`) is a server-side rendered page that checks if the user is authenticated. If the user is not logged in, it redirects them to the login page. If the user is logged in but does not have a session, it also redirects them to the login page. If the user is authenticated, it redirects them to the dashboard. This page uses Next.js server-side rendering and NextAuth for session management.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- **Route:** `/`
- **Component:** `RedirectPage`

**Evidence**

- `apps/web/pages/index.tsx#L1-L19`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: If the user is logged in but does not have a session, it also redirects them to the login page.
- ✅ **code**: `apps/web/pages/index.tsx#L1-L19` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
