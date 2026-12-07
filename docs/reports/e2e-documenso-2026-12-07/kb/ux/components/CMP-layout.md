---
id: CMP-layout
type: Component
title: Layout
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-billing-warning
evidence:
  code:
    - apps/web/components/layout.tsx#L35-L53
updated: '2026-12-07'
---

# Layout

## Summary
<!-- kbx:auto:summary -->
The Layout component renders the BillingWarning component and a main content area. It also checks for unauthenticated users and retrieves the user's subscription status. This component is used to structure the layout of web pages, ensuring that navigation and billing warnings are consistently displayed.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [BillingWarning](CMP-billing-warning.md)

```mermaid
flowchart LR
  CMP_layout["Layout"]
  CMP_billing_warning["BillingWarning"]
  CMP_layout -->|renders| CMP_billing_warning
```

**Evidence**

- `apps/web/components/layout.tsx#L35-L53`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `apps/web/components/layout.tsx#L35-L53` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
