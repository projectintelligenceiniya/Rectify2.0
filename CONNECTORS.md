# External sources, screening and Emerge

## How a file moves through Rectify

1. A party connects a source or uploads a file on any tab. The file is filed under that tab and contract.
2. The server streams it to a private store and screens it (`lib/scan.js`).
3. Only a clear pass allows View, Release and Download. A blocked file, or a scanner error, never does.
4. LTA releases the file before the Operator can see it.

`View` on a connected folder fetches, screens and shows the file, then deletes the temporary copy.

## Screening: what must change before production

`basicCheck` checks file type, macros and a test signature. **It is not a malware scanner.**
Replace `createScanner` with the approved service. Keep its result shape:
`{ result: 'passed' | 'blocked', reason, by }`.

The browser currently draws PDF and Excel files from their original bytes. If policy requires that
originals never reach the laptop, convert them on the server to a cleaned PDF or page images (CDR).

SheetJS 0.18.5 (`vendor/xlsx.full.min.js`) has published vulnerabilities in reading crafted files.
Move to a patched release from the SheetJS project before accepting third-party spreadsheets.

## Sources

| Source | Status | Needed from IT |
|---|---|---|
| Google Drive | Working | Service account; outbound access to Google (see README) |
| SharePoint / OneDrive | Not built | Entra ID app registration, `Sites.Selected`, access granted to one project site |
| FormSG | Upload buttons can open a form. Receiving answers: scaffold in `backend/` | Put each form's link in `config.js`; storage-mode form, secret key, webhook URL |
| Cloud File Transfer | Not built | CFT onboarding; one workflow for each direction |
| Emerge | Sample data only | See below |

## Emerge → Defects

Rectify should call an Emerge API, not Emerge's database. A database link ties Rectify to
Emerge's table design, bypasses its permission rules, and needs a network path between two systems.

Field names below are a proposal. The real ones are not known. `emergeToRecord` in `index.html`
is the only mapping to change.

`GET /findings?contract=T301&updatedSince=2026-12-22T00:00:00Z&cursor=…`

| Proposed field | Rectify field | Notes |
|---|---|---|
| `id` | `emergeId` | Must never change. Prevents duplicates. |
| `contract` | contract | Used for access control |
| `title`, `severity`, `discipline` | description, classification, discipline | |
| `building`, `level`, `location` | same | |
| `raisedBy`, `raisedOn` | inspection officer, inspection date | |
| `action` | proposed rectification | |
| `photos[]` | register photos | Screened like any other file |
| `updatedAt`, `deleted` | | Needed for incremental sync |

Ownership: Emerge owns the finding. Rectify owns stage, contractor, target date and closure. If site
staff need to see closure in Emerge, add a second call back to Emerge keyed on `id`.
