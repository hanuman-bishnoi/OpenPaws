const fs = require('fs');
const path = require('path');
const express = require('express');
const Ajv2020 = require('ajv/dist/2020');
const addFormats = require('ajv-formats');
const { MongoClient } = require('mongodb');
const PdfPrinter = require('pdfmake');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGODB_URI = process.env.MONGODB_URI || '';
const MONGODB_DB = process.env.MONGODB_DB || 'openpaws';
const MONGODB_COLLECTION = process.env.MONGODB_COLLECTION || 'evidence_logs';

const DATA_FILE = path.join(__dirname, 'data', 'evidence-log.json');
const SCHEMA_FILE = path.join(__dirname, 'schema', 'evidence.schema.json');

let storageMode = 'file';
let mongoClient = null;
let evidenceCollection = null;

const schema = JSON.parse(fs.readFileSync(SCHEMA_FILE, 'utf8'));
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
const validateSyncPayload = ajv.compile(schema);

function firstExisting(paths) {
  return paths.find((p) => fs.existsSync(p));
}

function resolveFonts() {
  const normal = firstExisting([
    'C:/Windows/Fonts/arial.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/System/Library/Fonts/Supplemental/Arial.ttf'
  ]);

  const bold = firstExisting([
    'C:/Windows/Fonts/arialbd.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
    normal
  ]);

  const italics = firstExisting([
    'C:/Windows/Fonts/ariali.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf',
    '/System/Library/Fonts/Supplemental/Arial Italic.ttf',
    normal
  ]);

  const bolditalics = firstExisting([
    'C:/Windows/Fonts/arialbi.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf',
    '/System/Library/Fonts/Supplemental/Arial Bold Italic.ttf',
    bold,
    italics,
    normal
  ]);

  if (!normal) {
    throw new Error('No usable TTF font found for PDF generation.');
  }

  return {
    EvidenceSans: {
      normal,
      bold,
      italics,
      bolditalics
    }
  };
}

const fonts = resolveFonts();

function readFileLog() {
  try {
    const text = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(text);
  } catch {
    return [];
  }
}

function writeFileLog(entries) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(entries, null, 2), 'utf8');
}

