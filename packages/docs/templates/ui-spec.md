# UI Specification: {{product.title}}

```kbx
control: UI Specification
```

## 1. Introduction

**Purpose.** This document describes every screen and component of {{product.title}}: what the user can do on it (in plain words, for the business and analysts), the events, handlers and APIs behind each action (for developers), and the checks a form makes with the messages it shows (for developers and testers). It is generated from the code; each component links to its page in the knowledge base.

**Scope.**

```kbx
scope: true
```

## 2. Screens

```kbx
table: Page
columns: [title, attrs.route, edges.renders, edges.guarded_by]
empty: "_No screens found._"
```

## 3. Components

```kbx
sections: Component
include: [summary, uispec, details]
level: 3
```
