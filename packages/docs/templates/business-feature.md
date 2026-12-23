---
current: true
each: Feature
out: business/features/{id}.md
---
# Feature brief: {{self.title}}

<!-- B6 of the business book: one per feature. The steps here are the only text of each step; the developer's feature TDD quotes them. -->

```kbx
block: summary
empty: "_What it lets people do is not written yet: write it on the feature page in the studio._"
```

## The business process

```kbx
process: this
empty: "_No process yet: the feature has no screen in the knowledge base._"
```

## The steps

```kbx
guide: this
empty: "_No steps yet: nobody recorded it, and no screen of it was found._"
```

## Rules

```kbx
table: { type: BusinessRule, within: this }
columns: [title, summary, status]
empty: "_No rule linked yet._"
```

## Where people do it

```kbx
ground: where
view: business
within: this
empty: "_No action on a screen is tied to this feature yet._"
```

## Open findings

```kbx
ground: findings
view: business
within: this
empty: "_None for this feature._"
```
