const SPREADSHEET_ID = '1UdeU5t9OEnp_Ez2iQLIS_kxjnpV7YyyEIQ45ElRfyzI';
const SHEET_NAME = 'Transaksi';
const TZ = 'Asia/Makassar';
const DEFAULT_ALLOWED_ORIGIN = 'http://localhost:5173';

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

function doGet(e) {
  return handleRequest(e);
}

function doPost(e) {
  return handleRequest(e);
}

function handleRequest(e) {
  const action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action).toLowerCase() : '';

  if (isPreflight(e)) {
    return respond({ success: true, message: 'preflight' }, e);
  }

  if (!isAuthorized(e)) {
    return respondError(401, 'Unauthorized', e);
  }

  try {
    if (action === 'list') {
      return respond({ success: true, data: listRecords(e) }, e);
    }
    if (action === 'meta') {
      return respond({ success: true, data: getMeta(e) }, e);
    }
    if (action === 'get') {
      return respond({ success: true, data: getRecord(e) }, e);
    }
    if (action === 'create') {
      return respond({ success: true, data: createRecord(e) }, e);
    }
    if (action === 'update') {
      return respond({ success: true, data: updateRecord(e) }, e);
    }
    if (action === 'delete') {
      return respond({ success: true, data: deleteRecord(e) }, e);
    }
    if (action === 'ack') {
      return respond({ success: true, data: ackRecord(e) }, e);
    }

    return respondError(400, 'Unknown action', e);
  } catch (err) {
    Logger.log('Error: ' + err + '\nStack: ' + (err && err.stack ? err.stack : ''));
    return respondError(500, err && err.message ? err.message : 'Server error', e);
  }
}

function isPreflight(e) {
  const acrm = getHeader(e, 'access-control-request-method');
  return !!acrm;
}

function isAuthorized(e) {
  const apiKey = getHeader(e, 'x-api-key') || getApiKeyParam(e);
  const storedKey = getApiKey();
  return apiKey && storedKey && apiKey === storedKey;
}

function getApiKey() {
  return PropertiesService.getScriptProperties().getProperty('API_KEY');
}

function getApiKeyParam(e) {
  if (!e || !e.parameter) return '';
  return e.parameter.apiKey || e.parameter.api_key || e.parameter.key || '';
}

function getAllowedOrigin() {
  const fromProps = PropertiesService.getScriptProperties().getProperty('ALLOWED_ORIGIN');
  return fromProps || DEFAULT_ALLOWED_ORIGIN;
}

function getHeader(e, name) {
  if (!e || !e.headers) return '';
  const target = String(name).toLowerCase();
  for (var key in e.headers) {
    if (Object.prototype.hasOwnProperty.call(e.headers, key)) {
      if (String(key).toLowerCase() === target) {
        return e.headers[key];
      }
    }
  }
  return '';
}

function respond(payload, e) {
  const output = ContentService.createTextOutput(JSON.stringify(payload));
  output.setMimeType(ContentService.MimeType.JSON);

  const origin = getHeader(e, 'origin');
  const allowed = getAllowedOrigin();
  const allowOrigin = pickAllowedOrigin(origin, allowed);

  output.setHeader('Access-Control-Allow-Origin', allowOrigin);
  output.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  output.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-KEY');
  output.setHeader('Access-Control-Max-Age', '3600');
  output.setHeader('Vary', 'Origin');
  return output;
}

function respondError(status, message, e) {
  return respond({ success: false, status: status, error: message }, e);
}

function pickAllowedOrigin(origin, allowed) {
  if (!allowed) return '';
  if (allowed === '*') return '*';
  const list = String(allowed).split(',').map(function (v) { return v.trim(); }).filter(Boolean);
  if (!origin) return list[0] || allowed;
  for (var i = 0; i < list.length; i++) {
    if (origin === list[i]) return origin;
  }
  return list[0] || allowed;
}

