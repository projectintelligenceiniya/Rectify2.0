# Rectify 2.0 — Architecture & Integration Blueprint

This document describes how the production Rectify 2.0 is intended to run on
GovTech PaaS (GCC) with S3-style object storage, and how the two document-ingest
integrations — **external Google Drive** and **internal FormSG (WOG)** — fit in.

> The interactive prototype in `index.html` runs client-side with Supabase as a
> test database. The pieces below are the **production** design; the `backend/`
> folder is a scaffold for your IT team to complete and deploy. Each integration
> needs credentials only you/IT can issue, and touches systems (Google, FormSG,
> GCC) that can't be reached or tested from the prototype environment.

## Components

```
                         ┌─────────────────────────────┐
  LTA / Contractor /     │  Rectify 2.0 frontend (SPA) │
  Operator browsers  ──► │  served as static index.html │
                         └──────────────┬──────────────┘
                                        │ HTTPS (REST/JSON)
                         ┌──────────────▼──────────────┐
                         │  Rectify API (Node/Express)  │  ← this is backend/, in Docker
                         │  - auth (contract-scoped)    │
                         │  - defects / documents CRUD  │
                         │  - S3 presigned uploads      │
                         │  - /api/formsg/webhook       │
                         │  - /api/drive/import         │
                         └───────┬───────────┬──────────┘
                                 │           │
                   ┌─────────────▼──┐   ┌────▼───────────────────────┐
                   │ Postgres (GCC) │   │ Object storage (S3-style)  │
                   │ metadata, defct│   │ GCC S3 bucket: the actual  │
                   │ documents, acl │   │ files/photos/registers     │
                   └────────────────┘   └────────────────────────────┘
```

- **Frontend**: the single-page app (`index.html`). In production it calls the
  Rectify API instead of talking to Supabase directly.
- **Rectify API** (`backend/`): the Node service that holds the business logic,
  enforces contract-scoped access on every request (so "admin-only" and
  "contract X can't see contract Y" are true at the data layer, not just hidden
  in the UI), and brokers all storage.
- **Database**: Postgres on GCC (the prototype uses Supabase Postgres; the SQL
  schema is the same).
- **Object storage**: any S3-compatible bucket. The code uses the AWS S3 SDK
  against a configurable endpoint, so it works with AWS S3, GCC's S3-style store,
  or Supabase Storage (also S3-compatible) just by changing env vars.

## Document ingest path 1 — External Google Drive

> **Update, 22 Dec 2026.** `lib/drive.js` now implements this path for folders that are
> *shared with us*, which needs no Google sign-in by the user (see README). The Picker
> flow below remains an option for files a user can open only with their own account.

For files that live in an external party's Google Drive (e.g. a contractor's).

1. Frontend shows **Import from Google Drive** → Google **Picker** opens (needs a
   Google Cloud **OAuth client ID** + **API key**, with the Rectify origin added
   as an authorised JavaScript origin).
2. The user signs in to Google and picks files; the Picker returns file IDs + a
   short-lived OAuth access token.
3. Frontend sends {fileId, accessToken} to `POST /api/drive/import`.
4. The API downloads each file from the Drive API and streams it to the S3
   bucket, then records a `documents` row (contract-scoped).

**You/IT provide:** a Google Cloud project, OAuth consent screen, OAuth client ID
+ API key, and the list of authorised origins. Set them in the frontend config
and backend env.

## Document ingest path 2 — Internal LTA documents via FormSG (WOG)

FormSG (form.gov.sg) is the WOG-approved way to collect internal files from LTA
WOG laptops, so internal documents are submitted through a FormSG form rather
than uploaded directly.

1. Create a **Storage-mode** FormSG form with the fields + file-attachment you
   need (e.g. contract number, category, the document).
2. In the form's settings, add a **webhook** pointing at
   `https://<rectify-api>/api/formsg/webhook`, and note the form's **secret key**.
3. On each submission, FormSG POSTs the encrypted submission to the webhook. The
   API verifies the signature and decrypts it with the secret key using the
   official `@opengovsg/formsg-sdk`, pulls out the attachment + fields, stores the
   file to S3 and records a `documents` row.

**You/IT provide:** the FormSG form, its secret key (set as `FORMSG_SECRET_KEY`),
and the webhook URL. The form is filled from the WOG laptop; nothing bypasses the
WOG controls.

## Deploying to GovTech PaaS (Docker)

`backend/Dockerfile` builds the API as a container that listens on `$PORT`, runs
as a non-root user, and reads all configuration from environment variables (see
`backend/.env.example`). It is compatible with AIrBASE/GCC container hosting.

Required environment variables (production):

| Variable | Purpose |
|---|---|
| `PORT` | injected by the platform |
| `DATABASE_URL` | Postgres connection string (GCC) |
| `S3_ENDPOINT` | S3-compatible endpoint URL (GCC object store) |
| `S3_REGION` | bucket region |
| `S3_BUCKET` | bucket name for documents |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | bucket credentials |
| `FORMSG_SECRET_KEY` | FormSG Storage-mode form secret (decrypt submissions) |
| `GOOGLE_API_KEY` / `GOOGLE_OAUTH_CLIENT_ID` | Drive Picker (also used by frontend) |
| `JWT_SECRET` | signing key for Rectify's own auth sessions |

Secrets go in the platform's secret manager, never in the image or the repo.

## Security notes (align with the TCCC brief)

- All access is **contract-scoped and role-gated on the backend** — the UI gating
  is convenience only.
- Object storage is private; files are served via **short-lived presigned URLs**,
  never public links.
- FormSG submissions stay encrypted until decrypted server-side with the secret
  key; the key lives only in the backend secret store.
- Nothing bypasses WOG controls: internal files move through FormSG; external
  files come in through authenticated Google OAuth.
