---
id: CMP-app
type: Component
title: App
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
edges:
  renders:
    - CMP-subscription-provider
evidence:
  code:
    - apps/web/pages/_app.tsx#L37-L52
updated: '2026-12-07'
---

# App

## Summary
<!-- kbx:auto:summary -->
The App component renders the SubscriptionProvider, passing session and initialSubscription data to it. This setup ensures that the SubscriptionProvider is properly initialized with the necessary session and subscription information before rendering the main content.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Renders: [SubscriptionProvider](CMP-subscription-provider.md)

```mermaid
flowchart LR
  CMP_app["App"]
  CMP_subscription_provider["SubscriptionProvider"]
  CMP_app -->|renders| CMP_subscription_provider
```

**Evidence**

- `apps/web/pages/_app.tsx#L37-L52`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The App component does not pass session data to the SubscriptionProvider.
- ✅ **code**: `apps/web/pages/_app.tsx#L37-L52` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
