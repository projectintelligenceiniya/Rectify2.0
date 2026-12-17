# Deploying the Rectify 2.0 demo to AIrBASE

This package is ready to deploy as-is. It serves the interactive prototype
(`index.html`) through a tiny dependency-free Node server on `$PORT`.

Synthetic data only — no live LTA sources, no real accounts.

## Prerequisites (on your machine)
- **Docker** installed and running (`docker ps` should work). AIrBASE builds the
  image locally, then pushes it.
- **AIrBASE CLI** installed — from https://go.gov.sg/airbase-cli (it detects your OS).
- You are a member of the `project-intelligence` team on AIrBASE.

## Steps — run these in THIS folder
```bash
# 1. Log in (opens a browser verification — you authenticate as yourself)
airbase login

# 2. Point the package at your project + port (confirms/creates airbase.json).
#    Select project-intelligence/rectify (or create a new project e.g. rectify2),
#    port 3000. Skip if you keep the airbase.json already in this folder.
airbase configure

# 3. Build and deploy to the STAGING environment
airbase deploy --yes staging
```
When it finishes it prints the live URL, e.g.
`https://rectify.app.tc1.airbase.sg` (staging will carry a staging prefix).

## Notes
- To deploy to production instead of staging: `airbase deploy --yes`
- The container is **stateless** — fine for this demo (there is no data to persist;
  everything is synthetic and in-memory).
- CSP: the prototype uses only its own inline styles/scripts, so it complies with
  AIrBASE's strict Content Security Policy out of the box.
- The older CLI used `airbase container build` / `airbase container deploy --yes staging`;
  the new CLI shortens these to `airbase build` / `airbase deploy --yes staging`.
