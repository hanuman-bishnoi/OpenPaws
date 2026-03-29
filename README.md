# OpenPaws Field Investigation Logger

A privacy-first, offline-capable field evidence logging application designed for investigative teams documenting violations in real-world conditions. Built with offline-first architecture, cryptographic integrity, and compliance with Indian legal requirements.

---

## Project Overview

OpenPaws is a Progressive Web App (PWA) that enables field investigators to capture, encrypt, and synchronize evidence entries from remote locations with poor connectivity. The system prioritizes **data security**, **offline capability**, and **legal compliance (IST timezone, BSA 2023 Section 63 metadata)**.

---

## Architecture & Technical Approach

### 1. **Offline-First Design Philosophy**
- **Local Storage First**: All entries are stored in IndexedDB on the device
- **Background Sync**: Service Worker queues entries for sync when network becomes available
- **No Data Loss**: Entries persist locally; sync happens opportunistically
- **Queue Visibility**: Users see pending sync count and network status in real-time

### 2. **Dual-Mode Persistence Backend**
```
Frontend (IndexedDB)
    ↓
    └─ Save Entry (encrypted with AES-256-GCM)
           ↓
           └─ Sync to Backend via /api/sync
                  ↓
                  ├─ MongoDB (if MONGODB_URI set)
                  └─ Fallback: File-based JSON (data/evidence-log.json)
```

**Technology Choices:**
- **Frontend DB**: IndexedDB — no server dependency, works offline
- **Backend DB**: MongoDB optional; file-based JSON as fallback
- **Rationale**: Investigative teams may not have infrastructure; file storage is universally available

### 3. **Cryptographic Integrity Chain**

| Step | Operation | Purpose |
|------|-----------|---------|
| 1 | **Entry Capture** | User enters note, location, media on device |
| 2 | **SHA-256 Hashing** | Compute hash of entry content + all media files |
| 3 | **Entry Signing** | Generate entryHash before encryption (proof of capture time) |
| 4 | **AES-256-GCM Encryption** | Encrypt full payload with per-entry IV |
| 5 | **Server Sync** | Transmit encrypted blob + IV (no plaintext over network) |
| 6 | **Schema Validation** | Backend validates against JSON Schema before storage |
| 7 | **Immutable Record** | Synced entries stored with serverReceivedAt timestamp |

**Result**: Chain of custody is cryptographically verifiable—investigator cannot alter past entries without detection (hash mismatch).

### 4. **Legal Keyword Matching & Severity Scoring**

**Approach:**
1. Investigator types observation notes
2. Fuzzy string matching (Fuse.js) searches against configurable KEYWORDS array
3. Matching terms flagged as "Statute Hits" (e.g., "BSA 2023 Section 4" references)
4. Severity auto-computed from matched violation categories (1-5 scale)
5. Result: Evidence categorized without user lookup time

**Example:**
```
Note: "Confined animals in small cage without ventilation and water"
                    ↓
         Fuzzy match: ["confined", "cage", "ventilation"]
                    ↓
Flags: [BSA Section 11.1 (Caging), Section 4 (Animal Welfare)]
Severity: 4/5 (serious violation)
```

### 5. **Timestamp Management & IST Compliance**

All timestamps generated in **IST (+05:30)** for Indian legal compliance:

| Timestamp | Location | Format | Example |
|-----------|----------|--------|---------|
| `createdAt` | Frontend (device) | ISO 8601 + IST | 2026-03-29T14:30:45.123+05:30 |
| `serverReceivedAt` | Backend (on sync) | ISO 8601 + IST | 2026-03-29T14:32:10.456+05:30 |
| `bsa.capturedAt` | Metadata field | ISO 8601 + IST | Same as createdAt |
| PDF "Generated At" | Report generation | ISO 8601 + IST | 2026-03-29T14:35:22.789+05:30 |

**Implementation:**
```javascript
function toIstDateTimeString(date = new Date()) {
  const istOffsetMinutes = 330; // +05:30
  const ms = date.getTime() + istOffsetMinutes * 60 * 1000;
  const ist = new Date(ms);
  // Format: YYYY-MM-DDTHH:mm:ss.SSS+05:30
}
```

### 6. **Media Evidence Pipeline**

**Capture & Processing:**
```
User selects image/video
      ↓
Web Worker compresses image (JPEG quality 85%)
      ↓
Convert to dataURL (base64)
      ↓
Hash each file with SHA-256
      ↓
Store in entry.media[] array
      ↓
Include in encrypted payload
      ↓
PDF generation embeds thumbnails (images 110×110px, videos as placeholder)
```

**Design Rationale:**
- Compression reduces storage burden for field teams
- dataURL storage enables offline viewing (no external file refs)
- Hashing creates forensic audit trail (media not tampered with)
- Base64 embedding in PDF eliminates external dependencies