function listRecords(e) {
  const sheet = getSheet();
  const headerMap = getHeaderMap(sheet);
  const rows = getAllRows(sheet, headerMap);

  const from = parseDateObj(e && e.parameter ? e.parameter.from : '');
  const to = parseDateObj(e && e.parameter ? e.parameter.to : '');
  const expFrom = parseDateObj(e && e.parameter ? e.parameter.expFrom : '');
  const expTo = parseDateObj(e && e.parameter ? e.parameter.expTo : '');
  const dateExact = parseDateObj(e && e.parameter ? e.parameter.date : '');
  const expDateExact = parseDateObj(e && e.parameter ? e.parameter.expDate : '');
  const reseller = normalizeText(e && e.parameter ? e.parameter.reseller : '').toLowerCase();
  const q = normalizeText(e && e.parameter ? e.parameter.q : '').toLowerCase();

  var filtered = rows.filter(function (record) {
    if (dateExact) {
      const tExact = parseDateObj(record.tanggal);
      if (!tExact || tExact.getTime() !== dateExact.getTime()) return false;
    }
    if (from || to) {
      const t = parseDateObj(record.tanggal);
      if (from && (!t || t < from)) return false;
      if (to && (!t || t > to)) return false;
    }
    if (expDateExact) {
      const tExpExact = parseDateObj(record.tanggalExpired);
      if (!tExpExact || tExpExact.getTime() !== expDateExact.getTime()) return false;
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
      const hay = (record.namaProduk + ' ' + record.reseller).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  return filtered;
}

function getMeta(e) {
  const sheet = getSheet();
  const headerMap = getHeaderMap(sheet);
  const rows = getAllRows(sheet, headerMap);
  const productSet = {};
  const resellerSet = {};

  rows.forEach(function (record) {
    if (record.namaProduk) productSet[record.namaProduk] = true;
    if (record.reseller) resellerSet[record.reseller] = true;
  });

  return {
    products: Object.keys(productSet).sort(),
    resellers: Object.keys(resellerSet).sort()
  };
}

function getRecord(e) {
  const id = normalizeText(e && e.parameter ? e.parameter.id : '');
  if (!id) throw new Error('ID is required');

  const sheet = getSheet();
  const headerMap = getHeaderMap(sheet);
  const rowIndex = findRowById(sheet, headerMap, id);
  if (!rowIndex) throw new Error('Record not found');

  const row = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0];
  return rowToObject(row, headerMap);
}

function createRecord(e) {
  const payload = getJsonBody(e);
  const input = payload && payload.data ? payload.data : payload;
  if (!input) throw new Error('Invalid payload');

  const updates = normalizeInput(input, { requireFields: true });
  var id = updates.id ? updates.id : Utilities.getUuid();

  const sheet = getSheet();
  const headerMap = getHeaderMap(sheet);
  if (findRowById(sheet, headerMap, id)) {
    throw new Error('ID already exists');
  }

  const record = mergeRecords({}, updates);
  record.id = id;
  record.profit = computeProfit(record.hargaJual, record.hargaAsli);

  const row = buildRowArray(sheet.getLastColumn(), headerMap, record);
  sheet.appendRow(row);

  Logger.log('Created ID: ' + id);
  return record;
}

function updateRecord(e) {
  const payload = getJsonBody(e);
  const input = payload && payload.data ? payload.data : payload;
  if (!input) throw new Error('Invalid payload');

  const updates = normalizeInput(input, { requireFields: false });
  if (!updates.id) throw new Error('ID is required');

  const sheet = getSheet();
  const headerMap = getHeaderMap(sheet);
  const rowIndex = findRowById(sheet, headerMap, updates.id);
  if (!rowIndex) throw new Error('Record not found');

  const existingRow = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0];
  const existing = rowToObject(existingRow, headerMap);

  const merged = mergeRecords(existing, updates);
  if (!merged.kodeUnik && merged.namaKonsumen) {
    const existingRows = getAllRows(sheet, headerMap)
      .map(function (row) { return row; })
      .filter(function (row, idx) { return idx !== (rowIndex - 2); });
    var existingRecords = existingRows
      .map(function (row) { return row; })
      .filter(function (row) { return row && row.kodeUnik; });
    merged.kodeUnik = generateCustomerCode(merged.namaKonsumen, merged.tanggal, existingRecords);
  }
  validateRecord(merged);
  merged.profit = computeProfit(merged.hargaJual, merged.hargaAsli);

  const updatedRow = buildRowArray(sheet.getLastColumn(), headerMap, merged, existingRow);
  sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).setValues([updatedRow]);

  Logger.log('Updated ID: ' + updates.id);
  return merged;
}

function deleteRecord(e) {
  const payload = getJsonBody(e);
  const input = payload && payload.data ? payload.data : payload;
  const id = normalizeText(input && input.id ? input.id : (e && e.parameter ? e.parameter.id : ''));
  if (!id) throw new Error('ID is required');

  const sheet = getSheet();
  const headerMap = getHeaderMap(sheet);
  const rowIndex = findRowById(sheet, headerMap, id);
  if (!rowIndex) throw new Error('Record not found');

  sheet.deleteRow(rowIndex);
  Logger.log('Deleted ID: ' + id);
  return { id: id };
}

