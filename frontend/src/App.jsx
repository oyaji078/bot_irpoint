import { useEffect, useMemo, useRef, useState } from 'react';
import { apiCreate, apiDelete, apiList, apiMeta, apiNotifyNow, apiUpdate } from './api';
import {
  formatMoney,
  getExpiryStatus,
  normalizeDateInput,
  parseDateObj,
  parseMoneyInput,
  toInputDate
} from './utils';

  const emptyForm = {
    id: '',
    tanggal: '',
    namaProduk: '',
    hargaAsli: '',
  hargaJual: '',
  reseller: '',
  namaKonsumen: '',
  email: '',
  kodeUnik: '',
  tanggalExpired: ''
};

const csvColumns = [
  { key: 'tanggal', label: 'Tanggal' },
  { key: 'namaProduk', label: 'Nama Produk' },
  { key: 'hargaAsli', label: 'Harga Asli' },
  { key: 'hargaJual', label: 'Harga Jual' },
  { key: 'reseller', label: 'Reseller' },
  { key: 'namaKonsumen', label: 'Nama Konsumen' },
  { key: 'email', label: 'Email' },
  { key: 'kodeUnik', label: 'Kode Unik' },
  { key: 'tanggalExpired', label: 'Tanggal Expired' },
  { key: 'profit', label: 'Selisih (Profit)' },
  { key: 'id', label: 'ID' }
];

