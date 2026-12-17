// Rectify 2.0 — production API scaffold.
// Runs on GovTech PaaS (GCC) in a container; stores files in an S3-compatible
// bucket and metadata in Postgres. Two document-ingest paths: Google Drive
// (external) and FormSG (internal/WOG). Sections marked TODO are for your IT
// team to complete against your actual GCC database and bucket.
//
// This is a scaffold: it starts, exposes /health, and shows the exact shape of
// each integration endpoint. It is intentionally not wired to a live DB/bucket
// here, because those are provisioned in your GCC environment.

import express from 'express';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import formsgSdk from '@opengovsg/formsg-sdk';

const app = express();
const PORT = process.env.PORT || 3000;

// --- S3-compatible object storage (AWS S3 / GCC object store / Supabase Storage) ---
const s3 = new S3Client({
  endpoint: process.env.S3_ENDPOINT,            // e.g. https://<gcc-object-store>
  region: process.env.S3_REGION || 'ap-southeast-1',
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
  },
  forcePathStyle: true, // required by most S3-compatible stores
});
const BUCKET = process.env.S3_BUCKET || 'rectify-documents';

async function putObject(key, body, contentType) {
  await s3.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: body, ContentType: contentType }));
  return key;
}
async function presignGet(key, seconds = 300) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: seconds });
}

// --- middleware ---
app.use(express.json({ limit: '2mb' }));
// TODO: contract-scoped auth middleware — verify the Rectify session (JWT_SECRET),
// load the user's contract scope + role, and reject anything out of scope.
// Admin-only routes (user management) must check role === 'admin' here, server-side.

// --- health ---
app.get('/health', (_req, res) => res.json({ ok: true, service: 'rectify-api' }));

// --- document metadata (Postgres) ---
// TODO: replace with real pg queries against DATABASE_URL.
async function recordDocument(doc) {
  // INSERT INTO documents (contract, category, title, s3_key, source, created_by) ...
  return { ...doc, id: 'doc_' + Date.now() };
}

// --- Ingest path 1: external Google Drive ---
// Frontend uses the Google Picker (OAuth client id + API key) and sends the
// chosen fileId plus a short-lived OAuth access token here.
app.post('/api/drive/import', async (req, res) => {
  try {
    const { fileId, accessToken, fileName, mimeType, contract, category } = req.body || {};
    if (!fileId || !accessToken) return res.status(400).json({ error: 'fileId and accessToken are required' });
    // Download the file from the Google Drive API using the user's OAuth token.
    const driveRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!driveRes.ok) return res.status(502).json({ error: 'Drive download failed', status: driveRes.status });
    const buf = Buffer.from(await driveRes.arrayBuffer());
    const key = `${contract || 'unscoped'}/drive/${fileId}-${fileName || 'file'}`;
    await putObject(key, buf, mimeType || 'application/octet-stream');
    const doc = await recordDocument({ contract, category, title: fileName, s3_key: key, source: 'google-drive' });
    res.json({ ok: true, document: doc });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

// --- Ingest path 2: internal FormSG (WOG) webhook ---
// Create a Storage-mode FormSG form, point its webhook at this URL, and set
// FORMSG_SECRET_KEY to the form's secret key. FormSG posts encrypted submissions;
// we verify the signature and decrypt server-side.
const formsg = formsgSdk({ mode: process.env.FORMSG_MODE || 'production' });
const FORMSG_SECRET_KEY = process.env.FORMSG_SECRET_KEY || '';
// Note: the webhook needs the raw body for signature verification.
app.post('/api/formsg/webhook', express.text({ type: '*/*' }), async (req, res) => {
  try {
    const postUri = `https://${req.get('host')}/api/formsg/webhook`;
    formsg.webhooks.authenticate(req.get('X-FormSG-Signature'), postUri); // throws if invalid
    const parsed = JSON.parse(req.body);
    const submission = formsg.crypto.decrypt(FORMSG_SECRET_KEY, {
      ...parsed.data,
      verifiedContent: parsed.data.verifiedContent,
    });
    if (!submission) return res.status(200).json({ ok: false, reason: 'could not decrypt' });
    // submission.responses => field answers; submission.attachments => files.
    const fields = Object.fromEntries((submission.responses || []).map((r) => [r.question, r.answer]));
    const contract = fields['Contract Number'] || 'unscoped';
    for (const [qid, att] of Object.entries(submission.attachments || {})) {
      const key = `${contract}/formsg/${parsed.data.submissionId}-${att.filename}`;
      await putObject(key, Buffer.from(att.content), 'application/octet-stream');
      await recordDocument({ contract, category: fields['Category'], title: att.filename, s3_key: key, source: 'formsg' });
    }
    res.status(200).json({ ok: true }); // FormSG expects a prompt 200
  } catch (e) {
    res.status(200).json({ ok: false, error: String(e) }); // never 5xx a webhook or FormSG retries forever
  }
});

// --- direct upload (presigned) for the app's own Excel/photo uploads ---
app.post('/api/uploads/presign', async (req, res) => {
  try {
    const { contract, filename, contentType } = req.body || {};
    const key = `${contract || 'unscoped'}/uploads/${Date.now()}-${filename || 'file'}`;
    const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }), { expiresIn: 300 });
    res.json({ uploadUrl: url, key });
  } catch (e) {
    res.status(500).json({ error: String(e) });
  }
});

app.get('/api/documents/:key/url', async (req, res) => {
  try { res.json({ url: await presignGet(req.params.key) }); }
  catch (e) { res.status(500).json({ error: String(e) }); }
});

app.listen(PORT, () => console.log(`Rectify API listening on :${PORT}`));
