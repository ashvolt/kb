---
id: API-get-billing-invoices-by-id
type: Endpoint
title: 'GET /billing/invoices/:param'
status: draft
confidence: 0.65
origin: discovery.static
tags:
  - api
  - fastapi
attrs:
  framework: fastapi
  handler: get_invoice
  method: GET
  path: '/billing/invoices/:param'
  rawPath: '/billing/invoices/{invoice_id}'
  request:
    path:
      - invoice_id
  responses:
    - 200
edges:
  implements:
    - FEAT-view-an-invoice
  part_of:
    - MOD-billing
  reads:
    - ENT-invoice
evidence:
  code:
    - billing-py/main.py#L18-L20
updated: '2026-12-07'
---

# GET /billing/invoices/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves a specific invoice by its ID. It is part of the billing module and reads the Invoice entity. The handler function `get_invoice` takes an `invoice_id` as a path parameter and returns a `200` response.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/billing/invoices/:param` | fastapi | `get_invoice` |

**Interface** (as the handler's code shows it)

- **Path parameters:** `invoice_id`
- **Responses:** `200`

**Relationships**

- Part of: [Billing](../business/modules/MOD-billing.md)
- Reads: [Invoice](../data/entities/ENT-invoice.md)

```mermaid
flowchart LR
  API_get_billing_invoices_by_id(["GET /billing/invoices/:param"])
  ENT_invoice[("Invoice")]
  API_get_billing_invoices_by_id -->|reads| ENT_invoice
```

**Evidence**

- `billing-py/main.py#L18-L20`
<!-- /kbx:auto:details -->

## Verification
<!-- kbx:auto:verification -->
- ✅ **code**: `billing-py/main.py#L18-L20` exists
- ✅ **critique**: summary is supported by the code (critic)
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
