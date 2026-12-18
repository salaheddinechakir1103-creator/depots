import React, { useEffect, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Barcode,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  Package,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import {
  exportTableToPDF,
  exportToExcel,
  formatDateFR,
  formatDateTimeFR,
  formatMAD,
  formatNum,
} from '../utils/format.ts';
import { BarcodeSvg } from './ui/BarcodeSvg.tsx';
import { ConfirmModal } from './ui/ConfirmModal.tsx';
import type { Category, Product, Supplier, UserProfile, Warehouse } from '../types/erp.ts';

interface ProductsViewProps {
  profile: UserProfile;
}

export const ProductsView: React.FC<ProductsViewProps> = ({ profile }) => {
  const canManage = profile.roleName === 'Administrateur' || profile.permissions.includes('products.manage');

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [stockStatus, setStockStatus] = useState<'all' | 'ok' | 'low' | 'out'>('all');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [detailProd, setDetailProd] = useState<any | null>(null);
  const [barcodeProd, setBarcodeProd] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);

  // Form state
  const [form, setForm] = useState({
    name: '',
    sku: '',
    barcode: '',
    imageUrl: '',
    categoryId: '',
    supplierId: '',
    brand: '',
    description: '',
    purchasePrice: '0',
    wholesalePrice: '0',
    retailPrice: '0',
    minSellingPrice: '0',
    currentQuantity: '0',
    minStockThreshold: '10',
    unit: 'Carton',
    warehouseId: '',
  });
  const [saving, setSaving] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [importRows, setImportRows] = useState<any[]>([]);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (categoryId) qs.set('categoryId', categoryId);
      if (stockStatus !== 'all') qs.set('stockStatus', stockStatus);

      const [pRes, cRes, sRes, wRes] = await Promise.all([
        authFetch(`/api/products?${qs.toString()}`),
        authFetch('/api/categories'),
        authFetch('/api/suppliers'),
        authFetch('/api/warehouses'),
      ]);
      const [pJson, cJson, sJson, wJson] = await Promise.all([
        pRes.json(),
        cRes.json(),
        sRes.json(),
        wRes.json(),
      ]);
      if (!pRes.ok) throw new Error(pJson.error || 'Erreur chargement produits');
      setProducts(pJson.products || []);
      setCategories(cJson.categories || []);
      setSuppliers(sJson.suppliers || []);
      setWarehouses(wJson.warehouses || []);
    } catch (err: any) {
      setError(err.message || 'Impossible de charger les produits.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [categoryId, stockStatus]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      sku: `PRD-${Date.now().toString().slice(-5)}`,
      barcode: `6111${Date.now().toString().slice(-9)}`,
      imageUrl: '',
      categoryId: categories[0]?.id ? String(categories[0].id) : '',
      supplierId: suppliers[0]?.id ? String(suppliers[0].id) : '',
      brand: '',
      description: '',
      purchasePrice: '',
      wholesalePrice: '',
      retailPrice: '',
      minSellingPrice: '',
      currentQuantity: '0',
      minStockThreshold: '10',
      unit: 'Carton',
      warehouseId: warehouses[0]?.id ? String(warehouses[0].id) : '',
    });
    setFormOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      name: p.name,
      sku: p.sku,
      barcode: p.barcode || '',
      imageUrl: p.imageUrl || '',
      categoryId: p.categoryId ? String(p.categoryId) : '',
      supplierId: p.supplierId ? String(p.supplierId) : '',
      brand: p.brand || '',
      description: p.description || '',
      purchasePrice: p.purchasePrice,
      wholesalePrice: p.wholesalePrice,
      retailPrice: p.retailPrice,
      minSellingPrice: p.minSellingPrice,
      currentQuantity: p.currentQuantity,
      minStockThreshold: p.minStockThreshold,
      unit: p.unit,
      warehouseId: warehouses[0]?.id ? String(warehouses[0].id) : '',
    });
    setFormOpen(true);
  };

  const handleImageUpload = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetch('/api/upload/image', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Échec upload image');
      setForm((prev) => ({ ...prev, imageUrl: data.url }));
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = editing ? `/api/products/${editing.id}` : '/api/products';
      const method = editing ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify({
          ...form,
          categoryId: form.categoryId ? Number(form.categoryId) : null,
          supplierId: form.supplierId ? Number(form.supplierId) : null,
          warehouseId: form.warehouseId ? Number(form.warehouseId) : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erreur sauvegarde produit');
      setFormOpen(false);
      setBanner(editing ? 'Produit mis à jour.' : 'Nouveau produit créé avec succès.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleOpenDetail = async (id: number) => {
    try {
      const res = await authFetch(`/api/products/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erreur fiche produit');
      setDetailProd(json);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/products/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Suppression impossible');
      setDeleteTarget(null);
      setBanner('Produit supprimé.');
      loadData();
    } catch (err: any) {
      setError(err.message);
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const res = await authFetch('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ name: newCatName.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setNewCatName('');
      setCatModalOpen(false);
      loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleParseImportFile = async (file: File) => {
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(firstSheet);
      setImportRows(rows);
    } catch (err: any) {
      setError("Impossible de lire le fichier Excel/CSV.");
    }
  };

  const handleConfirmImport = async () => {
    if (importRows.length === 0) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/products/import', {
        method: 'POST',
        body: JSON.stringify({ items: importRows }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erreur importation');
      setImportModalOpen(false);
      setImportRows([]);
      setBanner(`Importation terminée : ${json.createdCount} produits ajoutés, ${json.skippedCount} ignorés.`);
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode || '').toLowerCase().includes(q) ||
      (p.brand || '').toLowerCase().includes(q)
    );
  });

  const handleExportExcel = () => {
    exportToExcel(
      filteredProducts.map((p) => ({
        SKU: p.sku,
        CodeBarres: p.barcode || '',
        Nom: p.name,
        Categorie: p.categoryName || '',
        Marque: p.brand || '',
        Unite: p.unit,
        PrixAchatMAD: Number(p.purchasePrice),
        PrixGrosMAD: Number(p.wholesalePrice),
        PrixDetailMAD: Number(p.retailPrice),
        PrixMinMAD: Number(p.minSellingPrice),
        StockActuel: Number(p.currentQuantity),
        SeuilMin: Number(p.minStockThreshold),
      })),
      'Catalogue_Produits_STOCK_PRO',
      'Produits',
    );
  };

  const handleExportPDF = () => {
    exportTableToPDF({
      title: 'Catalogue des Produits & Tarifs',
      subtitle: `${filteredProducts.length} références`,
      columns: ['SKU', 'Produit', 'Catégorie', 'Prix Achat', 'Prix Gros', 'Stock', 'Seuil'],
      rows: filteredProducts.map((p) => [
        p.sku,
        p.name,
        p.categoryName || '—',
        formatMAD(p.purchasePrice),
        formatMAD(p.wholesalePrice),
        `${formatNum(p.currentQuantity)} ${p.unit}`,
        formatNum(p.minStockThreshold),
      ]),
      fileName: 'Catalogue_Produits_STOCK_PRO',
    });
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Catalogue Produits & Tarifs
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Références SKU uniques, codes-barres, tarifs gros/détail et seuils d’alerte
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>PDF</span>
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setImportModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Importer Excel/CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setCatModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Catégorie</span>
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                <span>Nouveau produit</span>
              </button>
            </>
          )}
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, SKU, marque ou code-barres..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
          />
        </div>

        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-700 dark:text-slate-200"
        >
          <option value="">Toutes catégories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {[
            { id: 'all', label: 'Tous' },
            { id: 'ok', label: 'Normal' },
            { id: 'low', label: 'Stock faible' },
            { id: 'out', label: 'Rupture' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStockStatus(tab.id as any)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                stockStatus === tab.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Product Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Produit</th>
                <th className="px-4 py-3">SKU / Code-barres</th>
                <th className="px-4 py-3">Catégorie</th>
                <th className="px-4 py-3 text-right">Achat HT</th>
                <th className="px-4 py-3 text-right">Gros HT</th>
                <th className="px-4 py-3 text-right">Stock</th>
                <th className="px-4 py-3">État</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Chargement du catalogue...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    Aucun produit trouvé pour ces critères.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const qty = Number(p.currentQuantity);
                  const th = Number(p.minStockThreshold);
                  const stateLabel = qty <= 0 ? 'Rupture' : qty <= th ? 'Stock faible' : 'Disponible';
                  const stateColor =
                    qty <= 0
                      ? 'text-red-600 dark:text-red-400'
                      : qty <= th
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400';

                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt={p.name}
                              className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 dark:border-slate-700 object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500">
                              <Package className="h-4 w-4" />
                            </div>
                          )}
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">{p.name}</div>
                            <div className="text-xs text-slate-500">
                              {p.brand || 'Sans marque'} · {p.supplierName || '—'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono-num text-xs">
                        <div className="font-semibold text-slate-800 dark:text-slate-200">{p.sku}</div>
                        <div className="text-slate-500">{p.barcode || '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{p.categoryName}</td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-700 dark:text-slate-300">
                        {formatMAD(p.purchasePrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white">
                        {formatMAD(p.wholesalePrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold text-slate-900 dark:text-white">
                        {formatNum(qty)} <span className="text-xs font-normal text-slate-500">{p.unit}</span>
                      </td>
                      <td className={`px-4 py-3 text-xs font-semibold ${stateColor}`}>{stateLabel}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Détails & historique"
                            onClick={() => handleOpenDetail(p.id)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Étiquette code-barres"
                            onClick={() => setBarcodeProd(p)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            <Barcode className="h-4 w-4" />
                          </button>
                          {canManage && (
                            <>
                              <button
                                type="button"
                                title="Modifier"
                                onClick={() => openEdit(p)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700 dark:hover:bg-slate-800 dark:hover:text-teal-400"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                title="Supprimer"
                                onClick={() => setDeleteTarget(p)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Product Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {editing ? `Modifier ${editing.sku}` : 'Ajouter un nouveau produit'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nom du produit *
                  </label>
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Référence unique (SKU) *
                  </label>
                  <input
                    required
                    value={form.sku}
                    onChange={(e) => setForm({ ...form, sku: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Code-barres (EAN / Code128)
                  </label>
                  <input
                    value={form.barcode}
                    onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Catégorie
                  </label>
                  <select
                    value={form.categoryId}
                    onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">— Sans catégorie —</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Fournisseur principal
                  </label>
                  <select
                    value={form.supplierId}
                    onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    <option value="">— Aucun —</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.companyName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Marque
                  </label>
                  <input
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Unité de mesure
                  </label>
                  <select
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {['Pièce', 'Carton', 'Pack', 'Sac', 'Bidon', 'Fardeau', 'Lot', 'Kg', 'Litre', 'Palette'].map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prix d’achat HT (MAD) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={form.purchasePrice}
                    onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prix vente en gros HT (MAD) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={form.wholesalePrice}
                    onChange={(e) => setForm({ ...form, wholesalePrice: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prix vente détail HT (MAD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.retailPrice}
                    onChange={(e) => setForm({ ...form, retailPrice: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Prix minimum autorisé (MAD)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.minSellingPrice}
                    onChange={(e) => setForm({ ...form, minSellingPrice: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                {!editing && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Quantité initiale
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={form.currentQuantity}
                        onChange={(e) => setForm({ ...form, currentQuantity: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Entrepôt initial
                      </label>
                      <select
                        value={form.warehouseId}
                        onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Seuil d’alerte minimum
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.minStockThreshold}
                    onChange={(e) => setForm({ ...form, minStockThreshold: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Image produit
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => e.target.files?.[0] && handleImageUpload(e.target.files[0])}
                    className="w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 dark:file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-medium"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-slate-200 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-medium"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Detail + Stock History Modal */}
      {detailProd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="font-mono-num text-xs text-teal-700 dark:text-teal-400">
                  {detailProd.product.sku} · Créé le {formatDateFR(detailProd.product.createdAt)}
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                  {detailProd.product.name}
                </h3>
              </div>
              <button type="button" onClick={() => setDetailProd(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4 text-sm">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500">Prix Achat</div>
                <div className="font-mono-num font-bold mt-1">{formatMAD(detailProd.product.purchasePrice)}</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500">Prix Gros</div>
                <div className="font-mono-num font-bold mt-1">{formatMAD(detailProd.product.wholesalePrice)}</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500">Prix Détail</div>
                <div className="font-mono-num font-bold mt-1">{formatMAD(detailProd.product.retailPrice)}</div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500">Stock Global</div>
                <div className="font-mono-num font-bold mt-1">
                  {formatNum(detailProd.product.currentQuantity)} {detailProd.product.unit}
                </div>
              </div>
            </div>

            <div className="mt-5">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Répartition par entrepôt
              </h4>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {detailProd.warehouseStocks.map((ws: any) => (
                  <div
                    key={ws.warehouseId}
                    className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-sm"
                  >
                    <span>
                      {ws.warehouseName} ({ws.warehouseCode})
                    </span>
                    <span className="font-mono-num font-bold">
                      {formatNum(ws.quantity)} {detailProd.product.unit}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-5">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Historique des mouvements de stock
              </h4>
              <div className="max-h-60 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Type</th>
                      <th className="px-3 py-2">Entrepôt</th>
                      <th className="px-3 py-2 text-right">Variation</th>
                      <th className="px-3 py-2 text-right">Nouveau</th>
                      <th className="px-3 py-2">Réf.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {detailProd.movements.map((m: any) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2 font-mono-num">{formatDateTimeFR(m.createdAt)}</td>
                        <td className="px-3 py-2 font-medium">{m.movementType}</td>
                        <td className="px-3 py-2">{m.warehouseName}</td>
                        <td
                          className={`px-3 py-2 text-right font-mono-num font-semibold ${
                            Number(m.quantity) >= 0 ? 'text-emerald-600' : 'text-red-600'
                          }`}
                        >
                          {Number(m.quantity) >= 0 ? `+${formatNum(m.quantity)}` : formatNum(m.quantity)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">{formatNum(m.newQuantity)}</td>
                        <td className="px-3 py-2 font-mono-num">{m.referenceNumber || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Barcode Label Generator Modal */}
      {barcodeProd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold text-slate-900 dark:text-white">Étiquette Code-Barres</h3>
              <button type="button" onClick={() => setBarcodeProd(null)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-slate-900">
              <div className="text-xs font-bold truncate">{barcodeProd.name}</div>
              <div className="text-[11px] text-slate-500 mb-2">
                {barcodeProd.sku} · {formatMAD(barcodeProd.wholesalePrice)}
              </div>
              <div className="flex justify-center">
                <BarcodeSvg value={barcodeProd.barcode || barcodeProd.sku} />
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Printer className="h-4 w-4" />
              <span>Imprimer l’étiquette</span>
            </button>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white mb-3">
              Nouvelle catégorie
            </h3>
            <form onSubmit={handleAddCategory} className="space-y-4">
              <input
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Ex : Conserves & Condiments"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCatModalOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  Créer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Excel/CSV Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Importer des produits (Excel / CSV)
              </h3>
              <button type="button" onClick={() => setImportModalOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Colonnes reconnues : <span className="font-mono-num">name/nom, sku/reference, barcode, category, brand, purchasePrice, wholesalePrice, retailPrice, quantity, unit</span>.
            </p>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => e.target.files?.[0] && handleParseImportFile(e.target.files[0])}
              className="w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-teal-700"
            />
            {importRows.length > 0 && (
              <div className="mt-4 rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-xs">
                <strong>{importRows.length}</strong> lignes détectées prêtes à être importées.
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
              >
                Fermer
              </button>
              <button
                type="button"
                disabled={importRows.length === 0 || saving}
                onClick={handleConfirmImport}
                className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {saving ? 'Importation...' : 'Lancer l’import'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Supprimer ce produit ?"
        message={`Êtes-vous sûr de vouloir supprimer "${deleteTarget?.name}" (${deleteTarget?.sku}) ? Cette action est irréversible.`}
        confirmLabel="Supprimer"
        loading={saving}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
