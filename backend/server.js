require('dotenv').config();

const express = require('express');
const cors = require('cors');
const https = require('https');
const cron = require('node-cron');
const { google } = require('googleapis');
const { randomUUID } = require('crypto');

const PORT = process.env.PORT || 8787;
const API_KEY = process.env.API_KEY || '';
const SPREADSHEET_ID = process.env.SPREADSHEET_ID || '1UdeU5t9OEnp_Ez2iQLIS_kxjnpV7YyyEIQ45ElRfyzI';
const SHEET_NAME = process.env.SHEET_NAME || 'Transaksi';
const TZ = process.env.TIMEZONE || 'Asia/Makassar';
const PRODUCT_SHEET_NAME = process.env.PRODUCT_SHEET_NAME || 'Dashboard';
const PRODUCT_RANGE = process.env.PRODUCT_RANGE || 'auto';
const PRODUCT_HEADER = process.env.PRODUCT_HEADER || 'Produk';
const PRODUCT_HEADER_SCAN_RANGE = process.env.PRODUCT_HEADER_SCAN_RANGE || 'A1:Z80';
const MASTER_SHEET_NAME = process.env.MASTER_SHEET_NAME || 'Master';
const MASTER_HEADER_SCAN_RANGE = process.env.MASTER_HEADER_SCAN_RANGE || 'A1:Z200';
const MASTER_PRODUCT_HEADER = process.env.MASTER_PRODUCT_HEADER || 'Daftar Produk';
const MASTER_PRICE_ASLI_HEADER = process.env.MASTER_PRICE_ASLI_HEADER || 'Harga Asli';
const MASTER_PRICE_JUAL_HEADER = process.env.MASTER_PRICE_JUAL_HEADER || 'Harga Jual';
const MASTER_RESELLER_HEADER = process.env.MASTER_RESELLER_HEADER || 'Daftar Reseller';
const HEADER_SCAN_RANGE = process.env.HEADER_SCAN_RANGE || 'A1:Z200';
const HEADER_ROW_NUMBER = Number(process.env.HEADER_ROW_NUMBER || 0);
const DEFAULT_ALLOWED_ORIGINS = 'http://localhost:5173';

const FCM_ENABLED = process.env.FCM_ENABLED !== undefined
  ? parseBoolean(process.env.FCM_ENABLED)
  : !!process.env.FCM_PROJECT_ID;
const FCM_NOTIFY_ON_CREATE = parseBoolean(process.env.FCM_NOTIFY_ON_CREATE || '1');
const FCM_NOTIFY_ON_EXPIRED = parseBoolean(process.env.FCM_NOTIFY_ON_EXPIRED || '1');
const FCM_NOTIFY_INTERVAL_MINUTES = Number(process.env.FCM_NOTIFY_INTERVAL_MINUTES || 30);
const FCM_DRY_RUN = parseBoolean(process.env.FCM_DRY_RUN || '');
const FCM_PROJECT_ID = process.env.FCM_PROJECT_ID || '';
const FCM_TOPIC = process.env.FCM_TOPIC || '';
const FCM_CRON_SCHEDULE = process.env.FCM_CRON_SCHEDULE || '* * * * *';

const COLS = {
  id: 'ID',
  tanggal: 'Tanggal',
  namaProduk: 'Nama Produk',
  hargaAsli: 'Harga Asli',
  hargaJual: 'Harga Jual',
  reseller: 'Reseller',
  namaKonsumen: 'Nama Konsumen',
  email: 'Email',
  kodeUnik: 'Kode Unik',
  tanggalExpired: 'Tanggal Expired',
  profit: 'Selisih (Profit)',
  ackStatus: 'Ack Status',
  ackBy: 'Ack By',
  ackAt: 'Ack At',
  lastNotifiedAt: 'Last Notified At',
  notifyCount: 'Notify Count'
};

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.text({ type: 'text/plain', limit: '1mb' }));

app.use((req, res, next) => {
  if (typeof req.body === 'string') {
    const trimmed = req.body.trim();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      try {
        req.body = JSON.parse(trimmed);
      } catch (err) {
        console.warn('Invalid JSON body:', err.message || err);
      }
    }
  }
  next();
});

const allowedOrigins = (process.env.ALLOWED_ORIGINS || DEFAULT_ALLOWED_ORIGINS)
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);

app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, allowedOrigins[0] || true);
    if (allowedOrigins.includes('*')) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error('CORS not allowed'), false);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-API-KEY']
}));

app.use('/api', (req, res, next) => {
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  const apiKey = req.get('X-API-KEY') || req.query.apiKey || req.query.api_key || req.query.key;
  if (!API_KEY || apiKey !== API_KEY) {
    return res.status(401).json({ success: false, status: 401, error: 'Unauthorized' });
  }
  return next();
});

app.all('/api', async (req, res) => {
  const action = String(req.query.action || '').toLowerCase();
  try {
  if (action === 'list') {
      const data = await listRecords(req.query);
      return res.json({ success: true, data });
    }
    if (action === 'meta') {
      const data = await getMeta();
      return res.json({ success: true, data });
    }
    if (action === 'get') {
      const data = await getRecord(req.query);
      return res.json({ success: true, data });
    }
    if (action === 'create') {
      const data = await createRecord(req.body);
      return res.json({ success: true, data });
    }
    if (action === 'update') {
      const data = await updateRecord(req.body);
      return res.json({ success: true, data });
    }
    if (action === 'delete') {
      const data = await deleteRecord(req.body, req.query);
      return res.json({ success: true, data });
    }
    if (action === 'ack') {
      const data = await ackRecord(req.body, req.query);
      return res.json({ success: true, data });
    }
    if (action === 'generatecodes' || action === 'gencode' || action === 'genkode') {
      const force = String(req.query.force || '').toLowerCase() === '1' || String(req.query.force || '').toLowerCase() === 'true';
      const data = await generateCodes({ force });
      return res.json({ success: true, data });
    }
    if (action === 'notifynow' || action === 'notify-now' || action === 'notify') {
      await checkExpiredNotifications();
      return res.json({ success: true, data: { ok: true } });
    }
    return res.status(400).json({ success: false, status: 400, error: 'Unknown action' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, status: 500, error: err.message || 'Server error' });
  }
});

