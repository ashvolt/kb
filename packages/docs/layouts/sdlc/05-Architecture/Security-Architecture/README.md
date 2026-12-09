# Security architecture

How the system authenticates, authorises, protects data and limits damage.

Written by people: kbx cannot find this in code. Add pages to this folder; they are listed below on the next `kbx docs`. Start from [Templates](Templates/template.md) and see [Samples](Samples/sample.md).

## Access checks found in the API

```kbx
table: Endpoint
columns: [title, attrs.auth, edges.guarded_by]
only: attrs.auth
empty: "_No access checks found in the code._"
```
