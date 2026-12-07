---
id: CMP-tooltip
type: Component
title: Tooltip
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - ui
attrs:
  isPage: false
evidence:
  code:
    - packages/ui/components/tooltip/Tooltip.tsx#L4-L34
updated: '2026-12-07'
---

# Tooltip

## Summary
<!-- kbx:auto:summary -->
The Tooltip component displays a brief description or help text when a user hovers over an element. It is used on the RecipientsPage to provide additional information. The tooltip appears after a delay of 40 milliseconds and disappears when the user moves the pointer away. The component uses state to manage the visibility of the tooltip and applies CSS classes to position and style it.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
- Used by: [RecipientsPage](CMP-recipients-page.md)

**Evidence**

- `packages/ui/components/tooltip/Tooltip.tsx#L4-L34`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The tooltip appears after a delay of 40 milliseconds is not accurate as the delay is set to `props.delay || 40`, meaning it can be different if a delay is provided.
- ✅ **code**: `packages/ui/components/tooltip/Tooltip.tsx#L4-L34` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