app.listen(PORT, () => {
  console.log(`Backend running on http://localhost:${PORT}`);
});

let notifyRunning = false;
if (cron.validate(FCM_CRON_SCHEDULE)) {
  cron.schedule(FCM_CRON_SCHEDULE, () => {
    if (!FCM_ENABLED || !FCM_NOTIFY_ON_EXPIRED || notifyRunning) return;
    notifyRunning = true;
    checkExpiredNotifications()
      .catch((err) => console.warn('Expired notify failed:', err.message || err))
      .finally(() => { notifyRunning = false; });
  }, { timezone: TZ });
} else {
  console.warn('Invalid FCM_CRON_SCHEDULE, fallback to 60s interval');
  setInterval(() => {
    if (!FCM_ENABLED || !FCM_NOTIFY_ON_EXPIRED || notifyRunning) return;
    notifyRunning = true;
    checkExpiredNotifications()
      .catch((err) => console.warn('Expired notify failed:', err.message || err))
      .finally(() => { notifyRunning = false; });
  }, 60 * 1000);
}

let sheetsClient;
let sheetIdCache;
let sheetNameCache;
let headerRowCache;

async function getSheetsClient() {
  if (sheetsClient) return sheetsClient;
  const authConfig = buildAuthConfig();
  const auth = new google.auth.GoogleAuth(authConfig);
  const client = await auth.getClient();
  sheetsClient = google.sheets({ version: 'v4', auth: client });
  return sheetsClient;
}

function buildAuthConfig() {
  const scopes = ['https://www.googleapis.com/auth/spreadsheets'];
  const jsonEnv = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (jsonEnv) {
    return { credentials: JSON.parse(jsonEnv), scopes };
  }
  const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyFile) {
    throw new Error('GOOGLE_APPLICATION_CREDENTIALS atau GOOGLE_SERVICE_ACCOUNT_JSON harus diisi');
  }
  return { keyFile, scopes };
}

async function getSheetId() {
  if (sheetIdCache && sheetNameCache === SHEET_NAME) return sheetIdCache;
  const sheets = await getSheetsClient();
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const sheet = meta.data.sheets.find((item) => item.properties && item.properties.title === SHEET_NAME);
  if (!sheet) throw new Error(`Sheet not found: ${SHEET_NAME}`);
  sheetIdCache = sheet.properties.sheetId;
  sheetNameCache = SHEET_NAME;
  return sheetIdCache;
}

async function getSheetValues() {
  const sheets = await getSheetsClient();
  const headerInfo = await detectHeaderRow(sheets);
  let headers = headerInfo.headers || [];
  let headerRowNumber = headerInfo.rowNumber || 1;

  if (!headers.length) {
    headers = getAllHeaders();
    await updateHeaderRow(headers, headerRowNumber);
  }

  let map = buildHeaderMap(headers);
  const missing = getMissingHeaders(map);
  if (missing.length) {
    headers = upsertHeaders(headers, missing);
    await updateHeaderRow(headers, headerRowNumber);
    map = buildHeaderMap(headers);
  }

  const dataRange = `${SHEET_NAME}!A${headerRowNumber + 1}:${columnToLetter(headers.length)}`;
  const resp = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: dataRange
  });
  const rows = resp.data.values || [];
  return { headers, rows, map, headerRowNumber };
}

