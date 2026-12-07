---
id: API-post-billing-invoices
type: Endpoint
title: POST /billing/invoices
status: draft
confidence: 0.55
origin: discovery.static
tags:
  - api
  - fastapi
attrs:
  framework: fastapi
  handler: create_invoice
  method: POST
  path: /billing/invoices
  rawPath: /billing/invoices
edges:
  implements:
    - FEAT-create-a-new-invoice
  part_of:
    - MOD-billing
  writes:
    - ENT-invoice
evidence:
  code:
    - billing-py/main.py#L23-L25
updated: '2026-12-06'
---

# POST /billing/invoices

## Summary
<!-- kbx:auto:summary -->
This endpoint allows the creation of invoices. When a POST request is made to `/billing/invoices`, the `create_invoice` handler function is invoked. It takes an `order_id` as a parameter and writes the resulting invoice to the database. The endpoint is part of the billing module and is used to generate invoices based on order data.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/billing/invoices` | fastapi | `create_invoice` |

**Relationships**

- Part of: [Billing](../business/modules/MOD-billing.md)
- Writes: [Invoice](../data/entities/ENT-invoice.md)

```mermaid
flowchart LR
  API_post_billing_invoices(["POST /billing/invoices"])
  ENT_invoice[("Invoice")]
  API_post_billing_invoices -->|writes| ENT_invoice
```

**Evidence**

- `billing-py/main.py#L23-L25`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: `/billing/invoices` is not the exact path.
- ✅ **code**: `billing-py/main.py#L23-L25` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
