---
id: MOD-documents
type: Module
title: Documents
status: draft
confidence: 0.5
origin: discovery.static
attrs:
  resource: documents
edges:
  part_of:
    - PRD-documenso-monorepo
updated: '2026-12-07'
---

# Documents

## Summary
<!-- kbx:auto:summary -->
The Documents module manages document-related operations such as retrieval, deletion, and updating of document fields, recipients, and sending documents. It is used by various API endpoints and UI pages, including document detail, recipients, and signing pages. The module does not show any specific validation or permission checks, indicating that these may be handled elsewhere in the system.
<!-- /kbx:auto:summary -->

## Details
<!-- kbx:auto:details -->
**Relationships**

- Part of: [Documenso Monorepo](../products/PRD-documenso-monorepo.md)
- Used by: [DELETE /api/documents/:param](../../api/API-delete-api-documents-by-id.md), [GET /api/documents/:param](../../api/API-get-api-documents-by-id.md), [DELETE /api/documents/:param/fields/:param](../../api/API-delete-api-documents-by-id-fields-by-id.md), [GET /api/documents/:param/fields](../../api/API-get-api-documents-by-id-fields.md), [POST /api/documents/:param/fields](../../api/API-post-api-documents-by-id-fields.md), [DELETE /api/documents/:param/recipients/:param](../../api/API-delete-api-documents-by-id-recipients-by-id.md), [POST /api/documents/:param/recipients](../../api/API-post-api-documents-by-id-recipients.md), [POST /api/documents/:param/send](../../api/API-post-api-documents-by-id-send.md), [POST /api/documents/:param/sign](../../api/API-post-api-documents-by-id-sign.md), [GET /api/documents](../../api/API-get-api-documents.md), [POST /api/documents](../../api/API-post-api-documents.md), [Document](../../data/entities/ENT-document.md), [Recipient](../../data/entities/ENT-recipient.md), [Field](../../data/entities/ENT-field.md), [Documents Page](../../ux/pages/PAGE-documents.md), [Documents Detail Page](../../ux/pages/PAGE-documents-detail.md), [Recipients Page](../../ux/pages/PAGE-documents-detail-recipients.md), [Sign Page](../../ux/pages/PAGE-documents-detail-sign.md), [Signed](../../ux/pages/PAGE-documents-detail-signed.md)

```mermaid
flowchart LR
  MOD_documents{{"Documents"}}
  API_delete_api_documents_by_id(["DELETE /api/documents/:param"])
  API_get_api_documents_by_id(["GET /api/documents/:param"])
  API_delete_api_documents_by_id_fields_by_id(["DELETE /api/documents/:param/fields/:param"])
  API_get_api_documents_by_id_fields(["GET /api/documents/:param/fields"])
  API_post_api_documents_by_id_fields(["POST /api/documents/:param/fields"])
  API_delete_api_documents_by_id_recipients_by_id(["DELETE /api/documents/:param/recipients/:param"])
  API_post_api_documents_by_id_recipients(["POST /api/documents/:param/recipients"])
  API_post_api_documents_by_id_send(["POST /api/documents/:param/send"])
  API_post_api_documents_by_id_sign(["POST /api/documents/:param/sign"])
  API_get_api_documents(["GET /api/documents"])
  API_post_api_documents(["POST /api/documents"])
  ENT_document[("Document")]
  ENT_recipient[("Recipient")]
  ENT_field[("Field")]
  PAGE_documents[["Documents Page"]]
  PAGE_documents_detail[["Documents Detail Page"]]
  PAGE_documents_detail_recipients[["Recipients Page"]]
  PAGE_documents_detail_sign[["Sign Page"]]
  PAGE_documents_detail_signed[["Signed"]]
  API_delete_api_documents_by_id -.->|part of| MOD_documents
  API_get_api_documents_by_id -.->|part of| MOD_documents
  API_delete_api_documents_by_id_fields_by_id -.->|part of| MOD_documents
  API_get_api_documents_by_id_fields -.->|part of| MOD_documents
  API_post_api_documents_by_id_fields -.->|part of| MOD_documents
  API_delete_api_documents_by_id_recipients_by_id -.->|part of| MOD_documents
  API_post_api_documents_by_id_recipients -.->|part of| MOD_documents
  API_post_api_documents_by_id_send -.->|part of| MOD_documents
  API_post_api_documents_by_id_sign -.->|part of| MOD_documents
  API_get_api_documents -.->|part of| MOD_documents
  API_post_api_documents -.->|part of| MOD_documents
  ENT_document -.->|part of| MOD_documents
  ENT_recipient -.->|part of| MOD_documents
  ENT_field -.->|part of| MOD_documents
  PAGE_documents -.->|part of| MOD_documents
  PAGE_documents_detail -.->|part of| MOD_documents
  PAGE_documents_detail_recipients -.->|part of| MOD_documents
  PAGE_documents_detail_sign -.->|part of| MOD_documents
  PAGE_documents_detail_signed -.->|part of| MOD_documents
```

**Evidence**
<!-- /kbx:auto:details -->

## Proposed features
<!-- kbx:auto:feature-proposals -->
Features found in this module's code:

- [Add a field to a document](../../functional/features/FEAT-add-a-field-to-a-document.md)
- [Add a recipient to a document](../../functional/features/FEAT-add-a-recipient-to-a-document.md)
- [Add field types](../../functional/features/FEAT-add-field-types.md)
- [Create a new document](../../functional/features/FEAT-create-a-new-document.md)
- [Delete a document](../../functional/features/FEAT-delete-a-document.md)
- [Edit document recipients](../../functional/features/FEAT-edit-document-recipients.md)
- [Get a document by ID](../../functional/features/FEAT-get-a-document-by-id.md)
- [Get all documents](../../functional/features/FEAT-get-all-documents.md)
- [Get document fields](../../functional/features/FEAT-get-document-fields.md)
- [Manage document recipients](../../functional/features/FEAT-manage-document-recipients.md)
- [Manage documents](../../functional/features/FEAT-manage-documents.md)
- [Send a document](../../functional/features/FEAT-send-a-document.md)
- [Sign a document](../../functional/features/FEAT-sign-a-document.md)
- [Sign document](../../functional/features/FEAT-sign-document.md)
- [View document details](../../functional/features/FEAT-view-document-details.md)
- [View signed document](../../functional/features/FEAT-view-signed-document.md)

**Not proposed** (the model suggested it, the checks did not support it):

- View document details: its parts are not connected in the graph (CMP-documents-detail-page, API-get-api-documents-by-id)
- Manage document recipients: evidence not found in its parts' code or facts ("/documents/:param/recipients/:param", "props.document.Recipient?.length")
- Send document: its parts are not connected in the graph (CMP-documents-detail-page, API-post-api-documents-by-id-send)
- Sign document: its parts are not connected in the graph (CMP-documents-detail-page, API-post-api-documents-by-id-sign)
<!-- /kbx:auto:feature-proposals -->

## Notes
<!-- Free text for everyone. Tools never write here. -->