async function updateHeaderRow(headers, rowNumber = 1) {
  const sheets = await getSheetsClient();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`,
    valueInputOption: 'RAW',
    requestBody: { values: [headers] }
  });
}

async function listRecords(params) {
  const { rows, map } = await getSheetValues();
  const records = rows
    .filter((row) => !isRowEmpty(row))
    .map((row) => rowToObject(row, map))
    .filter((record) => isDataRow(record));

  const from = parseDateObj(params.from || '');
  const to = parseDateObj(params.to || '');
  const expFrom = parseDateObj(params.expFrom || '');
  const expTo = parseDateObj(params.expTo || '');
  const dateExact = parseDateObj(params.date || '');
  const expDateExact = parseDateObj(params.expDate || '');
  const reseller = normalizeText(params.reseller || '').toLowerCase();
  const q = normalizeText(params.q || '').toLowerCase();

  return records.filter((record) => {
    if (dateExact) {
      const t = parseDateObj(record.tanggal);
      if (!t || t.getTime() !== dateExact.getTime()) return false;
    }
    if (from || to) {
      const t = parseDateObj(record.tanggal);
      if (from && (!t || t < from)) return false;
      if (to && (!t || t > to)) return false;
    }
    if (expDateExact) {
      const tExp = parseDateObj(record.tanggalExpired);
      if (!tExp || tExp.getTime() !== expDateExact.getTime()) return false;
    }
    if (expFrom || expTo) {
      const tExp = parseDateObj(record.tanggalExpired);
      if (expFrom && (!tExp || tExp < expFrom)) return false;
      if (expTo && (!tExp || tExp > expTo)) return false;
    }
    if (reseller) {
      if (!record.reseller || record.reseller.toLowerCase().indexOf(reseller) === -1) return false;
    }
    if (q) {
      const hay = `${record.namaProduk} ${record.reseller}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

async function getMeta() {
  const { rows, map } = await getSheetValues();
  const productMap = new Map();
  const resellerSet = new Set();

  rows.forEach((row) => {
    const product = normalizeText(row[map[COLS.namaProduk]]);
    if (product) productMap.set(product, { name: product, hargaAsli: 0, hargaJual: 0 });
    const reseller = normalizeText(row[map[COLS.reseller]]);
    if (reseller) resellerSet.add(reseller);
  });

  const masterData = await getMasterData();
  masterData.products.forEach((item) => {
    productMap.set(item.name, item);
  });
  masterData.resellers.forEach((name) => resellerSet.add(name));

  if (!masterData.products.length) {
    const dashboardProducts = await getProductsFromDashboard();
    dashboardProducts.forEach((name) => productMap.set(name, { name, hargaAsli: 0, hargaJual: 0 }));
  }

  return {
    products: Array.from(productMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    resellers: Array.from(resellerSet).sort()
  };
}

async function getMasterData() {
  if (!MASTER_SHEET_NAME) return { products: [], resellers: [] };
  try {
    const sheets = await getSheetsClient();
    const scanRange = `${MASTER_SHEET_NAME}!${MASTER_HEADER_SCAN_RANGE}`;
    const scanResp = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: scanRange
    });
    const scanValues = scanResp.data.values || [];
    const productHeader = normalizeText(MASTER_PRODUCT_HEADER).toLowerCase();
    const priceAsliHeader = normalizeText(MASTER_PRICE_ASLI_HEADER).toLowerCase();
    const priceJualHeader = normalizeText(MASTER_PRICE_JUAL_HEADER).toLowerCase();
    const resellerHeader = normalizeText(MASTER_RESELLER_HEADER).toLowerCase();

    let headerRow = -1;
    let productCol = -1;
    let priceAsliCol = -1;
    let priceJualCol = -1;
    let resellerCol = -1;

    for (let r = 0; r < scanValues.length; r += 1) {
      const row = scanValues[r] || [];
      for (let c = 0; c < row.length; c += 1) {
        const cell = normalizeText(row[c]).toLowerCase();
        if (cell === productHeader) {
          headerRow = r;
          productCol = c;
        }
        if (cell === priceAsliHeader) priceAsliCol = c;
        if (cell === priceJualHeader) priceJualCol = c;
        if (cell === resellerHeader) resellerCol = c;
      }
      if (headerRow !== -1) break;
    }

    if (headerRow === -1 || (productCol === -1 && resellerCol === -1)) {
      return { products: [], resellers: [] };
    }

    const startRow = headerRow + 2;
    const maxCol = Math.max(productCol, priceAsliCol, priceJualCol, resellerCol);
    const range = `${MASTER_SHEET_NAME}!A${startRow}:${columnToLetter(maxCol + 1)}`;
    const resp = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range
    });
    const rows = resp.data.values || [];
    const productMap = new Map();
    const resellerSet = new Set();

    rows.forEach((row) => {
      if (productCol !== -1) {
        const name = normalizeText(row[productCol]);
        if (name) {
          const hargaAsli = priceAsliCol !== -1 ? parseMoney(row[priceAsliCol]) : 0;
          const hargaJual = priceJualCol !== -1 ? parseMoney(row[priceJualCol]) : 0;
          const prev = productMap.get(name) || { name, hargaAsli: 0, hargaJual: 0 };
          productMap.set(name, {
            name,
            hargaAsli: hargaAsli !== null && hargaAsli !== undefined ? hargaAsli : prev.hargaAsli,
            hargaJual: hargaJual !== null && hargaJual !== undefined ? hargaJual : prev.hargaJual
          });
        }
      }
      if (resellerCol !== -1) {
        const reseller = normalizeText(row[resellerCol]);
        if (reseller) resellerSet.add(reseller);
      }
    });

    return {
      products: Array.from(productMap.values()),
      resellers: Array.from(resellerSet)
    };
  } catch (err) {
    console.warn('Master data fetch failed:', err.message || err);
    return { products: [], resellers: [] };
  }
}

async function getProductsFromDashboard() {
  if (!PRODUCT_SHEET_NAME) return [];
  try {
    const sheets = await getSheetsClient();
    const rangeMode = (PRODUCT_RANGE || '').toLowerCase();
    if (rangeMode && rangeMode !== 'auto') {
      const range = `${PRODUCT_SHEET_NAME}!${PRODUCT_RANGE}`;
      const resp = await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID,
        range
      });
      const values = resp.data.values || [];
      return values
        .flat()
        .map((value) => normalizeText(value))
        .filter(Boolean);
    }

    const scanRange = `${PRODUCT_SHEET_NAME}!${PRODUCT_HEADER_SCAN_RANGE}`;
    const scanResp = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: scanRange
    });
    const scanValues = scanResp.data.values || [];
    const header = normalizeText(PRODUCT_HEADER).toLowerCase();
    let headerRow = -1;
    let headerCol = -1;

    for (let r = 0; r < scanValues.length; r += 1) {
      const row = scanValues[r] || [];
      for (let c = 0; c < row.length; c += 1) {
        const cell = normalizeText(row[c]).toLowerCase();
        if (cell === header) {
          headerRow = r;
          headerCol = c;
          break;
        }
      }
      if (headerRow !== -1) break;
    }

    if (headerRow === -1 || headerCol === -1) {
      return [];
    }

    const startRow = headerRow + 2; // 1-based row + start after header
    const colLetter = columnToLetter(headerCol + 1);
    const dataRange = `${PRODUCT_SHEET_NAME}!${colLetter}${startRow}:${colLetter}`;
    const resp = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: dataRange
    });
    const values = resp.data.values || [];
    return values
      .flat()
      .map((value) => normalizeText(value))
      .filter(Boolean);
  } catch (err) {
    console.warn('Dashboard product fetch failed:', err.message || err);
    return [];
  }
}

