const DB_NAME = 'openpaws-db';
const DB_VERSION = 1;
const STORE_ENTRIES = 'entries';

const KEYWORDS = [
  { term: 'kicking', act: 'PCA Act 1960', section: '11(1)(a)', baseSeverity: 4 },
  { term: 'beating', act: 'PCA Act 1960', section: '11(1)(a)', baseSeverity: 4 },
  { term: 'torturing', act: 'PCA Act 1960', section: '11(1)(a)', baseSeverity: 5 },
  { term: 'starvation', act: 'PCA Act 1960', section: '11(1)(h)', baseSeverity: 4 },
  { term: 'thirst', act: 'PCA Act 1960', section: '11(1)(h)', baseSeverity: 3 },
  { term: 'confined', act: 'PCA Act 1960', section: '11(1)(i)', baseSeverity: 3 },
  { term: 'mutilation', act: 'PCA Act 1960', section: '11(1)(j)', baseSeverity: 5 },
  { term: 'disease', act: 'PCA Act 1960', section: '11(1)(k)', baseSeverity: 3 },
  { term: 'phooka', act: 'PCA Act 1960', section: '12', baseSeverity: 5 },
  { term: 'fighting', act: 'PCA Act 1960', section: '11(1)(m)', baseSeverity: 4 },
  { term: 'pregnant', act: 'Slaughter House Rules 2001', section: '3(2)', baseSeverity: 5 },
  { term: 'under three months', act: 'Slaughter House Rules 2001', section: '3(2)', baseSeverity: 5 },
  { term: 'uncertified', act: 'Slaughter House Rules 2001', section: '3(2)', baseSeverity: 5 },
  { term: 'cow', act: 'Maharashtra Act 1976', section: 'Section 5', baseSeverity: 5 },
  { term: 'bull', act: 'Maharashtra Act 1976', section: 'Section 5A', baseSeverity: 5 },
  { term: 'bullock', act: 'Maharashtra Act 1976', section: 'Section 5A', baseSeverity: 5 },
  { term: 'transport', act: 'Maharashtra Act 1976', section: 'Section 5D', baseSeverity: 4 },
  { term: 'export', act: 'Maharashtra Act 1976', section: 'Section 5D', baseSeverity: 4 }
];

const QUICK_CHIPS = [
  'Lack of Water',
  'Improper Stunning',
  'Severe Overcrowding',
  'Injured Animal',
  'No Veterinary Doctor',
  'Pregnant Animal',
  'Uncertified Slaughter'
];

const fuse = new Fuse(KEYWORDS, {
  includeScore: true,
  threshold: 0.34,
  ignoreLocation: true,
  keys: ['term']
});

const state = {
  mediaFiles: [],
  geo: null,
  flags: [],
  severity: 1
};

const els = {
  investigationId: document.getElementById('investigationId'),
  noteInput: document.getElementById('noteInput'),
  mediaInput: document.getElementById('mediaInput'),
  mediaList: document.getElementById('mediaList'),
  quickChips: document.getElementById('quickChips'),
  severityBadge: document.getElementById('severityBadge'),
  gpsBadge: document.getElementById('gpsBadge'),
  flagsList: document.getElementById('flagsList'),
  queueCount: document.getElementById('queueCount'),
  networkStatus: document.getElementById('networkStatus'),
  fabSave: document.getElementById('fabSave'),
  syncBtn: document.getElementById('syncBtn'),
  logsBtn: document.getElementById('logsBtn'),
  exportBtn: document.getElementById('exportBtn'),
  reportBtn: document.getElementById('reportBtn')
};

function updateNetworkStatus() {
  els.networkStatus.textContent = navigator.onLine ? 'Online' : 'Offline';
}

