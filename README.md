# Rectify 2.0 — Integrated Handover Management (prototype)

Interactive prototype of **Rectify 2.0**, extending Rectify from defect management
into end-to-end TCCC (Transfer of Care, Custody and Control) construction handover
management across LTA, contractors and operators.

> **Prototype — synthetic data only.** No live LTA data sources, no real accounts,
> no backend logic. Everything is in-memory for review.

## What's here

- `index.html` — the single-file prototype (Command Centre, Contracts & TCCC,
  Documents + three-party review, Systems & Assets, Defects, Access & Accounts,
  Acceptance, Integrations). The **Defects** section mirrors the original Rectify
  interface (search, filter bar, stage tabs, Table/Board, Columns, Export, bulk
  assign, and the full defect drawer with the workflow).
- `server.js` — tiny dependency-free static server (serves `public/` on `$PORT`).
- `Dockerfile`, `airbase.json` — AIrBASE-compliant deployment (GovTech base image,
  non-root `app` user, listens on `$PORT`).
- `DEPLOY-AIRBASE.md` — step-by-step AIrBASE CLI deploy instructions.

## Run locally

```bash
node server.js          # then open http://localhost:3000
```

## Model notes

- One contract → one TCCC package, keyed by the unique contract number.
- User access accounts are scoped by contract number.
- Mandatory handover gates override percentage completion.
