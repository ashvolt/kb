---
id: API-get-billing-invoices-by-id
type: Endpoint
title: 'GET /billing/invoices/:param'
status: draft
confidence: 0.55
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
edges:
  implements:
    - FEAT-view-invoice-details
  part_of:
    - MOD-billing
  reads:
    - ENT-invoice
evidence:
  code:
    - billing-py/main.py#L18-L20
updated: '2026-12-06'
---

# GET /billing/invoices/:param

## Summary
<!-- kbx:auto:summary -->
This endpoint retrieves a specific invoice by its ID. It is part of the billing module and reads the Invoice entity. The endpoint is implemented using FastAPI and is accessible via the GET method at `/billing/invoices/{invoice_id}`.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
| Method | Path | Framework | Handler |
|---|---|---|---|
| `GET` | `/billing/invoices/:param` | fastapi | `get_invoice` |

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
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **critique**: critic note (advisory): summary may be partly unsupported: The path does not exactly match the documented rawPath
- ✅ **code**: `billing-py/main.py#L18-L20` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
