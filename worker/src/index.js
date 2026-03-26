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

const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

const tokenCache = new Map();
const keyCache = new Map();

export default {
  async fetch(request, env, ctx) {
    return handleRequest(request, env, ctx);
  },
  async scheduled(event, env, ctx) {
    const id = env.NOTIFIER.idFromName('default');
    const stub = env.NOTIFIER.get(id);
    ctx.waitUntil(stub.fetch('https://do/run', { method: 'POST' }));
  }
};

export class Notifier {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/run' || url.pathname === '/alarm') {
      return this.run();
    }
    return new Response('Not found', { status: 404 });
  }

  async alarm() {
    return this.run();
  }

  async run() {
    const running = await this.state.storage.get('running');
    if (running) return new Response('busy', { status: 200 });
    await this.state.storage.put('running', true);
    try {
      const fcm = getFcmConfig(this.env);
      if (fcm.enabled && fcm.notifyOnExpired) {
        await checkExpiredNotifications(this.env);
      }
    } finally {
      await this.state.storage.put('running', false);
      const next = Date.now() + 60 * 1000;
      await this.state.storage.setAlarm(next);
    }
    return new Response('ok', { status: 200 });
  }
}

async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (request.method === 'OPTIONS') {
    return withCors(new Response(null, { status: 204 }), request, env);
  }

  if (url.pathname !== '/api') {
    return withCors(new Response('Not found', { status: 404 }), request, env);
  }

  if (!isAuthorized(request, env)) {
    return withCors(jsonResponse({ success: false, status: 401, error: 'Unauthorized' }, 401), request, env);
  }

  const action = (url.searchParams.get('action') || '').toLowerCase();
  try {
    if (action === 'list') {
      const data = await listRecords(url.searchParams, env);
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'meta') {
      const data = await getMeta(env);
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'get') {
      const data = await getRecord(url.searchParams, env);
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'create') {
      const body = await safeReadJson(request);
      const data = await createRecord(body, env);
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'update') {
      const body = await safeReadJson(request);
      const data = await updateRecord(body, env);
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'delete') {
      const body = await safeReadJson(request);
      const data = await deleteRecord(body, url.searchParams, env);
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'ack') {
      const body = await safeReadJson(request);
      const data = await ackRecord(body, url.searchParams, env);
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'generatecodes' || action === 'gencode' || action === 'genkode') {
      const force = parseBoolean(url.searchParams.get('force') || '');
      const data = await generateCodes(env, { force });
      return withCors(jsonResponse({ success: true, data }), request, env);
    }
    if (action === 'notifynow' || action === 'notify' || action === 'notify-now') {
      await checkExpiredNotifications(env);
      return withCors(jsonResponse({ success: true, data: { ok: true } }), request, env);
    }
    return withCors(jsonResponse({ success: false, status: 400, error: 'Unknown action' }, 400), request, env);
  } catch (err) {
    return withCors(jsonResponse({ success: false, status: 500, error: err.message || 'Server error' }, 500), request, env);
  }
}

function isAuthorized(request, env) {
  const apiKey = request.headers.get('X-API-KEY') || new URL(request.url).searchParams.get('apiKey') || '';
  return env.API_KEY && apiKey === env.API_KEY;
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });
}

function withCors(response, request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = env.ALLOWED_ORIGINS || 'http://localhost:5173';
  const allowOrigin = pickAllowedOrigin(origin, allowed);
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', allowOrigin);
  headers.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-API-KEY');
  headers.set('Access-Control-Max-Age', '3600');
  headers.set('Vary', 'Origin');
  return new Response(response.body, { status: response.status, headers });
}

function pickAllowedOrigin(origin, allowed) {
  if (!allowed) return '';
  if (allowed === '*') return '*';
  const list = allowed.split(',').map((v) => v.trim()).filter(Boolean);
  if (!origin) return list[0] || allowed;
  return list.includes(origin) ? origin : (list[0] || allowed);
}

async function safeReadJson(request) {
  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return request.json().catch(() => ({}));
  }
  const text = await request.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

