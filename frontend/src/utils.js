export function normalizeDateInput(value) {
  if (!value) return '';
  const str = String(value).trim();
  if (!str) return '';
  const parts = str.split(/[-/]/);
  if (parts.length !== 3) return '';
  let day = 0;
  let month = 0;
  let year = 0;
  if (parts[0].length === 4) {
    year = toInt(parts[0]);
    month = toInt(parts[1]);
    day = toInt(parts[2]);
  } else {
    day = toInt(parts[0]);
    month = toInt(parts[1]);
    year = toInt(parts[2]);
  }
  if (!day || !month || !year) return '';
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return '';
  return formatDate(date);
}

export function formatDate(date) {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = String(date.getFullYear());
  return `${day}/${month}/${year}`;
}

export function parseDateObj(value) {
  if (!value) return null;
  if (Object.prototype.toString.call(value) === '[object Date]' && !Number.isNaN(value.getTime())) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const str = String(value).trim();
  if (!str) return null;
  const parts = str.split(/[-/]/);
  if (parts.length !== 3) return null;
  let day = 0;
  let month = 0;
  let year = 0;
  if (parts[0].length === 4) {
    year = toInt(parts[0]);
    month = toInt(parts[1]);
    day = toInt(parts[2]);
  } else {
    day = toInt(parts[0]);
    month = toInt(parts[1]);
    year = toInt(parts[2]);
  }
  if (!day || !month || !year) return null;
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function toInputDate(value) {
  if (!value) return '';
  const date = parseDateObj(value);
  if (!date) return '';
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayWITA() {
  const str = new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Makassar' });
  return parseDateObj(str);
}

export function getExpiryStatus(expiredDateStr) {
  if (!expiredDateStr) return 'Active';
  const today = getTodayWITA();
  const expired = parseDateObj(expiredDateStr);
  if (!today || !expired) return 'Active';
  const diffDays = Math.floor((expired - today) / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return 'Expired';
  if (diffDays <= 3) return 'Soon';
  return 'Active';
}

export function parseMoneyInput(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Math.floor(value);
  const cleaned = String(value).trim().replace(/[^0-9-]/g, '');
  if (cleaned === '' || cleaned === '-') return null;
  const n = parseInt(cleaned, 10);
  return Number.isNaN(n) ? null : n;
}

export function formatMoney(value) {
  if (value === null || value === undefined || value === '') return '-';
  const n = Number(value);
  if (Number.isNaN(n)) return '-';
  return new Intl.NumberFormat('id-ID').format(n);
}

export function toQuery(params) {
  const query = new URLSearchParams();
  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      query.set(key, String(value));
    }
  });
  return query.toString();
}

function toInt(value) {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? 0 : n;
}