function createUuid() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }

  if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  // Last-resort fallback for very old browsers.
  return `id-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

function toIstDateTimeString(date = new Date()) {
  const istOffsetMinutes = 330;
  const ms = date.getTime() + istOffsetMinutes * 60 * 1000;
  const ist = new Date(ms);
  const pad = (n, l = 2) => String(n).padStart(l, '0');
  return `${ist.getUTCFullYear()}-${pad(ist.getUTCMonth() + 1)}-${pad(ist.getUTCDate())}T${pad(ist.getUTCHours())}:${pad(ist.getUTCMinutes())}:${pad(ist.getUTCSeconds())}.${pad(ist.getUTCMilliseconds(), 3)}+05:30`;
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_ENTRIES)) {
        const store = db.createObjectStore(STORE_ENTRIES, { keyPath: 'entryId' });
        store.createIndex('bySynced', 'synced');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(entry) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENTRIES, 'readwrite');
    tx.objectStore(STORE_ENTRIES).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function dbAll() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENTRIES, 'readonly');
    const req = tx.objectStore(STORE_ENTRIES).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbMarkSynced(entryId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_ENTRIES, 'readwrite');
    const store = tx.objectStore(STORE_ENTRIES);
    const getReq = store.get(entryId);
    getReq.onsuccess = () => {
      const item = getReq.result;
      if (item) {
        item.synced = true;
        store.put(item);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Text(text) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return toHex(hash);
}

async function sha256File(file) {
  const ab = await file.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', ab);
  return toHex(hash);
}

function toBase64(buffer) {
  let bin = '';
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.byteLength; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(base64) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

async function getOrCreateAesKey() {
  const keyB64 = localStorage.getItem('openpaws_aes_key');
  if (keyB64) {
    return crypto.subtle.importKey('raw', fromBase64(keyB64), 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const raw = await crypto.subtle.exportKey('raw', key);
  localStorage.setItem('openpaws_aes_key', toBase64(raw));
  return key;
}

async function encryptPayload(payloadObject) {
  const key = await getOrCreateAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(payloadObject));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return { iv: toBase64(iv), cipherText: toBase64(cipher) };
}

async function decryptPayload(encrypted) {
  const key = await getOrCreateAesKey();
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(encrypted.iv) },
    key,
    fromBase64(encrypted.cipherText)
  );
  return JSON.parse(new TextDecoder().decode(plainBuffer));
}

function renderQuickChips() {
  els.quickChips.innerHTML = '';
  QUICK_CHIPS.forEach((chip) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.textContent = chip;
    btn.addEventListener('click', () => {
      const v = els.noteInput.value.trim();
      els.noteInput.value = v ? `${v}; ${chip}` : chip;
      reanalyzeNote();
    });
    els.quickChips.appendChild(btn);
  });
}

function deriveSeverity(flags) {
  if (!flags.length) {
    return 1;
  }
  const maxBase = Math.max(...flags.map((f) => f.baseSeverity));
  return Math.min(5, maxBase);
}

function reanalyzeNote() {
  const text = els.noteInput.value.trim();
  const words = text.split(/\s+/).filter(Boolean);
  const hits = [];

  words.forEach((word) => {
    const matches = fuse.search(word, { limit: 2 });
    matches.forEach((m) => {
      if ((m.score ?? 1) <= 0.34) {
        hits.push({ ...m.item, score: Number((1 - (m.score ?? 0)).toFixed(2)) });
      }
    });
  });

  const unique = Array.from(new Map(hits.map((h) => [`${h.act}|${h.section}|${h.term}`, h])).values());
  state.flags = unique;
  state.severity = deriveSeverity(unique);

  els.flagsList.innerHTML = '';
  if (!unique.length) {
    const li = document.createElement('li');
    li.textContent = 'No high-confidence statutory terms detected yet.';
    els.flagsList.appendChild(li);
  } else {
    unique.forEach((hit) => {
      const li = document.createElement('li');
      li.textContent = `${hit.term} -> ${hit.act} ${hit.section} (score ${hit.score})`;
      els.flagsList.appendChild(li);
    });
  }

  els.severityBadge.textContent = `Severity: ${state.severity}`;
}

async function getLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy
        });
      },
      () => resolve(null),
      {
        enableHighAccuracy: false,
        maximumAge: 30_000,
        timeout: 7_000
      }
    );
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function compressMediaInWorker(files) {
  const worker = new Worker('/image-worker.js');
  let idCounter = 0;

  const queue = files.map(
    (file) =>
      new Promise((resolve) => {
        const id = `w-${++idCounter}`;
        const handler = (event) => {
          const msg = event.data;
          if (msg.id !== id) {
            return;
          }

          worker.removeEventListener('message', handler);
          resolve(msg.ok && msg.file ? msg.file : file);
        };

        worker.addEventListener('message', handler);
        worker.postMessage({ id, file });
      })
  );

  const out = await Promise.all(queue);
  worker.terminate();
  return out;
}

function renderMediaList() {
  els.mediaList.innerHTML = '';
  state.mediaFiles.forEach((file) => {
    const row = document.createElement('div');
    row.className = 'media-item';
    row.textContent = `${file.name} (${file.type || 'unknown'}, ${Math.round(file.size / 1024)} KB)`;
    els.mediaList.appendChild(row);
  });
}

async function updateQueueCount() {
  const all = await dbAll();
  const pending = all.filter((entry) => !entry.synced).length;
  els.queueCount.textContent = `${pending} unsynced entries`;
}

async function saveEntry() {
  const investigationId = els.investigationId.value.trim() || 'UNASSIGNED-INVESTIGATION';
  const note = els.noteInput.value.trim();

  if (!note) {
    alert('Observation note is required.');
    return;
  }

  state.geo = await getLocation();
  els.gpsBadge.textContent = state.geo
    ? `GPS ±${Math.round(state.geo.accuracyMeters)}m`
    : 'GPS unavailable';

  const mediaHashes = [];
  const media = [];

  for (const file of state.mediaFiles) {
    const hash = await sha256File(file);
    mediaHashes.push({ name: file.name, hash });
    media.push({
      name: file.name,
      type: file.type,
      size: file.size,
      dataUrl: await readFileAsDataUrl(file)
    });
  }

  const createdAt = toIstDateTimeString();
  const entryId = createUuid();

  const canonicalPayload = {
    entryId,
    createdAt,
    note,
    severity: state.severity,
    tags: QUICK_CHIPS.filter((chip) => note.toLowerCase().includes(chip.toLowerCase())),
    statuteHits: state.flags.map((f) => ({ term: f.term, act: f.act, section: f.section, score: f.score })),
    geo:
      state.geo ||
      {
        latitude: 0,
        longitude: 0,
        accuracyMeters: 9999
      },
    media,
    bsa: {
      algorithm: 'SHA-256',
      capturedAt: createdAt,
      deviceLabel: navigator.userAgent,
      imeiOrAltId: localStorage.getItem('openpaws_device_id') || 'UNAVAILABLE'
    }
  };

  canonicalPayload.sha256 = {
    entryHash: await sha256Text(JSON.stringify(canonicalPayload)),
    mediaHashes
  };

  const encrypted = await encryptPayload(canonicalPayload);

  await dbPut({
    entryId,
    investigationId,
    createdAt,
    severity: state.severity,
    synced: false,
    encrypted
  });

  els.noteInput.value = '';
  state.mediaFiles = [];
  renderMediaList();
  reanalyzeNote();
  await updateQueueCount();

  if ('serviceWorker' in navigator && 'SyncManager' in window) {
    const reg = await navigator.serviceWorker.ready;
    await reg.sync.register('sync-evidence-log');
  }

  alert('Entry saved offline with AES-GCM encryption and SHA-256 hash.');
}

async function syncNow() {
  if (!navigator.onLine) {
    alert('Offline: sync will resume automatically when online.');
    return;
  }

  const investigationId = els.investigationId.value.trim() || 'UNASSIGNED-INVESTIGATION';
  const all = await dbAll();
  const pending = all.filter((e) => !e.synced);

  if (!pending.length) {
    alert('No pending entries.');
    return;
  }

  const entries = [];
  for (const item of pending) {
    const payload = await decryptPayload(item.encrypted);
    entries.push(payload);
  }

  const response = await fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ investigationId, entries })
  });

  if (!response.ok) {
    const errorText = await response.text();
    alert(`Sync failed: ${errorText}`);
    return;
  }

  for (const item of pending) {
    await dbMarkSynced(item.entryId);
  }

  await updateQueueCount();
  alert(`Synced ${pending.length} entries.`);
}

function exportJson() {
  const investigationId = els.investigationId.value.trim() || 'UNASSIGNED-INVESTIGATION';
  window.open(`/api/investigations/${encodeURIComponent(investigationId)}/export.json`, '_blank');
}

function openLogs() {
  const investigationId = els.investigationId.value.trim() || 'UNASSIGNED-INVESTIGATION';
  window.open(`/api/investigations/${encodeURIComponent(investigationId)}/logs`, '_blank');
}

function openPdf() {
  const investigationId = els.investigationId.value.trim() || 'UNASSIGNED-INVESTIGATION';
  window.open(`/api/investigations/${encodeURIComponent(investigationId)}/report.pdf`, '_blank');
}

async function init() {
  updateNetworkStatus();
  renderQuickChips();
  reanalyzeNote();
  await updateQueueCount();

  els.noteInput.addEventListener('input', reanalyzeNote);

  els.mediaInput.addEventListener('change', async (event) => {
    const selected = Array.from(event.target.files || []);
    state.mediaFiles = await compressMediaInWorker(selected);
    renderMediaList();
  });

  els.fabSave.addEventListener('click', saveEntry);
  els.syncBtn.addEventListener('click', syncNow);
  if (els.logsBtn) {
    els.logsBtn.addEventListener('click', openLogs);
  }
  if (els.exportBtn) {
    els.exportBtn.addEventListener('click', exportJson);
  }
  if (els.reportBtn) {
    els.reportBtn.addEventListener('click', openPdf);
  }

  window.addEventListener('online', async () => {
    updateNetworkStatus();
    await syncNow();
  });

  window.addEventListener('offline', updateNetworkStatus);

  if ('serviceWorker' in navigator) {
    await navigator.serviceWorker.register('/sw.js');
    navigator.serviceWorker.addEventListener('message', async (event) => {
      if (event.data && event.data.type === 'TRIGGER_SYNC') {
        await syncNow();
      }
    });
  }

  if (!localStorage.getItem('openpaws_device_id')) {
    localStorage.setItem('openpaws_device_id', createUuid());
  }
}

init().catch((error) => {
  console.error(error);
  alert(`Initialization failed: ${error}`);
});