function ackRecord(e) {
  const payload = getJsonBody(e);
  const input = payload && payload.data ? payload.data : payload;
  const params = e && e.parameter ? e.parameter : {};
  const code = normalizeText((input && (input.code || input.kode || input.kodeUnik)) || params.code || params.kode || '');
  const id = normalizeText((input && input.id) || params.id || '');
  const ackBy = normalizeText((input && (input.ackBy || input.by)) || params.ackBy || '');

  if (!code && !id) throw new Error('Code atau ID wajib diisi');

  const sheet = getSheet();
  const headerMap = getHeaderMap(sheet);
  let rowIndex = null;

  if (id) {
    rowIndex = findRowById(sheet, headerMap, id);
  }

  if (!rowIndex && code) {
    const lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      const values = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
      for (var i = 0; i < values.length; i++) {
        const record = rowToObject(values[i], headerMap);
        if (normalizeText(record.kodeUnik) === code) {
          rowIndex = i + 2;
          break;
        }
      }
    }
  }

  if (!rowIndex) throw new Error('Record not found');

  const existingRow = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0];
  const record = rowToObject(existingRow, headerMap);
  record.ackStatus = 'ACK';
  record.ackBy = ackBy || record.ackBy || '';
  record.ackAt = nowWITA();

  const updatedRow = buildRowArray(sheet.getLastColumn(), headerMap, record, existingRow);
  sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).setValues([updatedRow]);
  return record;
}

function mergeRecords(existing, updates) {
  const merged = Object.assign({}, existing);
  for (var key in updates) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      merged[key] = updates[key];
    }
  }
  return merged;
}

function generateCustomerCode(name, tanggal, existingRecords) {
  var initials = getInitials(name) || 'xx';
  var date = parseDateObj(tanggal) || new Date();
  var datePart = formatDateCompact(date);
  var prefix = initials + '-' + datePart + '-';
  var max = 0;
  (existingRecords || []).forEach(function (row) {
    var code = normalizeText(row.kodeUnik);
    if (!code || code.indexOf(prefix) !== 0) return;
    var tail = code.slice(prefix.length);
    var num = parseInt(tail, 10);
    if (!isNaN(num) && num > max) max = num;
  });
  var next = padNumber(max + 1, 6);
  return prefix + next;
}

function getInitials(name) {
  var parts = normalizeText(name).split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  return parts.map(function (part) { return part[0]; }).join('').toLowerCase();
}

function formatDateCompact(date) {
  var year = date.getFullYear();
  var month = String(date.getMonth() + 1).padStart(2, '0');
  var day = String(date.getDate()).padStart(2, '0');
  return '' + year + month + day;
}

function padNumber(value, length) {
  var str = String(value);
  while (str.length < length) {
    str = '0' + str;
  }
  return str;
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
  if (isNaN(n)) return null;
  return n;
}

function parseMoney(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Math.floor(value);
  const cleaned = String(value).trim().replace(/[^0-9-]/g, '');
  if (cleaned === '' || cleaned === '-') return null;
  const n = parseInt(cleaned, 10);
  return isNaN(n) ? null : n;
}

function computeProfit(hargaJual, hargaAsli) {
  const jual = (hargaJual === null || hargaJual === undefined) ? 0 : hargaJual;
  const asli = (hargaAsli === null || hargaAsli === undefined) ? 0 : hargaAsli;
  return jual - asli;
}

function parseDateID(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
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
  if (isNaN(date.getTime())) return '';
  return formatDateID(date);
}

function formatDateID(date) {
  return Utilities.formatDate(date, TZ, 'dd/MM/yyyy');
}