async function getAccessToken(env, scope, creds) {
  const now = Math.floor(Date.now() / 1000);
  const cacheKey = `${creds.client_email}|${scope}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.exp - 60 > now) return cached.token;

  const jwt = await createJwt(creds, now, scope);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: jwt
  });
  const resp = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(`Google token error: ${JSON.stringify(data)}`);
  }
  tokenCache.set(cacheKey, { token: data.access_token, exp: now + data.expires_in });
  return data.access_token;
}

function getServiceAccount(env) {
  if (env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    return JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  }
  if (!env.GOOGLE_CLIENT_EMAIL || !env.GOOGLE_PRIVATE_KEY) {
    throw new Error('Service account missing');
  }
  return {
    client_email: env.GOOGLE_CLIENT_EMAIL,
    private_key: normalizePrivateKey(env.GOOGLE_PRIVATE_KEY)
  };
}

function normalizePrivateKey(value) {
  return String(value || '').replace(/\\n/g, '\n');
}

function getFcmServiceAccount(env) {
  if (env.FCM_SERVICE_ACCOUNT_JSON) {
    return JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON);
  }
  if (env.FCM_CLIENT_EMAIL && env.FCM_PRIVATE_KEY) {
    return {
      client_email: env.FCM_CLIENT_EMAIL,
      private_key: normalizePrivateKey(env.FCM_PRIVATE_KEY)
    };
  }
  return getServiceAccount(env);
}

async function createJwt(creds, now, scope) {
  const header = { alg: 'RS256', typ: 'JWT' };
  const payload = {
    iss: creds.client_email,
    scope,
    aud: GOOGLE_TOKEN_URL,
    iat: now,
    exp: now + 3600
  };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const toSign = `${encodedHeader}.${encodedPayload}`;
  const signature = await signJwt(toSign, creds.private_key);
  return `${toSign}.${signature}`;
}

async function signJwt(data, privateKeyPem) {
  const key = await getSigningKey(privateKeyPem);
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data));
  return base64UrlEncode(signature);
}

async function getSigningKey(privateKeyPem) {
  const cached = keyCache.get(privateKeyPem);
  if (cached) return cached;
  const keyData = pemToArrayBuffer(privateKeyPem);
  const key = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  keyCache.set(privateKeyPem, key);
  return key;
}

function pemToArrayBuffer(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function base64UrlEncode(input) {
  let bytes;
  if (typeof input === 'string') {
    bytes = new TextEncoder().encode(input);
  } else {
    bytes = new Uint8Array(input);
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sheetsRequest(env, path, { method = 'GET', params, body } = {}) {
  const token = await getAccessToken(env, SHEETS_SCOPE, getServiceAccount(env));
  const url = new URL(`https://sheets.googleapis.com/v4/spreadsheets/${env.SPREADSHEET_ID}${path}`);
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== null && value !== undefined && String(value).trim() !== '') {
        url.searchParams.set(key, String(value));
      }
    });
  }
  const resp = await fetch(url.toString(), {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await resp.json();
  if (!resp.ok) {
    throw new Error(data.error?.message || 'Google Sheets error');
  }
  return data;
}

async function getSheetId(env) {
  const meta = await sheetsRequest(env, '', {});
  const sheet = meta.sheets.find((item) => item.properties?.title === env.SHEET_NAME);
  if (!sheet) throw new Error(`Sheet not found: ${env.SHEET_NAME}`);
  return sheet.properties.sheetId;
}

async function getSheetValues(env) {
  const headerInfo = await detectHeaderRow(env);
  let headers = headerInfo.headers || [];
  const headerRowNumber = headerInfo.rowNumber || 1;

  if (!headers.length) {
    headers = getAllHeaders();
    await updateHeaderRow(env, headers, headerRowNumber);
  }

  let map = buildHeaderMap(headers);
  const missing = getMissingHeaders(map);
  if (missing.length) {
    headers = upsertHeaders(headers, missing);
    await updateHeaderRow(env, headers, headerRowNumber);
    map = buildHeaderMap(headers);
  }

  const range = `${env.SHEET_NAME}!A${headerRowNumber + 1}:${columnToLetter(headers.length)}`;
  const resp = await sheetsRequest(env, `/values/${encodeURIComponent(range)}`);
  const rows = resp.values || [];
  return { headers, rows, map, headerRowNumber };
}

async function updateHeaderRow(env, headers, rowNumber) {
  const range = `${env.SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`;
  await sheetsRequest(env, `/values/${encodeURIComponent(range)}`, {
    method: 'PUT',
    params: { valueInputOption: 'RAW' },
    body: { values: [headers] }
  });
}

async function detectHeaderRow(env) {
  const forcedRow = Number(env.HEADER_ROW_NUMBER || 0);
  if (forcedRow > 0) {
    const range = `${env.SHEET_NAME}!A${forcedRow}:Z${forcedRow}`;
    const resp = await sheetsRequest(env, `/values/${encodeURIComponent(range)}`);
    const headers = (resp.values?.[0] || []).map((value) => normalizeText(value));
    return { rowNumber: forcedRow, headers };
  }

  const scanRange = env.HEADER_SCAN_RANGE || 'A1:Z200';
  const resp = await sheetsRequest(env, '', {
    params: { ranges: `${env.SHEET_NAME}!${scanRange}`, includeGridData: 'true' }
  });
  const grid = resp.sheets?.[0]?.data?.[0];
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
  return { rowNumber, headers };
}

async function listRecords(params, env) {
  const { rows, map } = await getSheetValues(env);
  const records = rows
    .filter((row) => !isRowEmpty(row))
    .map((row) => rowToObject(row, map))
    .filter((record) => isDataRow(record));

  const from = parseDateObj(params.get('from') || '');
  const to = parseDateObj(params.get('to') || '');
  const expFrom = parseDateObj(params.get('expFrom') || '');
  const expTo = parseDateObj(params.get('expTo') || '');
  const dateExact = parseDateObj(params.get('date') || '');
  const expDateExact = parseDateObj(params.get('expDate') || '');
  const reseller = normalizeText(params.get('reseller') || '').toLowerCase();
  const q = normalizeText(params.get('q') || '').toLowerCase();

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
      if (!record.reseller || !record.reseller.toLowerCase().includes(reseller)) return false;
    }
    if (q) {
      const hay = `${record.namaProduk} ${record.reseller}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

async function getMeta(env) {
  const { rows, map } = await getSheetValues(env);
  const productMap = new Map();
  const resellerSet = new Set();

  rows.forEach((row) => {
    const product = normalizeText(row[map[COLS.namaProduk]]);
    if (product) productMap.set(product, { name: product, hargaAsli: 0, hargaJual: 0 });
    const reseller = normalizeText(row[map[COLS.reseller]]);
    if (reseller) resellerSet.add(reseller);
  });

  const masterData = await getMasterData(env);
  masterData.products.forEach((item) => productMap.set(item.name, item));
  masterData.resellers.forEach((name) => resellerSet.add(name));

  return {
    products: Array.from(productMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    resellers: Array.from(resellerSet).sort()
  };
}

async function getMasterData(env) {
  const productHeaders = buildHeaderCandidates(env.MASTER_PRODUCT_HEADER, ['Daftar Produk', 'Produk', 'Nama Produk']);
  const priceAsliHeaders = buildHeaderCandidates(env.MASTER_PRICE_ASLI_HEADER, ['Harga Asli', 'Harga Modal', 'Modal']);
  const priceJualHeaders = buildHeaderCandidates(env.MASTER_PRICE_JUAL_HEADER, ['Harga Jual', 'Harga']);
  const resellerHeaders = buildHeaderCandidates(env.MASTER_RESELLER_HEADER, ['Daftar Reseller', 'Reseller']);

  const masterName = normalizeText(env.MASTER_SHEET_NAME || 'Master');
  if (masterName) {
    const direct = await scanMasterSheet(env, masterName, {
      productHeaders,
      priceAsliHeaders,
      priceJualHeaders,
      resellerHeaders
    });
    if (direct) return direct;
  }

  const fallback = await scanAllSheetsForMaster(env, {
    productHeaders,
    priceAsliHeaders,
    priceJualHeaders,
    resellerHeaders
  });
  return fallback || { products: [], resellers: [] };
}

async function scanMasterSheet(env, sheetName, headers) {
  try {
    const scanRange = `${sheetName}!${env.MASTER_HEADER_SCAN_RANGE || 'A1:Z200'}`;
    const scanResp = await sheetsRequest(env, `/values/${encodeURIComponent(scanRange)}`);
    const scanValues = scanResp.values || [];
    return parseMasterValues(scanValues, headers);
  } catch (err) {
    return null;
  }
}

async function scanAllSheetsForMaster(env, headers) {
  try {
    const meta = await sheetsRequest(env, '', {});
    const sheets = meta.sheets || [];
    for (let i = 0; i < sheets.length; i += 1) {
      const title = normalizeText(sheets[i]?.properties?.title || '');
      if (!title) continue;
      const result = await scanMasterSheet(env, title, headers);
      if (result && (result.products.length || result.resellers.length)) return result;
    }
  } catch (err) {
    return null;
  }
  return null;
}

function parseMasterValues(values, headers) {
  const { productHeaders, priceAsliHeaders, priceJualHeaders, resellerHeaders } = headers;
  let headerRow = -1;
  let productCol = -1;
  let priceAsliCol = -1;
  let priceJualCol = -1;
  let resellerCol = -1;

  for (let r = 0; r < values.length; r += 1) {
    const row = values[r] || [];
    for (let c = 0; c < row.length; c += 1) {
      const cell = normalizeText(row[c]).toLowerCase();
      if (matchHeader(cell, productHeaders)) {
        headerRow = r;
        productCol = c;
      }
      if (matchHeader(cell, priceAsliHeaders)) priceAsliCol = c;
      if (matchHeader(cell, priceJualHeaders)) priceJualCol = c;
      if (matchHeader(cell, resellerHeaders)) resellerCol = c;
    }
    if (headerRow != -1 && productCol != -1) break;
  }

  if (headerRow === -1 || productCol === -1) return null;

  const productMap = new Map();
  const resellerSet = new Set();

  for (let r = headerRow + 1; r < values.length; r += 1) {
    const row = values[r] || [];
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
    if (resellerCol !== -1) {
      const resellerName = normalizeText(row[resellerCol]);
      if (resellerName) resellerSet.add(resellerName);
    }
  }

  return {
    products: Array.from(productMap.values()),
    resellers: Array.from(resellerSet)
  };
}

function buildHeaderCandidates(primary, defaults) {
  const list = [];
  const add = (value) => {
    const text = normalizeText(value);
    if (!text) return;
    list.push(text.toLowerCase());
  };
  if (primary) {
    String(primary).split(',').forEach((item) => add(item));
  }
  (defaults || []).forEach((item) => add(item));
  return Array.from(new Set(list));
}

function matchHeader(cell, candidates) {
  if (!cell || !candidates || !candidates.length) return false;
  return candidates.includes(cell);
}

async function getRecord(params, env) {
  const id = normalizeText(params.get('id') || '');
  if (!id) throw new Error('ID is required');
  const { rows, map } = await getSheetValues(env);
  const idx = findRowIndexById(rows, map, id);
  if (idx === -1) throw new Error('Record not found');
  return rowToObject(rows[idx], map);
}

async function createRecord(body, env) {
  const input = body && body.data ? body.data : body;
  if (!input) throw new Error('Invalid payload');

  const updates = normalizeInput(input, { requireFields: true });
  const id = updates.id || randomId();

  const { headers, rows, map, headerRowNumber } = await getSheetValues(env);
  if (findRowIndexById(rows, map, id) !== -1) {
    throw new Error('ID already exists');
  }

  const record = mergeRecords({}, updates);
  record.id = id;
  if (!record.kodeUnik) {
    const existingRecords = rows.map((row) => rowToObject(row, map)).filter((row) => row && row.kodeUnik);
    record.kodeUnik = generateCustomerCode(record.namaKonsumen, record.tanggal, existingRecords);
  }
  record.profit = computeProfit(record.hargaJual, record.hargaAsli);

  const rowArray = buildRowArray(headers.length, map, record);
  const insertRowNumber = findInsertRowNumber(rows, map, headerRowNumber);
  const sheetId = await getSheetId(env);

  await sheetsRequest(env, '/batchUpdate', {
    method: 'POST',
    body: {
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

  const range = `${env.SHEET_NAME}!A${insertRowNumber}:${columnToLetter(headers.length)}${insertRowNumber}`;
  await sheetsRequest(env, `/values/${encodeURIComponent(range)}`, {
    method: 'PUT',
    params: { valueInputOption: 'RAW' },
    body: { values: [rowArray] }
  });

  const fcm = getFcmConfig(env);
  if (fcm.enabled && fcm.notifyOnCreate) {
    await sendFcmNotification(record, env);
  }

  return record;
}

async function updateRecord(body, env) {
  const input = body && body.data ? body.data : body;
  if (!input) throw new Error('Invalid payload');

  const updates = normalizeInput(input, { requireFields: false });
  if (!updates.id) throw new Error('ID is required');

  const { headers, rows, map, headerRowNumber } = await getSheetValues(env);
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
  const range = `${env.SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`;
  await sheetsRequest(env, `/values/${encodeURIComponent(range)}`, {
    method: 'PUT',
    params: { valueInputOption: 'RAW' },
    body: { values: [rowArray] }
  });
  return merged;
}

async function deleteRecord(body, params, env) {
  const id = normalizeText((body && body.id) || params.get('id') || '');
  if (!id) throw new Error('ID is required');
  const { rows, map, headerRowNumber } = await getSheetValues(env);
  const idx = findRowIndexById(rows, map, id);
  if (idx === -1) throw new Error('Record not found');

  const rowNumber = headerRowNumber + 1 + idx;
  const sheetId = await getSheetId(env);
  await sheetsRequest(env, '/batchUpdate', {
    method: 'POST',
    body: {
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

async function generateCodes(env, { force } = {}) {
  const { rows, map, headerRowNumber, headers } = await getSheetValues(env);
  const endColumn = columnToLetter(headers.length);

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
    const range = `${env.SHEET_NAME}!A${rowNumber}:${endColumn}${rowNumber}`;
    data.push({ range, values: [rowArray] });
  }

  if (data.length) {
    await sheetsRequest(env, '/values:batchUpdate', {
      method: 'POST',
      params: { valueInputOption: 'RAW' },
      body: { valueInputOption: 'RAW', data }
    });
  }

  return { updated, total, mode: force ? 'force' : 'missing' };
}

function mergeRecords(existing, updates) {
  return { ...existing, ...updates };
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
    timeZone: getTimeZone(),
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

function normalizeText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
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
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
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

function parseBoolean(value) {
  const str = String(value || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 'on'].includes(str);
}

function getTimeZone() {
  return 'Asia/Makassar';
}

function getFcmConfig(env) {
  const enabled = env.FCM_ENABLED !== undefined
    ? parseBoolean(env.FCM_ENABLED)
    : Boolean(env.FCM_PROJECT_ID);
  return {
    enabled,
    notifyOnCreate: parseBoolean(env.FCM_NOTIFY_ON_CREATE || '0'),
    notifyOnExpired: parseBoolean(env.FCM_NOTIFY_ON_EXPIRED || '1'),
    intervalMinutes: Number(env.FCM_NOTIFY_INTERVAL_MINUTES || 30),
    projectId: env.FCM_PROJECT_ID || '',
    topic: env.FCM_TOPIC || '',
    dryRun: parseBoolean(env.FCM_DRY_RUN || '')
  };
}

function assertFcmReady(config) {
  if (!config.projectId) {
    throw new Error('FCM_PROJECT_ID is required');
  }
  if (!config.topic) {
    throw new Error('FCM_TOPIC is required');
  }
}

async function sendFcmNotification(record, env) {
  const config = getFcmConfig(env);
  if (!config.enabled) return;
  assertFcmReady(config);
  const message = buildFcmMessage(record, 'create', config);
  return sendFcmMessage(message, env, config);
}

async function checkExpiredNotifications(env) {
  const fcm = getFcmConfig(env);
  if (!fcm.enabled || !fcm.notifyOnExpired) return;
  const now = getNowWitaDate();
  const { rows, map, headerRowNumber, headers } = await getSheetValues(env);

  for (let i = 0; i < rows.length; i += 1) {
    const record = rowToObject(rows[i], map);
    if (!isDataRow(record)) continue;
    if (!shouldNotifyExpired(record, now, fcm.intervalMinutes)) continue;

    await sendFcmExpired(record, env);

    record.lastNotifiedAt = formatDateTimeWita(now);
    record.notifyCount = (parseNumber(record.notifyCount) || 0) + 1;
    if (!record.ackStatus) record.ackStatus = 'NOTIFIED';

    const rowArray = buildRowArray(headers.length, map, record, rows[i]);
    const rowNumber = headerRowNumber + 1 + i;
    const range = `${env.SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`;
    await sheetsRequest(env, `/values/${encodeURIComponent(range)}`, {
      method: 'PUT',
      params: { valueInputOption: 'RAW' },
      body: { values: [rowArray] }
    });
  }
}

function shouldNotifyExpired(record, now, intervalMinutes) {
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
  return diffMs >= intervalMinutes * 60 * 1000;
}

function isAcked(record) {
  if (!record) return false;
  const status = normalizeText(record.ackStatus).toLowerCase();
  if (status && ['ack', 'acked', 'done', 'ok', 'confirmed'].includes(status)) return true;
  if (record.ackAt) return true;
  return false;
}

async function sendFcmExpired(record, env) {
  const config = getFcmConfig(env);
  if (!config.enabled) return;
  assertFcmReady(config);
  const message = buildFcmMessage(record, 'expired', config);
  return sendFcmMessage(message, env, config);
}

function buildFcmMessage(record, type, config) {
  const title = type === 'expired' ? 'Transaksi Expired' : 'Transaksi Baru';
  const body = type === 'expired'
    ? `${record.namaProduk || '-'} • Kode ${record.kodeUnik || '-'}`
    : `${record.namaProduk || '-'} • ${record.reseller || '-'}`;

  const data = stringifyFcmData({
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
  });

  return {
    topic: config.topic,
    notification: { title, body },
    data,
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

async function sendFcmMessage(message, env, config) {
  if (config.dryRun) {
    console.log('FCM DRY RUN:', JSON.stringify({ message }));
    return { status: 200 };
  }
  const creds = getFcmServiceAccount(env);
  const token = await getAccessToken(env, FCM_SCOPE, creds);
  const url = `https://fcm.googleapis.com/v1/projects/${config.projectId}/messages:send`;
  const resp = await postJson(url, { message }, {
    Authorization: `Bearer ${token}`
  });
  if (resp.status >= 300) {
    throw new Error(`FCM send failed (${resp.status}): ${resp.body}`);
  }
  return resp;
}

async function postJson(url, body, headers = {}) {
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers
    },
    body: JSON.stringify(body)
  });
  const text = await resp.text();
  return { status: resp.status, body: text };
}

