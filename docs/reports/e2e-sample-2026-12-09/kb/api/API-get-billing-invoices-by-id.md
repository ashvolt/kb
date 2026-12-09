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
  request:
    path:
      - invoice_id
  responses:
    - 200
edges:
  part_of:
    - MOD-billing
  reads:
    - ENT-invoice
evidence:
  code:
    - billing-py/main.py#L18-L20
updated: '2026-12-09'
---

# GET /billing/invoices/:param

## Summary
<!-- kbx:auto:summary -->
_Not summarised yet. Run `kbx discover --enrich`, or write a plain-language summary here (delete the kbx markers to take ownership)._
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
- ℹ️ **corroboration**: not called while crawling the UI (other clients, jobs, or unused?)
- ℹ️ **thread**: no screen or action in the scanned UI calls it (other clients, jobs, or unused?)
- ✅ **code**: `billing-py/main.py#L18-L20` exists
<!-- /kbx:auto:verification -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