function parseDateObj(value) {
  if (!value) return null;
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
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
  if (isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function nowWITA() {
  return Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm:ss');
}

function normalizeText(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function getSheet() {
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('Sheet not found: ' + SHEET_NAME);
  return sheet;
}

function getHeaderMap(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol === 0) {
    const headers = getAllHeaders();
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    return buildHeaderMap(headers);
  }
  var headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var map = buildHeaderMap(headerRow);
  var missing = getMissingHeaders(map);
  if (missing.length) {
    var result = upsertHeaders(sheet, headerRow, missing);
    return result.map;
  }
  return map;
}

function buildHeaderMap(headerRow) {
  var map = {};
  for (var i = 0; i < headerRow.length; i++) {
    var name = String(headerRow[i]).trim();
    if (name) map[name] = i;
  }
  return map;
}

function getAllHeaders() {
  var headers = [];
  for (var key in COLS) {
    if (Object.prototype.hasOwnProperty.call(COLS, key)) {
      headers.push(COLS[key]);
    }
  }
  return headers;
}

function getMissingHeaders(map) {
  var missing = [];
  for (var key in COLS) {
    if (Object.prototype.hasOwnProperty.call(COLS, key)) {
      var colName = COLS[key];
      if (map[colName] === undefined) missing.push(colName);
    }
  }
  return missing;
}

function upsertHeaders(sheet, headerRow, missing) {
  var updated = headerRow.slice();
  var remaining = missing.slice();
  for (var i = 0; i < updated.length && remaining.length; i++) {
    if (!String(updated[i]).trim()) {
      updated[i] = remaining.shift();
    }
  }
  if (remaining.length) {
    updated = updated.concat(remaining);
  }
  sheet.getRange(1, 1, 1, updated.length).setValues([updated]);
  return { headers: updated, map: buildHeaderMap(updated) };
}

function getAllRows(sheet, headerMap) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();
  var rows = [];
  for (var i = 0; i < values.length; i++) {
    const row = values[i];
    if (isRowEmpty(row)) continue;
    rows.push(rowToObject(row, headerMap));
  }
  return rows;
}

function isRowEmpty(row) {
  for (var i = 0; i < row.length; i++) {
    if (row[i] !== '' && row[i] !== null) return false;
  }
  return true;
}

function rowToObject(row, headerMap) {
  const obj = {
    id: normalizeText(row[headerMap[COLS.id]]),
    tanggal: normalizeCellDate(row[headerMap[COLS.tanggal]]),
    namaProduk: normalizeText(row[headerMap[COLS.namaProduk]]),
    hargaAsli: normalizeCellNumber(row[headerMap[COLS.hargaAsli]]),
    hargaJual: normalizeCellNumber(row[headerMap[COLS.hargaJual]]),
    reseller: normalizeText(row[headerMap[COLS.reseller]]),
    namaKonsumen: normalizeText(row[headerMap[COLS.namaKonsumen]]),
    email: normalizeText(row[headerMap[COLS.email]]),
    kodeUnik: normalizeText(row[headerMap[COLS.kodeUnik]]),
    tanggalExpired: normalizeCellDate(row[headerMap[COLS.tanggalExpired]]),
    profit: normalizeCellNumber(row[headerMap[COLS.profit]]),
    ackStatus: normalizeText(row[headerMap[COLS.ackStatus]]),
    ackBy: normalizeText(row[headerMap[COLS.ackBy]]),
    ackAt: normalizeText(row[headerMap[COLS.ackAt]]),
    lastNotifiedAt: normalizeText(row[headerMap[COLS.lastNotifiedAt]]),
    notifyCount: normalizeCellNumber(row[headerMap[COLS.notifyCount]])
  };
  return obj;
}

function normalizeCellDate(value) {
  if (!value) return '';
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return formatDateID(value);
  }
  return parseDateID(value);
}

function normalizeCellNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Math.floor(value);
  return parseMoney(value);
}

function buildRowArray(lastCol, headerMap, record, existingRow) {
  const row = existingRow ? existingRow.slice() : new Array(lastCol).fill('');
  setCell(row, headerMap, COLS.id, record.id);
  setCell(row, headerMap, COLS.tanggal, record.tanggal || '');
  setCell(row, headerMap, COLS.namaProduk, record.namaProduk || '');
  setCell(row, headerMap, COLS.hargaAsli, record.hargaAsli === null || record.hargaAsli === undefined ? '' : record.hargaAsli);
  setCell(row, headerMap, COLS.hargaJual, record.hargaJual === null || record.hargaJual === undefined ? '' : record.hargaJual);
  setCell(row, headerMap, COLS.reseller, record.reseller || '');
  setCell(row, headerMap, COLS.namaKonsumen, record.namaKonsumen || '');
  setCell(row, headerMap, COLS.email, record.email || '');
  setCell(row, headerMap, COLS.kodeUnik, record.kodeUnik || '');
  setCell(row, headerMap, COLS.tanggalExpired, record.tanggalExpired || '');
  setCell(row, headerMap, COLS.profit, record.profit === null || record.profit === undefined ? '' : record.profit);
  setCell(row, headerMap, COLS.ackStatus, record.ackStatus || '');
  setCell(row, headerMap, COLS.ackBy, record.ackBy || '');
  setCell(row, headerMap, COLS.ackAt, record.ackAt || '');
  setCell(row, headerMap, COLS.lastNotifiedAt, record.lastNotifiedAt || '');
  setCell(row, headerMap, COLS.notifyCount, record.notifyCount === null || record.notifyCount === undefined ? '' : record.notifyCount);
  return row;
}

function setCell(row, headerMap, colName, value) {
  const idx = headerMap[colName];
  if (idx === undefined) return;
  row[idx] = value;
}

function findRowById(sheet, headerMap, id) {
  const idx = headerMap[COLS.id];
  if (idx === undefined) return null;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const range = sheet.getRange(2, idx + 1, lastRow - 1, 1);
  const finder = range.createTextFinder(id).matchEntireCell(true).findNext();
  if (!finder) return null;
  return finder.getRow();
}

function getJsonBody(e) {
  if (!e || !e.postData || !e.postData.contents) return {};
  try {
    return JSON.parse(e.postData.contents);
  } catch (err) {
    return {};
  }
}