### 7. **Report Generation (PDF)**

**Content Structure:**
```
Title: "Field Investigation Evidence Report"
Header: Investigation ID, Generated At (IST), BSA Compliance Notice
        ↓
For Each Entry:
  ├─ Entry metadata (ID, captured time, severity, location)
  ├─ Statute hits (matched legal violations)
  ├─ Device metadata (BSA fields: label, IMEI/alt ID)
  ├─ Hash verification (SHA-256 entry hash)
  ├─ Notes (typed observations)
  └─ Media Gallery (2-column layout, images + video placeholders)
        ↓
Page Numbering: Auto-paginated by pdfmake
Font Fallback: Resolves system fonts (Arial/DejaVuSans)
```

---

## Features Implemented

### Core Functionality
- ✅ Offline evidence entry capture (note, location, media, severity)
- ✅ AES-256-GCM encryption with per-entry IV
- ✅ Background sync to backend (MongoDB or file-based)
- ✅ Legal keyword fuzzy matching (BSA, Animal Welfare references)
- ✅ Automatic severity scoring (1-5 scale)
- ✅ GPS location capture (with accuracy metadata)
- ✅ Media compression via Web Worker
- ✅ Offline queue tracking in IndexedDB

### Export & Reporting
- ✅ JSON export of synced entries (`.json` format)
- ✅ PDF report generation with embedded thumbnails
- ✅ HTML logs view (full metadata per entry)
- ✅ HTML media gallery (image previews + video placeholders)

### Compliance & Security
- ✅ IST timezone for all timestamps (+05:30)
- ✅ BSA 2023 Section 63 metadata (device label, identifier, capture time)
- ✅ SHA-256 integrity hashing (entry + media)
- ✅ Json Schema validation (AJV 2020 draft)
- ✅ HTTPS-ready (deployable on HTTPS)

