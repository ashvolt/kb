# Angular + Express + PostgreSQL sample

A small shop used to test kbx on an Angular front end and an Express back end that uses PostgreSQL through `pg`. It is source only: nothing here is meant to be installed or run.

- `frontend/`: Angular (standalone components): routes with children and a lazy route, a reactive form with validators and error messages, a template-driven login form, a child component with an `@Input` and an `@Output`, services on `HttpClient`, snack bar and toastr messages, navigation after save.
- `backend/`: Express: routes → controllers → services → `pg` queries; migrations in `src/db/migrations`.

What kbx should find is checked by `packages/discovery/test/thread.test.mjs`.
