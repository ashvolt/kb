# User journeys

End-to-end paths users take, from e2e tests and recorded sessions (`kbx discover --plugin journeys`). Each journey page lists its steps, linked to screens, actions and APIs.

```kbx
table: UserFlow
columns: [title, attrs.role, attrs.source, edges.navigates_to, edges.performs, in.verifies]
empty: "_No journeys yet: run `kbx discover --plugin journeys`._"
```
