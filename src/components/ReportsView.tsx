import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Filter } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { exportTableToPDF, exportToCSV, exportToExcel } from '../utils/format.ts';
import type { Category, Customer, Product, Supplier, Warehouse } from '../types/erp.ts';

const REPORT_TYPES = [
  { id: 'inventory', label: 'Inventaire des produits' },
  { id: 'valuation', label: 'Valorisation du stock' },
  { id: 'low_stock', label: 'Produits en stock faible / rupture' },
  { id: 'sales', label: 'Rapport des ventes' },
  { id: 'purchases', label: 'Rapport des achats' },
  { id: 'profit', label: 'Rapport des bénéfices & marges' },
  { id: 'customer_debts', label: 'Dettes clients' },
  { id: 'supplier_debts', label: 'Dettes fournisseurs' },
  { id: 'movements', label: 'Historique mouvements produits' },
  { id: 'expenses', label: 'Dépenses opérationnelles' },
  { id: 'financial', label: 'Résumé financier global' },
];

export const ReportsView: React.FC = () => {
  const [reportType, setReportType] = useState('inventory');
  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    categoryId: '',
    productId: '',
    customerId: '',
    supplierId: '',
    warehouseId: '',
  });

  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      authFetch('/api/categories').then((r) => r.json()),
      authFetch('/api/products').then((r) => r.json()),
      authFetch('/api/customers').then((r) => r.json()),
      authFetch('/api/suppliers').then((r) => r.json()),
      authFetch('/api/warehouses').then((r) => r.json()),
    ])
      .then(([c, p, cu, s, w]) => {
        setCategories(c.categories || []);
        setProducts(p.products || []);
        setCustomers(cu.customers || []);
        setSuppliers(s.suppliers || []);
        setWarehouses(w.warehouses || []);
      })
      .catch(() => {});
  }, []);

  const loadReport = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ type: reportType });
      Object.entries(filters).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const res = await authFetch(`/api/reports?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setRows(json.rows || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, [reportType, filters]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const currentTitle = REPORT_TYPES.find((r) => r.id === reportType)?.label || 'Rapport';

  const handleExportPDF = () => {
    if (rows.length === 0) return;
    exportTableToPDF({
      title: currentTitle,
      subtitle: `${rows.length} enregistrements`,
      columns,
      rows: rows.map((r) => columns.map((c) => String(r[c] ?? ''))),
      fileName: `Rapport_${reportType}_STOCK_PRO`,
    });
  };

  const handleExportExcel = () => {
    if (rows.length === 0) return;
    exportToExcel(rows, `Rapport_${reportType}_STOCK_PRO`, currentTitle.slice(0, 30));
  };

  const handleExportCSV = () => {
    if (rows.length === 0) return;
    exportToCSV(rows, `Rapport_${reportType}_STOCK_PRO`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Rapports & Statistiques
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            11 états analytiques filtrables et exportables en PDF, Excel et CSV
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={handleExportPDF}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exporter PDF</span>
          </button>
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium disabled:opacity-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            disabled={rows.length === 0}
            onClick={handleExportCSV}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Report Type Selector */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
        {REPORT_TYPES.map((rt) => (
          <button
            key={rt.id}
            type="button"
            onClick={() => setReportType(rt.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              reportType === rt.id
                ? 'bg-teal-700 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            {rt.label}
          </button>
        ))}
      </div>

      {/* Multi-axis Filters */}
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:grid-cols-4 lg:grid-cols-7 text-xs">
        <div>
          <label className="block text-slate-500 mb-1">Date début</label>
          <input
            type="date"
            value={filters.startDate}
            onChange={(e) => setFilters({ ...filters, startDate: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          />
        </div>
        <div>
          <label className="block text-slate-500 mb-1">Date fin</label>
          <input
            type="date"
            value={filters.endDate}
            onChange={(e) => setFilters({ ...filters, endDate: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
          />
        </div>
        <div>
          <label className="block text-slate-500 mb-1">Catégorie</label>
          <select
            value={filters.categoryId}
            onChange={(e) => setFilters({ ...filters, categoryId: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
          >
            <option value="">Toutes</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-slate-500 mb-1">Produit</label>
          <select
            value={filters.productId}
            onChange={(e) => setFilters({ ...filters, productId: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
          >
            <option value="">Tous</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.sku} — {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-slate-500 mb-1">Client</label>
          <select
            value={filters.customerId}
            onChange={(e) => setFilters({ ...filters, customerId: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
          >
            <option value="">Tous</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.companyName || c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-slate-500 mb-1">Fournisseur</label>
          <select
            value={filters.supplierId}
            onChange={(e) => setFilters({ ...filters, supplierId: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
          >
            <option value="">Tous</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.companyName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-slate-500 mb-1">Entrepôt</label>
          <select
            value={filters.warehouseId}
            onChange={(e) => setFilters({ ...filters, warehouseId: e.target.value })}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
          >
            <option value="">Tous</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Results Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3 text-xs text-slate-500">
          <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-200">
            <Filter className="h-3.5 w-3.5" />
            <span>{currentTitle}</span>
          </div>
          <span className="font-mono-num">{rows.length} ligne(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-500">
              <tr>
                {columns.map((col) => (
                  <th key={col} className="px-4 py-3 font-semibold capitalize">
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="px-4 py-8 text-center text-slate-500">
                    Génération du rapport...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, columns.length)} className="px-4 py-8 text-center text-slate-500">
                    Aucune donnée disponible pour cette sélection.
                  </td>
                </tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={i} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    {columns.map((col) => {
                      const val = r[col];
                      const isNum = typeof val === 'number';
                      return (
                        <td
                          key={col}
                          className={`px-4 py-2.5 ${isNum ? 'font-mono-num font-medium' : ''}`}
                        >
                          {String(val ?? '—')}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
