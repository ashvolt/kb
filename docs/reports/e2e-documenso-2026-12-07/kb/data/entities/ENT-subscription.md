---
id: ENT-subscription
type: Entity
title: Subscription
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - data
  - prisma
attrs:
  fields:
    - name: id
      type: Int
    - name: status
      type: SubscriptionStatus
    - name: planId
      type: String?
    - name: priceId
      type: String?
    - name: customerId
      type: String?
    - name: periodEnd
      type: DateTime?
    - name: userId
      type: Int
    - name: createdAt
      type: DateTime
    - name: updatedAt
      type: DateTime
    - name: User
      type: User
  framework: prisma
edges:
  part_of:
    - MOD-stripe
evidence:
  code:
    - packages/prisma/schema.prisma#L36-L51
updated: '2026-12-07'
---

# Subscription

## Summary
<!-- kbx:auto:summary -->
The Subscription entity tracks user subscriptions, including their status, plan, and billing details. It is part of the Stripe module and is used by the API endpoint `/api/stripe/subscription`. The entity includes fields for subscription status, plan ID, customer ID, period end date, user ID, and timestamps for creation and updates. Notably, the subscription status defaults to INACTIVE, and there is a unique constraint on the customer ID to ensure each customer has a unique subscription.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Field | Type |
|---|---|
| id | `Int` |
| status | `SubscriptionStatus` |
| planId | `String?` |
| priceId | `String?` |
| customerId | `String?` |
| periodEnd | `DateTime?` |
| userId | `Int` |
| createdAt | `DateTime` |
| updatedAt | `DateTime` |
| User | `User` |

**Relationships**

- Part of: [Stripe](../../business/modules/MOD-stripe.md)
- Used by: [ANY /api/stripe/subscription](../../api/API-any-api-stripe-subscription.md)

**Evidence**

- `packages/prisma/schema.prisma#L36-L51`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `packages/prisma/schema.prisma#L36-L51` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