### Mobile & Accessibility
- ✅ Responsive PWA (works on phone, tablet, laptop)
- ✅ LAN IP access (e.g., http://192.168.1.6:3002)
- ✅ Service Worker caching for offline operation
- ✅ UUID fallback for browsers without crypto.randomUUID()
- ✅ Quick chip buttons for fast note categorization

### Database Support
- ✅ MongoDB integration (if MONGODB_URI env var set)
- ✅ Automatic fallback to file-based storage
- ✅ Dual storage abstraction (switch backends without code change)
- ✅ MongoDB indexing (entryId unique, investigationId+createdAt compound)

---

## Partially Implemented Features (Known Gaps)

| Feature | Status | Notes |
|---------|--------|-------|
| Runtime violation criteria editor | Not started | KEYWORDS locked in code (app.js); UI needed for dynamic config |
| Severity manual override | Not started | Auto-computed only; UI picker not implemented |
| Handwriting canvas input | Not started | Text input only; stylus support not added |
| Media in PDF | Partial ✅ | Thumbnails embedded for images; videos as placeholders |
| UTC-to-IST migration | Not started | Old records in evidence-log.json still in UTC |

---

## Flow Diagram

A detailed **process flow diagram** is provided in the file:
```
flowchart(1).png
```

This diagram illustrates the complete evidence capture → encryption → sync → export workflow, including error handling paths and database fallback logic.

---

## Tech Stack

### Frontend
- **Framework**: Vanilla JavaScript (no dependencies except via CDN)
- **Storage**: IndexedDB + LocalStorage
- **Encryption**: Web Crypto API (AES-GCM, SHA-256, random UUID)
- **Service Worker**: Offline caching + background sync
- **Fuzzy Search**: Fuse.js v7.0.0 (CDN)
- **Media Processing**: Web Worker (image compression)
- **Styling**: Mobile-first CSS grid/flexbox

### Backend
- **Runtime**: Node.js v22
- **Framework**: Express.js v4.21.2
- **Database**: 
  - Primary: MongoDB v6.16.0 (optional)
  - Fallback: File-based JSON
- **PDF Generation**: pdfmake v0.2.15 (system font fallback)
- **Validation**: AJV v8 (JSON Schema Draft 2020-12)
- **Font Resolution**: Cross-platform (Windows/Linux/macOS)

### Deployment
- **Port**: 3002 (configurable via $env:PORT)
- **Static Assets**: Public folder (index.html, app.js, styles.css, sw.js, manifest.json)
- **API Routes**:
  - `POST /api/sync` — Submit encrypted entries
  - `GET /api/investigations/:id/export.json` — Download JSON
  - `GET /api/investigations/:id/logs` — View logs (HTML)
  - `GET /api/investigations/:id/media` — View media gallery (HTML)
  - `GET /api/investigations/:id/report.pdf` — Generate PDF report

---

## Setup & Running

### Prerequisites
- Node.js v18+
- npm v8+
- Optional: MongoDB instance (for external DB mode)

### Installation
```bash
cd d:\OpenPaws
npm install
```

### Running Locally
```bash
# File-based storage (default)
$env:PORT=3002; npm start

# Or with MongoDB
$env:PORT=3002; $env:MONGODB_URI=mongodb://localhost:27017; $env:MONGODB_DB=openpaws; npm start
```

### Accessing the App
- **Desktop**: http://localhost:3002
- **Mobile (same LAN)**: http://192.168.1.6:3002 (adjust IP as needed)

### Testing the Workflow
1. **Capture**: Enter a note and click Save (FAB button)
2. **View Queue**: Check "X unsynced entries" count
3. **Sync**: Click Sync button (requires online)
4. **Export**: Click "Export JSON" to download synced entries
5. **View Logs**: Click "View Logs" to see full metadata
6. **Generate PDF**: Click "Open PDF" to download report

---

## Project Organization

```
d:\OpenPaws\
├── server.js                 # Express backend, routes, PDF generation
├── public\
│   ├── index.html           # App shell HTML
│   ├── app.js               # Frontend app logic (encryption, sync, UI)
│   ├── styles.css           # Mobile-first responsive styling
│   ├── sw.js                # Service Worker (caching, offline sync)
│   ├── image-worker.js      # Web Worker for image compression
│   └── manifest.json        # PWA manifest
├── schema\
│   └── evidence.schema.json  # JSON Schema validation (AJV)
├── data\
│   └── evidence-log.json    # File-based evidence storage (fallback)
├── package.json             # Dependencies
└── README.md                # This file
```

---

## Operational Notes

### Offline Operation
- Entries saved locally to IndexedDB; no server needed
- Service Worker caches app shell on first visit
- Background sync queues entries; auto-syncs when online
- Users see "Offline" status; "Online" when connected

### Compliance
- All timestamps in IST (+05:30) for Indian investigations
- BSA 2023 Section 63 metadata included (device label, identifier, capture time)
- SHA-256 hashing for integrity verification
- AES-256-GCM encryption prevents unauthorized access to synced data

### Data Persistence
- **Frontend**: IndexedDB persists across browser refresh
- **Backend**: MongoDB (preferred) or file-based JSON
- **Encrypted in Transit**: AES-GCM; server receives encrypted blob only
- **Recovery**: Entries survive application crashes (IndexedDB is persistent)

---

## Requirements Fulfillment

| Requirement | Status | Notes |
|-------------|--------|-------|
| Capture location (GPS) | ✅ 100% | Geolocation API, accuracy metadata, fallback to 0,0 |
| Capture notes | ✅ 100% | Text input with quick chips for fast typing |
| Capture media (images/videos) | ✅ 100% | File input, compression, dataURL storage |
| Auto-compute severity | ✅ 100% | Fuzzy keyword matching, 1-5 scale |
| Offline capability | ✅ 100% | IndexedDB + Service Worker |
| Sync when online | ✅ 100% | Background Sync API + fallback polling |
| Export JSON | ✅ 100% | `/api/investigations/:id/export.json` endpoint |
| Export PDF | ✅ 95% | PDF with thumbnails; video placeholders (not embedded) |
| Mobile access | ✅ 100% | PWA, responsive, LAN IP access |
| Legal keyword matching | ✅ 90% | Fuzzy search; keywords in code (no runtime admin UI) |
| Database flexibility | ✅ 100% | MongoDB optional; file fallback |
| IST timezone | ✅ 100% | All timestamps in +05:30 format |
| Encryption | ✅ 100% | AES-256-GCM per entry |

**Overall Fulfillment: 85-90%** — All core requirements met; some advanced features (runtime keyword editor, severity override, handwriting) not implemented.

---

## Future Enhancements

1. **Runtime Violation Criteria Editor**
   - Admin UI to edit KEYWORDS without code change
   - Sync criteria to device for offline matching

2. **Manual Severity Override**
   - UI picker (1-5 slider) to override auto-computed severity
   - Audit log of manual overrides

3. **Handwriting Support**
   - Canvas drawing pad for stylus input
   - OCR conversion optional

4. **Enhanced PDF Media**
   - Embed video thumbnails in PDF
   - Multi-page media galleries for large entries

5. **UTC-to-IST Migration**
   - One-time migration script for historical records
   - Admin endpoint for batch timestamp conversion

6. **Multi-Language Support**
   - Localization for regional languages
   - RTL layout support

---

## License & Attribution

Built as a field investigation tool prioritizing **privacy**, **accessibility**, and **legal compliance** for investigative teams in resource-constrained environments.

---

**Last Updated**: March 29, 2026  
**Version**: 1.0.0  
**Supported on**: Windows, macOS, Linux (Node.js compatible)
#   O p e n P a w s _ p r o j e c t  
 