async function getRecord(params) {
  const id = normalizeText(params.id || '');
  if (!id) throw new Error('ID is required');
  const { rows, map } = await getSheetValues();
  const idx = findRowIndexById(rows, map, id);
  if (idx === -1) throw new Error('Record not found');
  return rowToObject(rows[idx], map);
}

async function createRecord(body) {
  const input = body && body.data ? body.data : body;
  if (!input) throw new Error('Invalid payload');

  const updates = normalizeInput(input, { requireFields: true });
  const id = updates.id || randomId();

  const { headers, rows, map, headerRowNumber } = await getSheetValues();
  if (findRowIndexById(rows, map, id) !== -1) {
    throw new Error('ID already exists');
  }

  const record = mergeRecords({}, updates);
  record.id = id;
  if (!record.kodeUnik) {
    const existingRecords = rows
      .map((row) => rowToObject(row, map))
      .filter((row) => row && row.kodeUnik);
    record.kodeUnik = generateCustomerCode(record.namaKonsumen, record.tanggal, existingRecords);
  }
  record.profit = computeProfit(record.hargaJual, record.hargaAsli);

  const rowArray = buildRowArray(headers.length, map, record);
  const insertRowNumber = findInsertRowNumber(rows, map, headerRowNumber);

  const sheets = await getSheetsClient();
  const sheetId = await getSheetId();
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [
        {
          insertDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex: insertRowNumber - 1,
              endIndex: insertRowNumber
            },
            inheritFromBefore: true
          }
        }
      ]
    }
  });

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${SHEET_NAME}!A${insertRowNumber}:${columnToLetter(headers.length)}${insertRowNumber}`,
    valueInputOption: 'RAW',
    requestBody: { values: [rowArray] }
  });

  if (FCM_ENABLED && FCM_NOTIFY_ON_CREATE) {
    sendFcmNotification(record).catch((err) => {
      console.warn('FCM notify failed:', err.message || err);
    });
  }

  return record;
}

async function updateRecord(body) {
  const input = body && body.data ? body.data : body;
  if (!input) throw new Error('Invalid payload');

  const updates = normalizeInput(input, { requireFields: false });
  if (!updates.id) throw new Error('ID is required');

  const { headers, rows, map, headerRowNumber } = await getSheetValues();
  const idx = findRowIndexById(rows, map, updates.id);
  if (idx === -1) throw new Error('Record not found');

  const existing = rowToObject(rows[idx], map);
  const merged = mergeRecords(existing, updates);
  if (!merged.kodeUnik) {
    const existingRecords = rows
      .filter((_, rowIdx) => rowIdx !== idx)
      .map((row) => rowToObject(row, map))
      .filter((row) => row && row.kodeUnik);
    merged.kodeUnik = generateCustomerCode(merged.namaKonsumen, merged.tanggal, existingRecords);
  }
  validateRecord(merged);
  merged.profit = computeProfit(merged.hargaJual, merged.hargaAsli);

  const rowArray = buildRowArray(headers.length, map, merged, rows[idx]);
  const rowNumber = headerRowNumber + 1 + idx;
  const range = `${SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`;

  const sheets = await getSheetsClient();
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range,
    valueInputOption: 'RAW',
    requestBody: { values: [rowArray] }
  });

  return merged;
}

async function deleteRecord(body, params) {
  const id = normalizeText((body && body.id) || (params && params.id) || '');
  if (!id) throw new Error('ID is required');

  const { rows, map, headerRowNumber } = await getSheetValues();
  const idx = findRowIndexById(rows, map, id);
  if (idx === -1) throw new Error('Record not found');

  const rowNumber = headerRowNumber + 1 + idx;
  const sheetId = await getSheetId();
  const sheets = await getSheetsClient();
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex: rowNumber - 1,
              endIndex: rowNumber
            }
          }
        }
      ]
    }
  });

  return { id };
}

async function generateCodes({ force } = {}) {
  const { rows, map, headerRowNumber, headers } = await getSheetValues();
  const endColumn = columnToLetter(headers.length);
  const sheets = await getSheetsClient();

  let max = 0;
  if (!force) {
    rows.forEach((row) => {
      const record = rowToObject(row, map);
      if (!record || !record.kodeUnik) return;
      const code = normalizeText(record.kodeUnik);
      if (!/^\d{4}$/.test(code)) return;
      const num = parseInt(code, 10);
      if (!Number.isNaN(num) && num > max) max = num;
    });
  }

  let next = force ? 1 : max + 1;
  const data = [];
  let total = 0;
  let updated = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const record = rowToObject(rows[i], map);
    if (!isDataRow(record)) continue;
    total += 1;

    const current = normalizeText(record.kodeUnik);
    const isValid = /^\d{4}$/.test(current);
    if (!force && isValid) continue;

    if (next > 9999) {
      throw new Error('Kode unik 4 digit sudah penuh');
    }

    record.kodeUnik = String(next).padStart(4, '0');
    next += 1;
    updated += 1;

    const rowArray = buildRowArray(headers.length, map, record, rows[i]);
    const rowNumber = headerRowNumber + 1 + i;
    const range = `${SHEET_NAME}!A${rowNumber}:${endColumn}${rowNumber}`;
    data.push({ range, values: [rowArray] });
  }

  if (data.length) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        valueInputOption: 'RAW',
        data
      }
    });
  }

  return { updated, total, mode: force ? 'force' : 'missing' };
}

function mergeRecords(existing, updates) {
  return { ...existing, ...updates };
}

function generateCustomerCode(_name, _tanggal, existing) {
  let max = 0;
  (existing || []).forEach((row) => {
    const code = normalizeText(row.kodeUnik);
    if (!/^\d{4}$/.test(code)) return;
    const num = parseInt(code, 10);
    if (!Number.isNaN(num) && num > max) max = num;
  });
  let next = max + 1;
  if (next > 9999) next = 1;
  return String(next).padStart(4, '0');
}

function normalizeInput(input, options) {
  const out = {};
  const requireFields = options && options.requireFields;

  if (hasKey(input, 'id')) out.id = normalizeText(input.id);
  if (hasKey(input, 'tanggal')) out.tanggal = parseDateID(input.tanggal);
  if (hasKey(input, 'namaProduk')) out.namaProduk = normalizeText(input.namaProduk);
  if (hasKey(input, 'hargaAsli')) out.hargaAsli = parseMoney(input.hargaAsli);
  if (hasKey(input, 'hargaJual')) out.hargaJual = parseMoney(input.hargaJual);
  if (hasKey(input, 'reseller')) out.reseller = normalizeText(input.reseller);
  if (hasKey(input, 'namaKonsumen')) out.namaKonsumen = normalizeText(input.namaKonsumen);
  if (hasKey(input, 'email')) out.email = normalizeText(input.email);
  if (hasKey(input, 'kodeUnik')) out.kodeUnik = normalizeText(input.kodeUnik);
  if (hasKey(input, 'tanggalExpired')) out.tanggalExpired = parseDateID(input.tanggalExpired);
  if (hasKey(input, 'ackStatus')) out.ackStatus = normalizeText(input.ackStatus);
  if (hasKey(input, 'ackBy')) out.ackBy = normalizeText(input.ackBy);
  if (hasKey(input, 'ackAt')) out.ackAt = normalizeText(input.ackAt);
  if (hasKey(input, 'lastNotifiedAt')) out.lastNotifiedAt = normalizeText(input.lastNotifiedAt);
  if (hasKey(input, 'notifyCount')) out.notifyCount = parseNumber(input.notifyCount);

  if (requireFields) {
    if (!out.tanggal) throw new Error('Tanggal is required');
    if (!out.namaProduk) throw new Error('Nama Produk is required');
    if (!out.reseller) throw new Error('Reseller is required');
  }

  if (hasKey(out, 'hargaJual') && out.hargaJual !== null && out.hargaJual < 0) {
    throw new Error('Harga Jual must be >= 0');
  }

  if (out.tanggal && out.tanggalExpired) {
    const start = parseDateObj(out.tanggal);
    const end = parseDateObj(out.tanggalExpired);
    if (start && end && end < start) {
      throw new Error('Tanggal Expired must be >= Tanggal');
    }
  }

  return out;
}

function validateRecord(record) {
  if (!record.tanggal) throw new Error('Tanggal is required');
  if (!record.namaProduk) throw new Error('Nama Produk is required');
  if (!record.reseller) throw new Error('Reseller is required');
  if (record.hargaJual !== null && record.hargaJual !== undefined && record.hargaJual < 0) {
    throw new Error('Harga Jual must be >= 0');
  }
  if (record.tanggal && record.tanggalExpired) {
    const start = parseDateObj(record.tanggal);
    const end = parseDateObj(record.tanggalExpired);
    if (start && end && end < start) {
      throw new Error('Tanggal Expired must be >= Tanggal');
    }
  }
}

function hasKey(obj, key) {
  return obj && Object.prototype.hasOwnProperty.call(obj, key);
}

function parseNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (Number.isNaN(n)) return null;
  return n;
}

function parseMoney(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Math.floor(value);
  const cleaned = String(value).trim().replace(/[^0-9-]/g, '');
  if (cleaned === '' || cleaned === '-') return null;
  const n = parseInt(cleaned, 10);
  return Number.isNaN(n) ? null : n;
}

function computeProfit(hargaJual, hargaAsli) {
  const jual = hargaJual === null || hargaJual === undefined ? 0 : hargaJual;
  const asli = hargaAsli === null || hargaAsli === undefined ? 0 : hargaAsli;
  return jual - asli;
}

function parseDateID(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !Number.isNaN(value.getTime())) {
    return formatDateID(value);
  }
  const str = String(value).trim();
  if (!str) return '';
  const normalized = str.replace(/-/g, '/');
  const parts = normalized.split('/');
  if (parts.length !== 3) return '';
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);
  if (!day || !month || !year) return '';
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return '';
  return formatDateID(date);
}

function formatDateID(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).formatToParts(date);
  const day = parts.find((p) => p.type === 'day')?.value || '';
  const month = parts.find((p) => p.type === 'month')?.value || '';
  const year = parts.find((p) => p.type === 'year')?.value || '';
  return `${day}/${month}/${year}`;
}

function parseDateObj(value) {
  if (!value) return null;
  if (Object.prototype.toString.call(value) === '[object Date]' && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const str = String(value).trim();
  if (!str) return null;
  const normalized = str.replace(/-/g, '/');
  const parts = normalized.split('/');
  if (parts.length !== 3) return null;
  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);
  if (!day || !month || !year) return null;
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function nowWITA() {
  const date = new Date();
  const dateParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).formatToParts(date);
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);

  const day = dateParts.find((p) => p.type === 'day')?.value || '';
  const month = dateParts.find((p) => p.type === 'month')?.value || '';
  const year = dateParts.find((p) => p.type === 'year')?.value || '';
  const hour = timeParts.find((p) => p.type === 'hour')?.value || '00';
  const minute = timeParts.find((p) => p.type === 'minute')?.value || '00';
  const second = timeParts.find((p) => p.type === 'second')?.value || '00';
  return `${day}/${month}/${year} ${hour}:${minute}:${second}`;
}

function normalizeText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parseBoolean(value) {
  const str = String(value || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 'on'].includes(str);
}

function buildHeaderMap(headerRow) {
  const map = {};
  for (let i = 0; i < headerRow.length; i += 1) {
    const name = String(headerRow[i]).trim();
    if (name) map[name] = i;
  }
  return map;
}

function getAllHeaders() {
  return Object.values(COLS);
}

function getMissingHeaders(map) {
  return Object.values(COLS).filter((name) => map[name] === undefined);
}

function upsertHeaders(headers, missing) {
  const updated = headers.slice();
  const remaining = missing.slice();
  for (let i = 0; i < updated.length && remaining.length; i += 1) {
    if (!String(updated[i] || '').trim()) {
      updated[i] = remaining.shift();
    }
  }
  if (remaining.length) {
    updated.push(...remaining);
  }
  return updated;
}

function isRowEmpty(row) {
  return row.every((cell) => cell === '' || cell === null || cell === undefined);
}

function isDataRow(record) {
  if (!record) return false;
  const namaProduk = normalizeText(record.namaProduk);
  const tanggal = normalizeText(record.tanggal);
  const reseller = normalizeText(record.reseller);
  if (!namaProduk && !tanggal && !reseller) return false;
  if (namaProduk.toLowerCase() === 'total') return false;

  const headers = Object.values(COLS).map((value) => normalizeText(value).toLowerCase());
  const headerSet = new Set(headers);
  if (headerSet.has(namaProduk.toLowerCase())) return false;
  if (headerSet.has(tanggal.toLowerCase())) return false;
  if (headerSet.has(reseller.toLowerCase())) return false;
  return true;
}

function rowToObject(row, map) {
  return {
    id: normalizeText(row[map[COLS.id]]),
    tanggal: normalizeCellDate(row[map[COLS.tanggal]]),
    namaProduk: normalizeText(row[map[COLS.namaProduk]]),
    hargaAsli: normalizeCellNumber(row[map[COLS.hargaAsli]]),
    hargaJual: normalizeCellNumber(row[map[COLS.hargaJual]]),
    reseller: normalizeText(row[map[COLS.reseller]]),
    namaKonsumen: normalizeText(row[map[COLS.namaKonsumen]]),
    email: normalizeText(row[map[COLS.email]]),
    kodeUnik: normalizeText(row[map[COLS.kodeUnik]]),
    tanggalExpired: normalizeCellDate(row[map[COLS.tanggalExpired]]),
    profit: normalizeCellNumber(row[map[COLS.profit]]),
    ackStatus: normalizeText(row[map[COLS.ackStatus]]),
    ackBy: normalizeText(row[map[COLS.ackBy]]),
    ackAt: normalizeText(row[map[COLS.ackAt]]),
    lastNotifiedAt: normalizeText(row[map[COLS.lastNotifiedAt]]),
    notifyCount: normalizeCellNumber(row[map[COLS.notifyCount]])
  };
}

function findInsertRowNumber(rows, map, headerRowNumber) {
  let lastDataIndex = -1;
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const record = rowToObject(rows[i], map);
    if (isDataRow(record)) {
      lastDataIndex = i;
      break;
    }
  }
  const baseRow = headerRowNumber + 1;
  return lastDataIndex >= 0 ? baseRow + lastDataIndex + 1 : baseRow;
}

function normalizeCellDate(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !Number.isNaN(value.getTime())) {
    return formatDateID(value);
  }
  return parseDateID(value);
}

function normalizeCellNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Math.floor(value);
  return parseMoney(value);
}

function buildRowArray(lastCol, map, record, existingRow) {
  const row = existingRow ? existingRow.slice() : new Array(lastCol).fill('');
  setCell(row, map, COLS.id, record.id);
  setCell(row, map, COLS.tanggal, record.tanggal || '');
  setCell(row, map, COLS.namaProduk, record.namaProduk || '');
  setCell(row, map, COLS.hargaAsli, record.hargaAsli === null || record.hargaAsli === undefined ? '' : record.hargaAsli);
  setCell(row, map, COLS.hargaJual, record.hargaJual === null || record.hargaJual === undefined ? '' : record.hargaJual);
  setCell(row, map, COLS.reseller, record.reseller || '');
  setCell(row, map, COLS.namaKonsumen, record.namaKonsumen || '');
  setCell(row, map, COLS.email, record.email || '');
  setCell(row, map, COLS.kodeUnik, record.kodeUnik || '');
  setCell(row, map, COLS.tanggalExpired, record.tanggalExpired || '');
  setCell(row, map, COLS.profit, record.profit === null || record.profit === undefined ? '' : record.profit);
  setCell(row, map, COLS.ackStatus, record.ackStatus || '');
  setCell(row, map, COLS.ackBy, record.ackBy || '');
  setCell(row, map, COLS.ackAt, record.ackAt || '');
  setCell(row, map, COLS.lastNotifiedAt, record.lastNotifiedAt || '');
  setCell(row, map, COLS.notifyCount, record.notifyCount === null || record.notifyCount === undefined ? '' : record.notifyCount);
  return row;
}

function setCell(row, map, colName, value) {
  const idx = map[colName];
  if (idx === undefined) return;
  row[idx] = value;
}

function findRowIndexById(rows, map, id) {
  const idx = map[COLS.id];
  if (idx === undefined) return -1;
  for (let i = 0; i < rows.length; i += 1) {
    if (normalizeText(rows[i][idx]) === id) return i;
  }
  return -1;
}

function columnToLetter(column) {
  let temp = column;
  let letter = '';
  while (temp > 0) {
    const mod = (temp - 1) % 26;
    letter = String.fromCharCode(65 + mod) + letter;
    temp = Math.floor((temp - mod) / 26);
  }
  return letter;
}

function randomId() {
  if (typeof randomUUID === 'function') return randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function detectHeaderRow(sheets) {
  if (headerRowCache && headerRowCache.sheet === SHEET_NAME) {
    return headerRowCache;
  }

  if (HEADER_ROW_NUMBER > 0) {
    const range = `${SHEET_NAME}!A${HEADER_ROW_NUMBER}:Z${HEADER_ROW_NUMBER}`;
    const resp = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range
    });
    const headers = (resp.data.values?.[0] || []).map((value) => normalizeText(value));
    headerRowCache = { sheet: SHEET_NAME, rowNumber: HEADER_ROW_NUMBER, headers };
    return headerRowCache;
  }

  const resp = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    ranges: [`${SHEET_NAME}!${HEADER_SCAN_RANGE}`],
    includeGridData: true
  });

  const grid = resp.data.sheets?.[0]?.data?.[0];
  const rowData = grid?.rowData || [];
  const startRow = grid?.startRow || 0;
  const expected = getAllHeaders().map((h) => h.toLowerCase());
  const threshold = 3;
  const lookahead = 5;

  let bestOverall = { score: -1, index: 0, row: [] };
  let bestWithData = { score: -1, index: 0, row: [] };

  const hasDataBelow = (fromIndex) => {
    for (let offset = 1; offset <= lookahead; offset += 1) {
      const nextRow = rowData[fromIndex + offset];
      if (!nextRow) continue;
      const values = (nextRow.values || []).map((cell) => normalizeText(cell.formattedValue || ''));
      if (values.some((value) => value)) return true;
    }
    return false;
  };

  rowData.forEach((row, idx) => {
    const cells = (row?.values || []).map((cell) => normalizeText(cell.formattedValue || ''));
    const cellSet = new Set(cells.map((c) => c.toLowerCase()).filter(Boolean));
    let score = 0;
    expected.forEach((header) => {
      if (cellSet.has(header)) score += 1;
    });
    if (score > bestOverall.score) {
      bestOverall = { score, index: idx, row: cells };
    }
    if (score >= threshold && hasDataBelow(idx) && score > bestWithData.score) {
      bestWithData = { score, index: idx, row: cells };
    }
  });

  const chosen = bestWithData.score >= threshold ? bestWithData : bestOverall;
  const rowNumber = chosen.score >= threshold ? startRow + chosen.index + 1 : 1;
  const headers = chosen.score >= threshold ? chosen.row : [];

  headerRowCache = { sheet: SHEET_NAME, rowNumber, headers };
  return headerRowCache;
}

let fcmAuthClient;
let fcmTokenCache = { token: '', exp: 0 };

function assertFcmReady() {
  if (!FCM_PROJECT_ID) throw new Error('FCM_PROJECT_ID is required');
  if (!FCM_TOPIC) throw new Error('FCM_TOPIC is required');
}

async function sendFcmNotification(record) {
  if (!FCM_ENABLED) return;
  assertFcmReady();
  const message = buildFcmMessage(record, 'create');
  return sendFcmMessage(message);
}

async function sendFcmExpired(record) {
  if (!FCM_ENABLED) return;
  assertFcmReady();
  const message = buildFcmMessage(record, 'expired');
  return sendFcmMessage(message);
}

function buildFcmMessage(record, type) {
  const title = type === 'expired' ? 'Transaksi Expired' : 'Transaksi Baru';
  const body = type === 'expired'
    ? `${record.namaProduk || '-'} • Kode ${record.kodeUnik || '-'}`
    : `${record.namaProduk || '-'} • ${record.reseller || '-'}`;

  return {
    topic: FCM_TOPIC,
    notification: { title, body },
    data: stringifyFcmData({
      type,
      id: record.id,
      kodeUnik: record.kodeUnik,
      namaProduk: record.namaProduk,
      reseller: record.reseller,
      namaKonsumen: record.namaKonsumen,
      email: record.email,
      tanggal: record.tanggal,
      tanggalExpired: record.tanggalExpired,
      hargaJual: record.hargaJual,
      profit: record.profit
    }),
    android: { priority: 'high' }
  };
}

function stringifyFcmData(input) {
  const data = {};
  Object.entries(input || {}).forEach(([key, value]) => {
    data[key] = value === null || value === undefined ? '' : String(value);
  });
  return data;
}

async function sendFcmMessage(message) {
  if (FCM_DRY_RUN) {
    console.log('FCM DRY RUN:', JSON.stringify({ message }));
    return { status: 200, body: 'dry-run' };
  }
  const token = await getFcmAccessToken();
  const url = `https://fcm.googleapis.com/v1/projects/${FCM_PROJECT_ID}/messages:send`;
  const response = await postJson(url, { message }, {
    Authorization: `Bearer ${token}`
  });
  if (response.status >= 300) {
    throw new Error(`FCM send failed (${response.status}): ${response.body}`);
  }
  return response;
}