function mergeEntries(existing, investigationId, incomingEntries) {
  const index = new Map(existing.map((entry) => [entry.entryId, entry]));
  for (const entry of incomingEntries) {
    if (!index.has(entry.entryId)) {
      index.set(entry.entryId, {
        ...entry,
        investigationId,
        serverReceivedAt: toIstDateTimeString()
      });
    }
  }

  return Array.from(index.values()).sort((a, b) => {
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
}

async function initStorage() {
  if (!MONGODB_URI) {
    console.log('Storage mode: file (set MONGODB_URI to enable MongoDB).');
    return;
  }

  try {
    mongoClient = new MongoClient(MONGODB_URI);
    await mongoClient.connect();
    const db = mongoClient.db(MONGODB_DB);
    evidenceCollection = db.collection(MONGODB_COLLECTION);
    await evidenceCollection.createIndex({ entryId: 1 }, { unique: true });
    await evidenceCollection.createIndex({ investigationId: 1, createdAt: 1 });
    storageMode = 'mongo';
    console.log(`Storage mode: mongo (${MONGODB_DB}.${MONGODB_COLLECTION}).`);
  } catch (error) {
    console.warn(`MongoDB init failed, falling back to file storage: ${error.message}`);
    storageMode = 'file';
    mongoClient = null;
    evidenceCollection = null;
  }
}

async function saveSyncedEntries(investigationId, incomingEntries) {
  if (storageMode === 'mongo' && evidenceCollection) {
    let inserted = 0;
    for (const entry of incomingEntries) {
      const result = await evidenceCollection.updateOne(
        { entryId: entry.entryId },
        {
          $setOnInsert: {
            ...entry,
            investigationId,
            serverReceivedAt: toIstDateTimeString()
          }
        },
        { upsert: true }
      );
      inserted += result.upsertedCount || 0;
    }

    const totalStored = await evidenceCollection.countDocuments();
    return { inserted, totalStored };
  }

  const existing = readFileLog();
  const beforeCount = existing.length;
  const merged = mergeEntries(existing, investigationId, incomingEntries);
  writeFileLog(merged);
  return { inserted: Math.max(0, merged.length - beforeCount), totalStored: merged.length };
}

async function getInvestigationEntries(investigationId) {
  if (storageMode === 'mongo' && evidenceCollection) {
    return evidenceCollection.find({ investigationId }).sort({ createdAt: 1 }).toArray();
  }

  return readFileLog().filter((item) => item.investigationId === investigationId);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function toIstDateTimeString(date = new Date()) {
  const istOffsetMinutes = 330;
  const ms = date.getTime() + istOffsetMinutes * 60 * 1000;
  const ist = new Date(ms);
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:${pad(ist.getUTCSeconds())}.${pad(ist.getUTCMilliseconds(), 3)}+05:30`;
}

app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/sync', async (req, res) => {
  if (!validateSyncPayload(req.body)) {
    return res.status(400).json({
      ok: false,
      message: 'Invalid sync payload.',
      errors: validateSyncPayload.errors
    });
  }

  try {
    const { investigationId, entries } = req.body;
    const result = await saveSyncedEntries(investigationId, entries);

    return res.json({
      ok: true,
      accepted: entries.length,
      inserted: result.inserted,
      totalStored: result.totalStored,
      investigationId,
      storageMode
    });
  } catch (error) {
    return res.status(500).json({ ok: false, message: `Sync failed: ${error.message}` });
  }
});

app.get('/api/investigations/:investigationId/export.json', async (req, res) => {
  const { investigationId } = req.params;
  try {
    const records = await getInvestigationEntries(investigationId);
    return res.json({ investigationId, count: records.length, records, storageMode });
  } catch (error) {
    return res.status(500).json({ ok: false, message: `Export failed: ${error.message}` });
  }
});

app.get('/api/investigations/:investigationId/media', async (req, res) => {
  const { investigationId } = req.params;
  let records = [];
  try {
    records = await getInvestigationEntries(investigationId);
  } catch (error) {
    return res.status(500).send(`Media fetch failed: ${escapeHtml(error.message)}`);
  }

  const mediaCards = records.flatMap((entry) => {
    const media = Array.isArray(entry.media) ? entry.media : [];
    return media.map((m, idx) => {
      const title = `Entry ${entry.entryId} - ${m.name || `media-${idx + 1}`}`;
      const safeTitle = escapeHtml(title);
      const safeType = escapeHtml(m.type || 'application/octet-stream');

      if (m.dataUrl && m.type && m.type.startsWith('image/')) {
        return `
          <article class="card">
            <h3>${safeTitle}</h3>
            <img src="${m.dataUrl}" alt="${safeTitle}" loading="lazy" />
            <p>${safeType}</p>
          </article>
        `;
      }

      if (m.dataUrl && m.type && m.type.startsWith('video/')) {
        return `
          <article class="card">
            <h3>${safeTitle}</h3>
            <video controls preload="metadata" src="${m.dataUrl}"></video>
            <p>${safeType}</p>
          </article>
        `;
      }

      return `
        <article class="card">
          <h3>${safeTitle}</h3>
          <p>${safeType}</p>
          <p>Preview unavailable for this media type.</p>
        </article>
      `;
    });
  });

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Investigation Media - ${escapeHtml(investigationId)}</title>
    <style>
      body { font-family: Segoe UI, Arial, sans-serif; margin: 0; background: #0f172a; color: #e2e8f0; }
      header { padding: 16px; background: #111827; position: sticky; top: 0; }
      main { display: grid; gap: 12px; padding: 16px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
      .card { background: #1f2937; border-radius: 12px; padding: 12px; }
      h2, h3, p { margin: 0 0 8px; }
      img, video { width: 100%; border-radius: 10px; background: #000; }
      .empty { padding: 20px; }
    </style>
  </head>
  <body>
    <header>
      <h2>Investigation Media</h2>
      <p>ID: ${escapeHtml(investigationId)} | Items: ${mediaCards.length}</p>
    </header>
    <main>
      ${mediaCards.length ? mediaCards.join('') : '<section class="empty">No synced media available for this investigation.</section>'}
    </main>
  </body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

app.get('/api/investigations/:investigationId/logs', async (req, res) => {
  const { investigationId } = req.params;
  let records = [];
  try {
    records = await getInvestigationEntries(investigationId);
  } catch (error) {
    return res.status(500).send(`Logs fetch failed: ${escapeHtml(error.message)}`);
  }

  const logCards = records.map((entry, idx) => {
    const statuteSummary = Array.isArray(entry.statuteHits) && entry.statuteHits.length
      ? entry.statuteHits.map((hit) => `${hit.act} ${hit.section} (${hit.term})`).join('; ')
      : 'None';

    const mediaCount = Array.isArray(entry.media) ? entry.media.length : 0;
    const tags = Array.isArray(entry.tags) && entry.tags.length ? entry.tags.join(', ') : 'None';
    const capturedAt = escapeHtml(entry.createdAt || 'Unknown');

    return `
      <article class="card">
        <h3>#${idx + 1} - ${escapeHtml(entry.entryId || 'unknown-entry')}</h3>
        <p><strong>Captured:</strong> ${capturedAt}</p>
        <p><strong>Severity:</strong> ${escapeHtml(entry.severity ?? 'N/A')} / 5</p>
        <p><strong>GPS:</strong> ${escapeHtml(entry.geo?.latitude ?? 'N/A')}, ${escapeHtml(entry.geo?.longitude ?? 'N/A')} (±${escapeHtml(entry.geo?.accuracyMeters ?? 'N/A')}m)</p>
        <p><strong>Tags:</strong> ${escapeHtml(tags)}</p>
        <p><strong>Statute Hits:</strong> ${escapeHtml(statuteSummary)}</p>
        <p><strong>Media Count:</strong> ${mediaCount}</p>
        <p><strong>SHA-256:</strong> ${escapeHtml(entry.sha256?.entryHash || 'N/A')}</p>
        <p><strong>Note:</strong> ${escapeHtml(entry.note || '')}</p>
      </article>
    `;
  });

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Investigation Logs - ${escapeHtml(investigationId)}</title>
    <style>
      body { font-family: Segoe UI, Arial, sans-serif; margin: 0; background: #0b1320; color: #e2e8f0; }
      header { padding: 16px; background: #111827; position: sticky; top: 0; z-index: 10; }
      header p { margin: 0; color: #cbd5e1; }
      .links { margin-top: 8px; display: flex; gap: 8px; flex-wrap: wrap; }
      .links a { color: #99f6e4; text-decoration: none; border: 1px solid #1f5d57; padding: 6px 10px; border-radius: 999px; }
      main { display: grid; gap: 12px; padding: 16px; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }
      .card { background: #1f2937; border-radius: 12px; padding: 12px; }
      h2, h3, p { margin: 0 0 8px; }
      .empty { padding: 20px; }
    </style>
  </head>
  <body>
    <header>
      <h2>Investigation Logs</h2>
      <p>ID: ${escapeHtml(investigationId)} | Entries: ${records.length}</p>
      <div class="links">
        <a href="/api/investigations/${encodeURIComponent(investigationId)}/media" target="_blank" rel="noopener noreferrer">Open Media</a>
        <a href="/api/investigations/${encodeURIComponent(investigationId)}/report.pdf" target="_blank" rel="noopener noreferrer">Open PDF</a>
        <a href="/api/investigations/${encodeURIComponent(investigationId)}/export.json" target="_blank" rel="noopener noreferrer">Export JSON</a>
      </div>
    </header>
    <main>
      ${logCards.length ? logCards.join('') : '<section class="empty">No synced logs available for this investigation.</section>'}
    </main>
  </body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

app.get('/api/investigations/:investigationId/report.pdf', async (req, res) => {
  const { investigationId } = req.params;
  let records = [];
  try {
    records = await getInvestigationEntries(investigationId);
  } catch (error) {
    return res.status(500).json({ ok: false, message: `Report fetch failed: ${error.message}` });
  }

  if (!records.length) {
    return res.status(404).json({ ok: false, message: 'No evidence found for this investigation.' });
  }

  const printer = new PdfPrinter(fonts);

  const content = [
    { text: 'Field Investigation Evidence Report', style: 'h1' },
    { text: `Investigation ID: ${investigationId}`, style: 'meta' },
    { text: `Generated At: ${toIstDateTimeString()}`, style: 'meta' },
    { text: 'BSA 2023 Section 63 Metadata Included', style: 'meta' },
    { text: '\n' }
  ];

  records.forEach((entry, i) => {
    content.push({ text: `Entry ${i + 1}: ${entry.entryId}`, style: 'h2' });
    content.push({ text: `Captured: ${entry.createdAt}` });
    content.push({ text: `Severity: ${entry.severity} / 5` });
    content.push({ text: `Location: ${entry.geo.latitude}, ${entry.geo.longitude} (accuracy ${entry.geo.accuracyMeters}m)` });
    content.push({ text: `Statute Hits: ${entry.statuteHits.map((hit) => `${hit.act} ${hit.section} (${hit.term})`).join('; ') || 'None'}` });
    content.push({ text: `Entry Hash (SHA-256): ${entry.sha256.entryHash}` });
    content.push({ text: `BSA Device Label: ${entry.bsa.deviceLabel}` });
    content.push({ text: `BSA Device Identifier: ${entry.bsa.imeiOrAltId || 'N/A'}` });
    content.push({ text: `Notes: ${entry.note}`, margin: [0, 0, 0, 8] });

    if (Array.isArray(entry.media) && entry.media.length) {
      content.push({ text: 'Media Evidence:', style: 'h3', margin: [0, 8, 0, 10] });
      
      // Build media gallery with wrapping layout
      const mediaContent = [];
      
      entry.media.forEach((m, idx) => {
        const sizeKb = Math.round(m.size / 1024);
        const mediaLabel = `${m.name}\n${m.type} | ${sizeKb} KB`;
        
        if (m.type && m.type.startsWith('image/') && m.dataUrl) {
          mediaContent.push({
            columns: [
              {
                width: 'auto',
                stack: [
                  { image: m.dataUrl, width: 110, height: 110, fit: 'inside' },
                  { text: mediaLabel, fontSize: 7, margin: [0, 6, 0, 0], color: '#374151', alignment: 'left' }
                ],
                margin: [0, 0, 12, 0]
              }
            ]
          });
        } else if (m.type && m.type.startsWith('video/')) {
          mediaContent.push({
            columns: [
              {
                width: 'auto',
                stack: [
                  { text: '▶ VIDEO', fontSize: 12, alignment: 'center', bold: true, color: '#ffffff', fillColor: '#374151', width: 110, height: 110 },
                  { text: mediaLabel, fontSize: 7, margin: [0, 6, 0, 0], color: '#374151', alignment: 'left' }
                ],
                margin: [0, 0, 12, 0]
              }
            ]
          });
        } else {
          mediaContent.push({
            columns: [
              {
                width: 'auto',
                stack: [
                  { text: '📎', fontSize: 32, alignment: 'center', width: 110, height: 110 },
                  { text: mediaLabel, fontSize: 7, margin: [0, 6, 0, 0], color: '#374151', alignment: 'left' }
                ],
                margin: [0, 0, 12, 0]
              }
            ]
          });
        }
      });
      
      content.push({
        columns: [
          {
            stack: mediaContent,
            width: '*'
          }
        ]
      });
      
      content.push({ text: ' ', margin: [0, 8, 0, 0] });
    }

    // Entry separator spacing
    content.push({ text: '\n', margin: [0, 8, 0, 8] });
  });

  const docDefinition = {
    defaultStyle: { font: 'EvidenceSans' },
    content,
    styles: {
      h1: { fontSize: 18, bold: true, margin: [0, 0, 0, 8] },
      h2: { fontSize: 13, bold: true, margin: [0, 10, 0, 4] },
      h3: { fontSize: 11, bold: true, margin: [0, 8, 0, 6], color: '#1f2937' },
      meta: { fontSize: 10, color: '#374151' }
    }
  };

  const pdfDoc = printer.createPdfKitDocument(docDefinition);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${investigationId}-report.pdf"`);
  pdfDoc.pipe(res);
  pdfDoc.end();
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

async function startServer() {
  await initStorage();
  app.listen(PORT, () => {
    console.log(`OpenPaws Field Logger running at http://localhost:${PORT}`);
  });
}

startServer().catch((error) => {
  console.error(`Server startup failed: ${error.message}`);
  process.exit(1);
});
