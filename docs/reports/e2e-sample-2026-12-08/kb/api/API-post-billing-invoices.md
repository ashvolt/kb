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
  request:
    query:
      - order_id
  responses:
    - 200
edges:
  implements:
    - FEAT-create-an-invoice
  part_of:
    - MOD-billing
  writes:
    - ENT-invoice
evidence:
  code:
    - billing-py/main.py#L23-L25
updated: '2026-12-07'
---

# POST /billing/invoices

## Summary
<!-- kbx:auto:summary -->
This endpoint allows the creation of a new invoice by posting to `/billing/invoices` with an `order_id` query parameter. It is part of the billing module and writes to the Invoice entity. The handler function `create_invoice` in `billing-py/main.py` is responsible for this operation, but the code does not show any validation, permissions, or additional responses beyond a `200` status.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `POST` | `/billing/invoices` | fastapi | `create_invoice` |

**Interface** (as the handler's code shows it)

- **Query parameters:** `order_id`
- **Responses:** `200`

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
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The code does not show any validation, permissions, or additional responses beyond a 200 status.
- ✅ **code**: `billing-py/main.py#L23-L25` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