async function getFcmAccessToken() {
  const now = Math.floor(Date.now() / 1000);
  if (fcmTokenCache.token && fcmTokenCache.exp - 60 > now) {
    return fcmTokenCache.token;
  }
  if (!fcmAuthClient) {
    const auth = new google.auth.GoogleAuth(buildFcmAuthConfig());
    fcmAuthClient = await auth.getClient();
  }
  const access = await fcmAuthClient.getAccessToken();
  const token = typeof access === 'string' ? access : access?.token;
  if (!token) throw new Error('FCM access token missing');
  fcmTokenCache = { token, exp: now + 3600 };
  return token;
}

function buildFcmAuthConfig() {
  const scopes = ['https://www.googleapis.com/auth/firebase.messaging'];
  if (process.env.FCM_SERVICE_ACCOUNT_JSON) {
    return { credentials: JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON), scopes };
  }
  if (process.env.FCM_CLIENT_EMAIL && process.env.FCM_PRIVATE_KEY) {
    return {
      credentials: {
        client_email: process.env.FCM_CLIENT_EMAIL,
        private_key: normalizePrivateKey(process.env.FCM_PRIVATE_KEY)
      },
      scopes
    };
  }
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    return { credentials: JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON), scopes };
  }
  const keyFile = process.env.FCM_APPLICATION_CREDENTIALS || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!keyFile) {
    throw new Error('FCM service account missing');
  }
  return { keyFile, scopes };
}

