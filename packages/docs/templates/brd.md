# Business Requirements: {{product.title}}

> **Audience:** business owners, stakeholders, managers. Plain language; no technical detail.
> Assembled from Product, Stakeholder, Capability, Requirement and Term pages of the knowledge base.

## 1. Product

```kbx
sections: Product
include: [summary]
level: 3
empty: "_No product description yet. Open the Product page and write the vision._"
```

## 2. Stakeholders

```kbx
table: Stakeholder
columns: [title, attrs.kind, summary, in.owned_by]
empty: "_No stakeholders recorded yet. Add them in the studio or import them from meeting notes._"
```

## 3. Business capabilities

What the business must be able to do, and the functional areas that support each capability.

```kbx
tree: { root: { type: Capability }, rel: realizes }
empty: "_No capabilities defined yet._"
```

Functional areas (modules) found in the system:

```kbx
list: Module
```

## 4. Requirements

```kbx
table: Requirement
columns: [title, attrs.priority, attrs.kind, status, in.satisfies]
empty: "_No requirements captured yet. Add them in the studio, or import a BRD or meeting transcript with greenfield discovery._"
```

## 5. Glossary

```kbx
table: Term
columns: [title, summary]
empty: "_No glossary terms yet._"
```