export default function App() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState({
    q: '',
    reseller: '',
    date: '',
    expDate: ''
  });
  const [pendingFilters, setPendingFilters] = useState(filters);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [modalOpen, setModalOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailRecord, setDetailRecord] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [mode, setMode] = useState('create');
  const [toasts, setToasts] = useState([]);
  const [meta, setMeta] = useState({ products: [], resellers: [] });
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notifying, setNotifying] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    fetchData();
  }, [filters]);

  useEffect(() => {
    fetchMeta();
  }, []);

  async function fetchData() {
    setLoading(true);
    try {
      console.info('Fetching list', filters);
      const data = await apiList(filters);
      const list = Array.isArray(data) ? data : [];
      setRecords(list.slice().reverse());
      pushToast('success', 'Data diperbarui');
    } catch (err) {
      console.error(err);
      pushToast('error', err.message || 'Gagal memuat data');
    } finally {
      setLoading(false);
    }
  }

  async function fetchMeta() {
    try {
      const data = await apiMeta();
      setMeta({
        products: Array.isArray(data?.products)
          ? data.products.map((item) => (typeof item === 'string' ? { name: item, hargaAsli: 0, hargaJual: 0 } : item))
          : [],
        resellers: Array.isArray(data?.resellers) ? data.resellers : []
      });
    } catch (err) {
      console.warn('Meta fetch failed', err);
    }
  }

  function pushToast(type, message) {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 4000);
  }

  const resellerOptions = useMemo(() => {
    if (meta.resellers.length) return meta.resellers;
    const set = new Set();
    records.forEach((item) => {
      if (item.reseller) set.add(item.reseller);
    });
    return Array.from(set).sort();
  }, [meta.resellers, records]);

  const productOptions = useMemo(() => {
    if (meta.products.length) return meta.products.map((item) => item.name);
    const set = new Set();
    records.forEach((item) => {
      if (item.namaProduk) set.add(item.namaProduk);
    });
    return Array.from(set).sort();
  }, [meta.products, records]);

  const productMap = useMemo(() => {
    const map = new Map();
    meta.products.forEach((item) => {
      if (item && item.name) {
        map.set(item.name, item);
      }
    });
    return map;
  }, [meta.products]);

  useEffect(() => {
    if (!form.namaProduk) return;
    const product = productMap.get(form.namaProduk);
    if (!product) return;
    setForm((prev) => {
      const hargaAsli = product.hargaAsli ?? 0;
      const hargaJual = product.hargaJual ?? 0;
      if (prev.hargaAsli === hargaAsli && prev.hargaJual === hargaJual) return prev;
      return { ...prev, hargaAsli, hargaJual };
    });
  }, [form.namaProduk, productMap]);

  const report = useMemo(() => {
    let totalOmzet = 0;
    let totalModal = 0;
    let totalProfit = 0;
    const resellerMap = new Map();

    records.forEach((item) => {
      const hargaJual = Number(item.hargaJual ?? 0) || 0;
      const hargaAsli = Number(item.hargaAsli ?? 0) || 0;
      const profit = Number(item.profit ?? (hargaJual - hargaAsli)) || 0;
      totalOmzet += hargaJual;
      totalModal += hargaAsli;
      totalProfit += profit;

      const name = (item.reseller || '').trim();
      if (name) {
        if (!resellerMap.has(name)) {
          resellerMap.set(name, { name, count: 0, omzet: 0, profit: 0 });
        }
        const entry = resellerMap.get(name);
        entry.count += 1;
        entry.omzet += hargaJual;
        entry.profit += profit;
      }
    });

    const resellerList = Array.from(resellerMap.values()).sort((a, b) => b.count - a.count);

    return {
      totalData: records.length,
      totalOmzet,
      totalModal,
      totalProfit,
      resellerCount: resellerList.length,
      resellerList
    };
  }, [records]);

  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const pagedRecords = useMemo(() => {
    const start = (page - 1) * pageSize;
    return records.slice(start, start + pageSize);
  }, [records, page, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  function applyFilters() {
    setFilters({
      q: pendingFilters.q.trim(),
      reseller: pendingFilters.reseller.trim(),
      date: normalizeDateInput(pendingFilters.date),
      expDate: normalizeDateInput(pendingFilters.expDate)
    });
    setPage(1);
  }

  function resetFilters() {
    setPendingFilters({ q: '', reseller: '', date: '', expDate: '' });
    setFilters({ q: '', reseller: '', date: '', expDate: '' });
    setPage(1);
  }

  function openCreate() {
    setMode('create');
    setForm(emptyForm);
    setFormError('');
    setModalOpen(true);
  }

  function openEdit(record) {
    setMode('edit');
    setForm({
      id: record.id || '',
      tanggal: record.tanggal || '',
      namaProduk: record.namaProduk || '',
      hargaAsli: record.hargaAsli ?? '',
      hargaJual: record.hargaJual ?? '',
      reseller: record.reseller || '',
      namaKonsumen: record.namaKonsumen || '',
      email: record.email || '',
      kodeUnik: record.kodeUnik || '',
      tanggalExpired: record.tanggalExpired || ''
    });
    setFormError('');
    setModalOpen(true);
  }

  function openDetail(record) {
    setDetailRecord(record);
    setDetailOpen(true);
  }

  function openDuplicate(record) {
    setMode('create');
    setForm({
      id: '',
      tanggal: record.tanggal || '',
      namaProduk: record.namaProduk || '',
      hargaAsli: record.hargaAsli ?? '',
      hargaJual: record.hargaJual ?? '',
      reseller: record.reseller || '',
      namaKonsumen: record.namaKonsumen || '',
      email: record.email || '',
      kodeUnik: record.kodeUnik || '',
      tanggalExpired: record.tanggalExpired || ''
    });
    setFormError('');
    setModalOpen(true);
  }

  async function handleDelete(record) {
    if (!record.id) return;
    if (!window.confirm(`Hapus transaksi ${record.namaProduk || record.id}?`)) return;

    try {
      console.info('Deleting', record.id);
      await apiDelete(record.id);
      pushToast('success', 'Data dihapus');
      await Promise.all([fetchData(), fetchMeta()]);
    } catch (err) {
      console.error(err);
      pushToast('error', err.message || 'Gagal menghapus');
    }
  }

  function updateForm(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function computeProfit() {
    const jual = parseMoneyInput(form.hargaJual) || 0;
    const asli = parseMoneyInput(form.hargaAsli) || 0;
    return jual - asli;
  }

  function validateForm() {
    const tanggal = normalizeDateInput(form.tanggal);
    if (!tanggal) return 'Tanggal wajib diisi (dd/mm/yyyy)';
    if (!form.namaProduk.trim()) return 'Nama produk wajib diisi';
    if (!form.reseller.trim()) return 'Reseller wajib diisi';
    if (!form.namaKonsumen.trim()) return 'Nama konsumen wajib diisi';
    const expired = normalizeDateInput(form.tanggalExpired);
    if (expired) {
      const start = parseDateObj(tanggal);
      const end = parseDateObj(expired);
      if (start && end && end < start) return 'Expired harus >= tanggal transaksi';
    }
    return '';
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) return;
    const error = validateForm();
    if (error) {
      setFormError(error);
      pushToast('error', error);
      return;
    }
    setFormError('');
    submittingRef.current = true;
    setSubmitting(true);

    const payload = {
      id: form.id || undefined,
      tanggal: normalizeDateInput(form.tanggal),
      namaProduk: form.namaProduk.trim(),
      hargaAsli: parseMoneyInput(form.hargaAsli) ?? 0,
      hargaJual: parseMoneyInput(form.hargaJual) ?? 0,
      reseller: form.reseller.trim(),
      namaKonsumen: form.namaKonsumen.trim(),
      email: form.email.trim(),
      kodeUnik: form.kodeUnik.trim(),
      tanggalExpired: normalizeDateInput(form.tanggalExpired)
    };

    try {
      if (mode === 'edit') {
        console.info('Updating', payload);
        await apiUpdate(payload);
        pushToast('success', 'Data diperbarui');
      } else {
        console.info('Creating', payload);
        await apiCreate(payload);
        pushToast('success', 'Data ditambahkan');
      }
      setModalOpen(false);
      await Promise.all([fetchData(), fetchMeta()]);
    } catch (err) {
      console.error(err);
      pushToast('error', err.message || 'Gagal menyimpan');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleNotifyNow() {
    if (notifying) return;
    setNotifying(true);
    try {
      await apiNotifyNow();
      pushToast('success', 'Notif dikirim');
    } catch (err) {
      console.error(err);
      pushToast('error', err.message || 'Gagal kirim notif');
    } finally {
      setNotifying(false);
    }
  }

  function exportCsv() {
    if (!records.length) {
      pushToast('error', 'Tidak ada data untuk diexport');
      return;
    }
    const header = csvColumns.map((col) => col.label).join(',');
    const rows = records.map((record) => {
      return csvColumns
        .map((col) => csvEscape(record[col.key]))
        .join(',');
    });
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `penjualan-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="app">
      <header className="header">
        <div className="title">
          <h1>Admin Penjualan</h1>
          <p>Kelola transaksi, reseller, dan status expired dalam satu tempat.</p>
        </div>
        <div className="action-group">
          <button className="btn btn-ghost" onClick={handleNotifyNow} disabled={notifying}>
            {notifying ? 'Mengirim...' : 'Test Notify'}
          </button>
          <button className="btn btn-ghost" onClick={exportCsv}>Export CSV</button>
          <button className="btn btn-primary" onClick={openCreate}>Tambah Transaksi</button>
        </div>
      </header>

      <section className="card">
        <div className="filters">
          <div className="field">
            <label>Produk</label>
            <select
              value={pendingFilters.q}
              onChange={(event) => updatePending('q', event.target.value)}
            >
              <option value="">Semua Produk</option>
              {productOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Reseller</label>
            <select
              value={pendingFilters.reseller}
              onChange={(event) => updatePending('reseller', event.target.value)}
            >
              <option value="">Semua</option>
              {resellerOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Tanggal</label>
            <input
              type="date"
              value={pendingFilters.date}
              onChange={(event) => updatePending('date', event.target.value)}
            />
          </div>
          <div className="field">
            <label>Tanggal Expired</label>
            <input
              type="date"
              value={pendingFilters.expDate}
              onChange={(event) => updatePending('expDate', event.target.value)}
            />
          </div>
          <div className="field">
            <label>Aksi</label>
            <div className="action-group">
              <button className="btn btn-primary" onClick={applyFilters}>Apply</button>
              <button className="btn btn-ghost" onClick={resetFilters}>Reset</button>
            </div>
          </div>
        </div>

        <div className="helper">
          {loading ? 'Memuat data...' : `Menampilkan ${records.length} data sesuai filter`}
        </div>

        <div className="report-grid">
          <div className="report-card">
            <div className="report-label">Total Data</div>
            <div className="report-value">{report.totalData}</div>
          </div>
          <div className="report-card">
            <div className="report-label">Total Omzet</div>
            <div className="report-value">{formatMoney(report.totalOmzet)}</div>
          </div>
          <div className="report-card">
            <div className="report-label">Total Modal</div>
            <div className="report-value">{formatMoney(report.totalModal)}</div>
          </div>
          <div className="report-card">
            <div className="report-label">Total Profit</div>
            <div className="report-value">{formatMoney(report.totalProfit)}</div>
          </div>
          <div className="report-card">
            <div className="report-label">Total Reseller</div>
            <div className="report-value">{report.resellerCount}</div>
          </div>
          <div className="report-card report-card-wide">
            <div className="report-label">Daftar Reseller</div>
            <div className="chip-group">
              {report.resellerList.length ? (
                report.resellerList.map((item) => (
                  <span key={item.name} className="chip">
                    {item.name} ({item.count}) - {formatMoney(item.profit)}
                  </span>
                ))
              ) : (
                <span className="helper">Belum ada reseller</span>
              )}
            </div>
          </div>
        </div>

        <div className="table-wrap" style={{ marginTop: '16px' }}>
          <table className="table">
            <thead>
              <tr>
                <th className="col-no">No</th>
                <th className="col-tanggal">Tanggal</th>
                <th className="col-produk">Produk</th>
                <th className="col-reseller">Reseller</th>
                <th className="col-konsumen">Konsumen</th>
                <th className="col-harga">Harga Asli</th>
                <th className="col-harga">Harga Jual</th>
                <th className="col-profit">Profit</th>
                <th className="col-expired">Expired</th>
                <th className="col-status">Status</th>
                <th className="col-aksi">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {pagedRecords.map((record, idx) => {
                const status = getExpiryStatus(record.tanggalExpired);
                const rowKey = record.id || `row-${(page - 1) * pageSize + idx}`;
                return (
                  <tr key={rowKey}>
                    <td className="col-no">{(page - 1) * pageSize + idx + 1}</td>
                    <td className="col-tanggal">{record.tanggal || '-'}</td>
                    <td className="col-produk">
                      <span className="cell-ellipsis" title={`${record.namaProduk || '-'}${record.id ? ` (ID: ${record.id})` : ''}`}>
                        {record.namaProduk || '-'}
                      </span>
                    </td>
                    <td className="col-reseller">
                      <span className="cell-ellipsis" title={record.reseller || '-'}>
                        {record.reseller || '-'}
                      </span>
                    </td>
                    <td className="col-konsumen">
                      <span className="cell-ellipsis" title={record.namaKonsumen || '-'}>
                        {record.namaKonsumen || '-'}
                      </span>
                    </td>
                    <td className="col-harga">{formatMoney(record.hargaAsli)}</td>
                    <td className="col-harga">{formatMoney(record.hargaJual)}</td>
                    <td className="col-profit">{formatMoney(record.profit)}</td>
                    <td className="col-expired">{record.tanggalExpired || '-'}</td>
                    <td className="col-status">
                      <span className={`badge ${status.toLowerCase()}`}>{status}</span>
                    </td>
                    <td className="col-aksi">
                      <div className="row-actions">
                        <button className="btn btn-ghost" onClick={() => openDetail(record)}>Detail</button>
                        <button className="btn btn-ghost" onClick={() => openEdit(record)}>Edit</button>
                        <button className="btn btn-ghost" onClick={() => openDuplicate(record)}>Duplicate</button>
                        <button className="btn btn-danger" onClick={() => handleDelete(record)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!pagedRecords.length && !loading && (
                <tr>
                  <td colSpan="11">Tidak ada data.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="pagination">
          <div className="action-group">
            <button
              className="btn btn-ghost"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
            >
              Prev
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
            >
              Next
            </button>
          </div>
          <div className="action-group">
            <div className="helper">Halaman {page} / {totalPages}</div>
            <select
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
            >
              {[10, 20, 50].map((size) => (
                <option key={size} value={size}>{size} / halaman</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {modalOpen && (
        <div className="modal-backdrop" onClick={() => setModalOpen(false)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <h2>{mode === 'edit' ? 'Edit Transaksi' : 'Tambah Transaksi'}</h2>
            <form onSubmit={handleSubmit}>
              <div className="form-grid">
                <div className="field">
                  <label>Tanggal *</label>
                  <input
                    type="date"
                    value={toInputDate(form.tanggal)}
                    onChange={(event) => updateForm('tanggal', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Nama Produk *</label>
                  <select
                    value={form.namaProduk}
                    onChange={(event) => updateForm('namaProduk', event.target.value)}
                  >
                    <option value="">Pilih produk</option>
                    {productOptions.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Harga Asli</label>
                  <input value={formatMoney(form.hargaAsli)} readOnly />
                </div>
                <div className="field">
                  <label>Harga Jual</label>
                  <input value={formatMoney(form.hargaJual)} readOnly />
                </div>
                <div className="field">
                  <label>Profit</label>
                  <input value={formatMoney(computeProfit())} readOnly />
                </div>
                <div className="field">
                  <label>Reseller *</label>
                  <select
                    value={form.reseller}
                    onChange={(event) => updateForm('reseller', event.target.value)}
                  >
                    <option value="">Pilih reseller</option>
                    {resellerOptions.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Nama Konsumen</label>
                  <input
                    value={form.namaKonsumen}
                    onChange={(event) => updateForm('namaKonsumen', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Email</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => updateForm('email', event.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Kode Unik</label>
                  <input
                    value={form.kodeUnik}
                    placeholder="Otomatis"
                    readOnly
                  />
                </div>
                <div className="field">
                  <label>Tanggal Expired</label>
                  <input
                    type="date"
                    value={toInputDate(form.tanggalExpired)}
                    onChange={(event) => updateForm('tanggalExpired', event.target.value)}
                  />
                </div>
              </div>
              {formError && (
                <div className="form-error">
                  {formError}
                </div>
              )}
              <div className="modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)}>Batal</button>
                <button type="submit" className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>
                  {submitting ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detailOpen && detailRecord && (
        <div className="modal-backdrop" onClick={() => setDetailOpen(false)}>
          <div className="modal modal-detail" onClick={(event) => event.stopPropagation()}>
            <div className="detail-header">
              <div>
                <h2>Detail Transaksi</h2>
                <p className="helper">ID: {detailRecord.id || '-'}</p>
              </div>
              <div className="detail-status">
                <span className={`badge ${getExpiryStatus(detailRecord.tanggalExpired).toLowerCase()}`}>
                  {getExpiryStatus(detailRecord.tanggalExpired)}
                </span>
              </div>
            </div>

            <div className="detail-grid">
              <div className="detail-row">
                <div className="detail-label">Tanggal</div>
                <div className="detail-value">{detailRecord.tanggal || '-'}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Tanggal Expired</div>
                <div className="detail-value">{detailRecord.tanggalExpired || '-'}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Produk</div>
                <div className="detail-value">{detailRecord.namaProduk || '-'}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Reseller</div>
                <div className="detail-value">{detailRecord.reseller || '-'}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Harga Asli</div>
                <div className="detail-value">{formatMoney(detailRecord.hargaAsli)}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Harga Jual</div>
                <div className="detail-value">{formatMoney(detailRecord.hargaJual)}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Profit</div>
                <div className="detail-value">{formatMoney(detailRecord.profit)}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Nama Konsumen</div>
                <div className="detail-value">{detailRecord.namaKonsumen || '-'}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Email</div>
                <div className="detail-value">{detailRecord.email || '-'}</div>
              </div>
              <div className="detail-row">
                <div className="detail-label">Kode Unik</div>
                <div className="detail-value">{detailRecord.kodeUnik || '-'}</div>
              </div>
            </div>

            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setDetailOpen(false)}>Tutup</button>
            </div>
          </div>
        </div>
      )}

      <div className="toast-stack">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.type}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );

  function updatePending(field, value) {
    setPendingFilters((prev) => ({ ...prev, [field]: value }));
  }
}

function csvEscape(value) {
  if (value === null || value === undefined) return '""';
  const str = String(value).replace(/"/g, '""');
  return `"${str}"`;
}