function normalizePrivateKey(value) {
  return String(value || '').replace(/\\n/g, '\n');
}

function postJson(url, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const target = new URL(url);
    const options = {
      method: 'POST',
      hostname: target.hostname,
      path: `${target.pathname}${target.search}`,
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
        ...headers
      }
    };

    const req = https.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => resolve({ status: res.statusCode || 0, body: raw }));
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function checkExpiredNotifications() {
  if (!FCM_ENABLED || !FCM_NOTIFY_ON_EXPIRED) return;
  const now = getNowWitaDate();
  const { rows, map, headerRowNumber, headers } = await getSheetValues();
  const sheets = await getSheetsClient();

  for (let i = 0; i < rows.length; i += 1) {
    const record = rowToObject(rows[i], map);
    if (!isDataRow(record)) continue;
    if (!shouldNotifyExpired(record, now)) continue;

    await sendFcmExpired(record);

    record.lastNotifiedAt = formatDateTimeWita(now);
    record.notifyCount = (parseNumber(record.notifyCount) || 0) + 1;
    if (!record.ackStatus) {
      record.ackStatus = 'NOTIFIED';
    }

    const rowArray = buildRowArray(headers.length, map, record, rows[i]);
    const rowNumber = headerRowNumber + 1 + i;
    const range = `${SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`;
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range,
      valueInputOption: 'RAW',
      requestBody: { values: [rowArray] }
    });
  }
}

