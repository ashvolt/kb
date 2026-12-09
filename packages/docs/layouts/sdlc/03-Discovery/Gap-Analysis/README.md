# Gap analysis

What is missing: requirements nothing satisfies, features without tests, user actions whose thread breaks, open questions.

## Requirements without an implementation

```kbx
coverage: { type: Requirement, rel: satisfies }
```

## Features without a test

```kbx
coverage: { type: Feature, rel: verifies }
```

## User actions without a test

```kbx
coverage: { type: Interaction, rel: verifies }
```

## Open questions

```kbx
questions: true
```