async function ackRecord(body, params, env) {
  const code = normalizeText((body && (body.code || body.kode || body.kodeUnik)) || params.get('code') || params.get('kode') || '');
  const id = normalizeText((body && body.id) || params.get('id') || '');
  const ackBy = normalizeText((body && (body.ackBy || body.by)) || params.get('ackBy') || '');
  if (!code && !id) {
    throw new Error('Code atau ID wajib diisi');
  }

  const { rows, map, headerRowNumber, headers } = await getSheetValues(env);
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
  const range = `${env.SHEET_NAME}!A${rowNumber}:${columnToLetter(headers.length)}${rowNumber}`;
  await sheetsRequest(env, `/values/${encodeURIComponent(range)}`, {
    method: 'PUT',
    params: { valueInputOption: 'RAW' },
    body: { values: [rowArray] }
  });
  return record;
}

function getNowWitaDate() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: getTimeZone(),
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
    timeZone: getTimeZone(),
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
  const parts = str.split(' ');
  if (parts.length < 2) return null;
  const datePart = parts[0];
  const timePart = parts[1];
  if (!datePart || !timePart) return null;
  const [day, month, year] = datePart.split('/').map((v) => parseInt(v, 10));
  const [hour, minute, second] = timePart.split(':').map((v) => parseInt(v, 10));
  if (!day || !month || !year) return null;
  return makeWitaDate(year, month, day, hour || 0, minute || 0, second || 0);
}
