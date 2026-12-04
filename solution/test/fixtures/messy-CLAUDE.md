---
title: Billing service
owners: [payments]
---

Billing Service
===============

This repo is the billing service. It talks to the ledger
over gRPC and never to the database of another team.

<!--
  Old notes, kept for history:
  - Never use the v1 API.
-->

@docs/architecture.md

## Setup

```bash
# do not run this in prod
make reset-db
npm install
```

~~~
Never edit `vendor/` by hand.
~~~

    ./scripts/bootstrap.sh --force
    Don't run this twice.

| Command | What it does |
|---------|--------------|
| `make migrate` | Runs the migrations |

Rules
-----

* **Do not** modify `db/migrations/` or `db/schema.sql`; use `make migrate`.
+ Never run `git push --force` on main.
- [x] Prices are integers in cents,
  never floats.
1. Every endpoint needs a test.
2) Use the `Money` type for amounts.
   - Nested: convert at the edge only.

> Don't call the ledger from a request handler.

<rules>
Feature flags live in `config/flags.yaml`.
</rules>

<!-- a one-line comment -->
<!-- a comment --> Logs go to stdout.

***

````md
```
Nested fence: not a rule.
```
````

[ledger]: https://ledger.example.com/docs
![diagram](docs/diagram.png)

<!-- never-say-it-twice:start -->
## Agreed in this project
- Use pnpm, not npm. (Ana, 2026-12-01)
<!-- never-say-it-twice:end -->

### Style

-
Keep functions under 40 lines. Prefer early returns.
