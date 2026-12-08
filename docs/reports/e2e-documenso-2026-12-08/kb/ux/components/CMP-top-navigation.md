---
id: CMP-top-navigation
type: Component
title: TopNavigation
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-logo
evidence:
  code:
    - apps/web/components/navigation.tsx#L85-L269
updated: '2026-12-07'
---

# TopNavigation

## Summary
<!-- kbx:auto:summary -->
TopNavigation renders the logo and main navigation links for the application. It fetches the user's details on initialization and displays them in a dropdown menu. The navigation links are conditionally styled based on the current route. The component uses session data to determine the user's name and email, which are displayed in the dropdown. No specific permissions or validation checks are visible in the code.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [Logo](CMP-logo.md)

```mermaid
flowchart LR
  CMP_top_navigation["TopNavigation"]
  CMP_logo["Logo"]
  CMP_top_navigation -->|renders| CMP_logo
```

**Evidence**

- `apps/web/components/navigation.tsx#L85-L269`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The component uses session data to determine the user's name and email, which are displayed in the dropdown.
- ✅ **code**: `apps/web/components/navigation.tsx#L85-L269` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