function shouldNotifyExpired(record, now) {
  if (!record.tanggalExpired) return false;
  if (isAcked(record)) return false;
  const expired = parseDateObj(record.tanggalExpired);
  if (!expired) return false;

  const target = makeWitaDate(
    expired.getFullYear(),
    expired.getMonth() + 1,
    expired.getDate(),
    8,
    0,
    0
  );
  if (now < target) return false;

  const last = parseDateTimeWita(record.lastNotifiedAt);
  if (!last) return true;
  const diffMs = now - last;
  return diffMs >= FCM_NOTIFY_INTERVAL_MINUTES * 60 * 1000;
}

function isAcked(record) {
  if (!record) return false;
  const status = normalizeText(record.ackStatus).toLowerCase();
  if (status && ['ack', 'acked', 'done', 'ok', 'confirmed'].includes(status)) return true;
  if (record.ackAt) return true;
  return false;
}

async function ackRecord(body, params) {
  const code = normalizeText((body && (body.code || body.kode || body.kodeUnik)) || (params && (params.code || params.kode)) || '');
  const id = normalizeText((body && body.id) || (params && params.id) || '');
  const ackBy = normalizeText((body && (body.ackBy || body.by)) || (params && params.ackBy) || '');
  if (!code && !id) throw new Error('Code atau ID wajib diisi');

  const { rows, map, headerRowNumber, headers } = await getSheetValues();
  const sheets = await getSheetsClient();

  let idx = -1;
  if (id) {
    idx = findRowIndexById(rows, map, id);
  }
  if (idx === -1 && code) {
    for (let i = 0; i < rows.length; i += 1) {
      const record = rowToObject(rows[i], map);
      if (!isDataRow(record)) continue;
      if (normalizeText(record.kodeUnik) === code) {
        idx = i;
        break;
      }
    }
  }
  if (idx === -1) throw new Error('Record not found');

  const record = rowToObject(rows[idx], map);
  record.ackStatus = 'ACK';
  record.ackBy = ackBy || record.ackBy || '';
  record.ackAt = formatDateTimeWita(getNowWitaDate());

  const rowArray = buildRowArray(headers.length, map, record, rows[idx]);
  const rowNumber = headerRowNumber + 1 + idx;
  const range = `${SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`;
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range,
    valueInputOption: 'RAW',
    requestBody: { values: [rowArray] }
  });
  return record;
}

