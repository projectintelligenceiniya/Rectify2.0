# Rectify 2.0 — Integrated Handover Management (prototype)

Interactive prototype of **Rectify 2.0**, extending Rectify from defect management
into end-to-end TCCC (Transfer of Care, Custody and Control) construction handover
management across LTA, contractors and operators.

> **Demo.** Documents and defects start as synthetic data. Files imported
> from Google Drive are real. The role switcher has no passwords, so do not expose
> this build beyond your own machine once real files are in it.

## What's here

- `index.html` — the app. The Overview is a blank TCCC certificate that LTA fills in, one per contract.
  It saves while typing. Every row opens its item, laid out as that item's attachment sheet with its files below.
  A completed certificate is shown as a read-only sample under the form and on every item.
- `server.js` — serves the app and its API, and enforces role and contract access.
- `lib/drive.js` — read-only Google Drive connector. `lib/store.js` — demo file store.
- `lib/scan.js` — screening gate (demo check only). See `CONNECTORS.md`.
- `certificate.js` — the blank form (items, signature positions) and the rules for saving a certificate,
  shared by the page and the server. It holds no contract details.
- `sample.js` — the completed certificate shown as the sample. **This copy is made up.** To show a real
  certificate as the sample, replace it where you run the app, and do not commit the real one here.
- `defects/` — the original Rectify defect module, shown in a frame under B8. `defects/host.js` is the
  only added logic: it passes the role, uploaded registers, open-defect totals and saved files.
  Defects are kept in each browser (IndexedDB), as in the original.
- `vendor/` — SheetJS, PDF.js and supabase-js, bundled so the app needs no CDN.
- `test/` — connector and per-role tests (`npm test`).
- `Dockerfile`, `airbase.json` — AIrBASE-compliant deployment (GovTech base image,
  non-root `app` user, listens on `$PORT`).
- `DEPLOY-AIRBASE.md` — step-by-step AIrBASE CLI deploy instructions.

## Run locally

Needs Node 22 or later. There is nothing to install.

```bash
npm start        # then open http://localhost:3000
npm test
npm run check:drive -- "https://drive.google.com/drive/folders/…"   # test a shared link
```

When the page runs without this server (for example on GitHub Pages), certificates are kept in the
visitor's own browser, and it falls back
to the Supabase test project's file storage and Drive import is unavailable.

## Google Drive

| Setting | Reads | Use for |
|---|---|---|
| none | Folders shared as "Anyone with the link" | Demo. Relies on an undocumented Google page. |
| `GOOGLE_API_KEY` | The same, through the official Drive API | Pilot |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Folders shared with the account's email address | Production |

For a service account: create a Google Cloud project, enable the Drive API, create the
account, and set its JSON key as a platform secret. Contractors then share folders with
its email address as Viewer. The server needs outbound HTTPS to `drive.google.com`,
`docs.google.com`, `drive.usercontent.google.com`, `www.googleapis.com` and
`oauth2.googleapis.com`.

Imported files start as "Not released". The Operator sees a file only after LTA releases
it. Re-importing a changed file creates a new revision, which must be released again.

| | LTA | Admin | Contractor | Operator |
|---|---|---|---|---|
| Create and fill in a certificate | ✓ | ✓ | | |
| Connect a folder | ✓ | ✓ | ✓ | |
| Disconnect a folder | ✓ | ✓ | Own only | |
| Browse, view and import | ✓ | ✓ | ✓ | |
| Upload a file | ✓ | ✓ | ✓ | |
| Release to Operator | ✓ | | | |
| View and download files that pass screening | ✓ | ✓ | ✓ | Released only |
| Upload defect registers, send Emerge sample | | ✓ | | ✓ |

Other settings: `PORT`, `HOST`, `DATA_DIR` (default `./data`), `MAX_FILE_MB` (default 200).

## Sorting a Drive folder into TCCC items

`sorter.js` reads file and folder names only and suggests an item, B1 to B14. A person checks
the result before anything is filed. Handover forms always go to B14 and BCA records to B13. Files with no clear match are listed under "Needs a decision".
To teach it a new naming pattern, add a rule there and a case to `test/sorter.test.js`.
Filed files are links: they stay in Drive until someone chooses "Save a copy".

## Model notes

- One contract → one TCCC package, keyed by the unique contract number.
- User access accounts are scoped by contract number.
- Mandatory handover gates override percentage completion.