function getNowWitaDate() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(new Date());

  const year = Number(parts.find((p) => p.type === 'year')?.value || 0);
  const month = Number(parts.find((p) => p.type === 'month')?.value || 0);
  const day = Number(parts.find((p) => p.type === 'day')?.value || 0);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  const second = Number(parts.find((p) => p.type === 'second')?.value || 0);
  return makeWitaDate(year, month, day, hour, minute, second);
}

function makeWitaDate(year, month, day, hour, minute, second) {
  const offsetMinutes = 8 * 60;
  const utc = Date.UTC(year, month - 1, day, hour, minute, second);
  return new Date(utc - offsetMinutes * 60 * 1000);
}

function formatDateTimeWita(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(date);
  const day = parts.find((p) => p.type === 'day')?.value || '';
  const month = parts.find((p) => p.type === 'month')?.value || '';
  const year = parts.find((p) => p.type === 'year')?.value || '';
  const hour = parts.find((p) => p.type === 'hour')?.value || '';
  const minute = parts.find((p) => p.type === 'minute')?.value || '';
  const second = parts.find((p) => p.type === 'second')?.value || '';
  return `${day}/${month}/${year} ${hour}:${minute}:${second}`;
}

function parseDateTimeWita(value) {
  if (!value) return null;
  const str = String(value).trim();
  if (!str) return null;
  const [datePart, timePart] = str.split(' ');
  if (!datePart || !timePart) return null;
  const [day, month, year] = datePart.split('/').map((v) => parseInt(v, 10));
  const [hour, minute, second] = timePart.split(':').map((v) => parseInt(v, 10));
  if (!day || !month || !year) return null;
  return makeWitaDate(year, month, day, hour || 0, minute || 0, second || 0);
}
