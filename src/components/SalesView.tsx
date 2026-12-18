import React, { useEffect, useState } from 'react';
import { Barcode, CreditCard, Download, Eye, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { exportCommercialDocumentPDF, formatDateFR, formatMAD, formatNum } from '../utils/format.ts';
import { ConfirmModal } from './ui/ConfirmModal.tsx';
import type { Customer, Product, Sale, UserProfile, Warehouse } from '../types/erp.ts';

interface SalesViewProps {
  profile: UserProfile;
}

const SALE_STATUSES = ['Brouillon', 'Confirmée', 'Payée', 'Partiellement payée', 'Impayée', 'Annulée'];

export const SalesView: React.FC<SalesViewProps> = ({ profile }) => {
  const canManage = profile.roleName === 'Administrateur' || profile.permissions.includes('sales.manage');
  const canOversell = profile.roleName === 'Administrateur' || profile.permissions.includes('sales.oversell');

  const [sales, setSales] = useState<Sale[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [barcodeScanInput, setBarcodeScanInput] = useState('');
  const [form, setForm] = useState({
    customerId: '',
    warehouseId: '',
    status: 'Confirmée',
    saleDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    discountAmount: '0',
    taxRate: '20',
    initialPayment: '0',
    paymentMethod: 'Espèces',
    allowOversell: false,
    notes: '',
    items: [] as Array<{ productId: number; quantity: number; unitPrice: number; discountPercent: number }>,
  });

  const [detailData, setDetailData] = useState<any | null>(null);
  const [payTarget, setPayTarget] = useState<Sale | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'Espèces', reference: '', notes: '' });
  const [cancelTarget, setCancelTarget] = useState<Sale | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [saRes, cuRes, whRes, prRes] = await Promise.all([
        authFetch('/api/sales'),
        authFetch('/api/customers'),
        authFetch('/api/warehouses'),
        authFetch('/api/products'),
      ]);
      const [saJ, cuJ, whJ, prJ] = await Promise.all([saRes.json(), cuRes.json(), whRes.json(), prRes.json()]);
      if (!saRes.ok) throw new Error(saJ.error);
      setSales(saJ.sales || []);
      setCustomers(cuJ.customers || []);
      setWarehouses(whJ.warehouses || []);
      setProducts(prJ.products || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreate = () => {
    const firstProd = products[0];
    setEditingId(null);
    setBarcodeScanInput('');
    setForm({
      customerId: customers[0]?.id ? String(customers[0].id) : '',
      warehouseId: warehouses[0]?.id ? String(warehouses[0].id) : '',
      status: 'Confirmée',
      saleDate: new Date().toISOString().slice(0, 10),
      dueDate: '',
      discountAmount: '0',
      taxRate: '20',
      initialPayment: '0',
      paymentMethod: 'Espèces',
      allowOversell: false,
      notes: '',
      items: firstProd
        ? [
            {
              productId: firstProd.id,
              quantity: 1,
              unitPrice: Number(firstProd.wholesalePrice),
              discountPercent: 0,
            },
          ]
        : [],
    });
    setFormOpen(true);
  };

  const openEdit = async (id: number) => {
    try {
      const res = await authFetch(`/api/sales/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const s = json.sale;
      setEditingId(id);
      setForm({
        customerId: String(s.customerId),
        warehouseId: String(s.warehouseId),
        status: s.status,
        saleDate: s.saleDate,
        dueDate: s.dueDate || '',
        discountAmount: s.discountAmount,
        taxRate: s.taxRate,
        initialPayment: '0',
        paymentMethod: 'Espèces',
        allowOversell: false,
        notes: s.notes || '',
        items: (json.items || []).map((it: any) => ({
          productId: it.productId,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          discountPercent: Number(it.discountPercent),
        })),
      });
      setFormOpen(true);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleBarcodeScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = barcodeScanInput.trim().toLowerCase();
    if (!code) return;
    const found = products.find(
      (p) => (p.barcode && p.barcode.toLowerCase() === code) || p.sku.toLowerCase() === code,
    );
    if (!found) {
      setError(`Aucun produit trouvé pour le code "${barcodeScanInput}".`);
      return;
    }
    setForm((prev) => {
      const existingIdx = prev.items.findIndex((it) => it.productId === found.id);
      if (existingIdx >= 0) {
        const copy = [...prev.items];
        copy[existingIdx] = { ...copy[existingIdx], quantity: copy[existingIdx].quantity + 1 };
        return { ...prev, items: copy };
      }
      return {
        ...prev,
        items: [
          ...prev.items,
          { productId: found.id, quantity: 1, unitPrice: Number(found.wholesalePrice), discountPercent: 0 },
        ],
      };
    });
    setBarcodeScanInput('');
  };

  const updateLine = (idx: number, patch: Partial<(typeof form.items)[0]>) => {
    setForm((prev) => {
      const copy = [...prev.items];
      copy[idx] = { ...copy[idx], ...patch };
      if (patch.productId !== undefined) {
        const prod = products.find((p) => p.id === patch.productId);
        if (prod) copy[idx].unitPrice = Number(prod.wholesalePrice);
      }
      return { ...prev, items: copy };
    });
  };

  const computeSummary = () => {
    const sub = form.items.reduce(
      (a, it) => a + it.quantity * it.unitPrice * (1 - (it.discountPercent || 0) / 100),
      0,
    );
    const disc = Math.min(sub, Number(form.discountAmount || 0));
    const tax = ((sub - disc) * Number(form.taxRate || 0)) / 100;
    return { sub, disc, tax, total: sub - disc + tax };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = editingId ? `/api/sales/${editingId}` : '/api/sales';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify({
          ...form,
          customerId: Number(form.customerId),
          warehouseId: Number(form.warehouseId),
          discountAmount: Number(form.discountAmount || 0),
          taxRate: Number(form.taxRate || 20),
          initialPayment: Number(form.initialPayment || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFormOpen(false);
      setBanner(editingId ? 'Facture mise à jour.' : 'Facture de vente créée et stock déduit.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await authFetch(`/api/sales/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setDetailData(json);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleExportPdf = (data: any) => {
    const s = data.sale;
    exportCommercialDocumentPDF({
      docTitle: 'FACTURE DE VENTE',
      docNumber: s.invoiceNumber,
      date: s.saleDate,
      dueDate: s.dueDate,
      status: s.status,
      partyLabel: 'CLIENT',
      partyName: s.customer?.companyName || s.customer?.name || 'Client',
      partyDetails: `${s.customer?.city || ''} · ${s.customer?.phone || ''} · ${s.customer?.taxId || ''}`,
      warehouseName: s.warehouse?.name || 'Entrepôt',
      items: (data.items || []).map((it: any) => ({
        sku: it.sku,
        name: it.productName,
        qty: Number(it.quantity),
        unitPrice: Number(it.unitPrice),
        discount: Number(it.discountPercent),
        total: Number(it.totalPrice),
      })),
      subtotal: Number(s.subtotal),
      discountAmount: Number(s.discountAmount),
      taxRate: Number(s.taxRate),
      taxAmount: Number(s.taxAmount),
      totalAmount: Number(s.totalAmount),
      paidAmount: Number(s.paidAmount),
      notes: s.notes,
    });
  };

  const handleCancelSale = async () => {
    if (!cancelTarget) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/sales/${cancelTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'Annulée' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setCancelTarget(null);
      setBanner(`Facture ${cancelTarget.invoiceNumber} annulée et stock réintégré.`);
      loadData();
    } catch (err: any) {
      setError(err.message);
      setCancelTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const handleRegisterPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          paymentType: 'CLIENT',
          saleId: payTarget.id,
          amount: Number(payForm.amount),
          paymentMethod: payForm.paymentMethod,
          reference: payForm.reference,
          notes: payForm.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPayTarget(null);
      setBanner(`Encaissement enregistré sur ${payTarget.invoiceNumber}.`);
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const filtered = sales.filter((s) => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        s.invoiceNumber.toLowerCase().includes(q) ||
        (s.customerName || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const summary = computeSummary();

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Gestion des Ventes & Facturation
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Factures clients, scan code-barres, paiements partiels et déduction automatique du stock
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>Nouvelle facture</span>
          </button>
        )}
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par N° facture ou client..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
        >
          <option value="all">Tous statuts</option>
          {SALE_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-3">N° Facture</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Client</th>
                <th className="px-4 py-3">Entrepôt</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Total TTC</th>
                <th className="px-4 py-3 text-right">Encaissé</th>
                <th className="px-4 py-3 text-right">Reste dû</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Chargement...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                    Aucune facture trouvée.
                  </td>
                </tr>
              ) : (
                filtered.map((s) => {
                  const remaining = Math.max(0, Number(s.totalAmount) - Number(s.paidAmount));
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono-num font-semibold">{s.invoiceNumber}</td>
                      <td className="px-4 py-3 font-mono-num text-xs">{formatDateFR(s.saleDate)}</td>
                      <td className="px-4 py-3 font-medium">{s.customerName}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">{s.warehouseName}</td>
                      <td
                        className={`px-4 py-3 text-xs font-semibold ${
                          s.status === 'Payée'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : s.status === 'Impayée' || s.status === 'Annulée'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {s.status}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold">
                        {formatMAD(s.totalAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-emerald-600 dark:text-emerald-400">
                        {formatMAD(s.paidAmount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num font-medium">
                        {formatMAD(remaining)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Voir / PDF"
                            onClick={() => openDetail(s.id)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {canManage && s.status !== 'Annulée' && (
                            <>
                              {remaining > 0.01 && s.status !== 'Brouillon' && (
                                <button
                                  type="button"
                                  title="Encaisser un paiement"
                                  onClick={() => {
                                    setPayTarget(s);
                                    setPayForm({
                                      amount: remaining.toFixed(2),
                                      paymentMethod: 'Espèces',
                                      reference: '',
                                      notes: '',
                                    });
                                  }}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700 dark:hover:bg-slate-800"
                                >
                                  <CreditCard className="h-4 w-4" />
                                </button>
                              )}
                              {s.status === 'Brouillon' && (
                                <button
                                  type="button"
                                  title="Modifier le brouillon"
                                  onClick={() => openEdit(s.id)}
                                  className="rounded-lg px-2 py-1 text-xs font-medium text-teal-700 hover:bg-teal-50"
                                >
                                  Éditer
                                </button>
                              )}
                              <button
                                type="button"
                                title="Annuler la facture"
                                onClick={() => setCancelTarget(s)}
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

      {/* Create/Edit Sale Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-4xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-lg font-bold">
                {editingId ? 'Modifier la facture' : 'Nouvelle facture de vente'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Client *</label>
                  <select
                    required
                    value={form.customerId}
                    onChange={(e) => setForm({ ...form, customerId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName || c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Entrepôt d’expédition *</label>
                  <select
                    required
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
                <div>
                  <label className="block text-xs font-medium mb-1">Statut *</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {SALE_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Date facture *</label>
                  <input
                    type="date"
                    required
                    value={form.saleDate}
                    onChange={(e) => setForm({ ...form, saleDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Barcode scanner input */}
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2">
                <Barcode className="h-4 w-4 text-teal-700" />
                <input
                  value={barcodeScanInput}
                  onChange={(e) => setBarcodeScanInput(e.target.value)}
                  onKeyDown={handleBarcodeScan}
                  placeholder="Scanner un code-barres ou saisir un SKU + Entrée pour ajouter..."
                  className="flex-1 bg-transparent text-sm focus:outline-none font-mono-num"
                />
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold">Lignes de facturation</span>
                  <button
                    type="button"
                    onClick={() => {
                      const p = products[0];
                      if (!p) return;
                      setForm((prev) => ({
                        ...prev,
                        items: [
                          ...prev.items,
                          { productId: p.id, quantity: 1, unitPrice: Number(p.wholesalePrice), discountPercent: 0 },
                        ],
                      }));
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Ajouter article</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {form.items.map((it, idx) => {
                    const selectedProd = products.find((p) => p.id === it.productId);
                    const whQty =
                      selectedProd?.stockBreakdown?.find((b) => b.warehouseId === Number(form.warehouseId))
                        ?.quantity ?? Number(selectedProd?.currentQuantity ?? 0);
                    return (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                        <select
                          value={it.productId}
                          onChange={(e) => updateLine(idx, { productId: Number(e.target.value) })}
                          className="col-span-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                        >
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.sku} — {p.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={it.quantity}
                          onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                          title={`Stock entrepôt : ${whQty}`}
                          className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono-num"
                        />
                        <input
                          type="number"
                          step="0.01"
                          value={it.unitPrice}
                          onChange={(e) => updateLine(idx, { unitPrice: Number(e.target.value) })}
                          className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono-num"
                        />
                        <div className="col-span-2 text-right font-mono-num font-semibold">
                          {formatMAD(it.quantity * it.unitPrice * (1 - (it.discountPercent || 0) / 100))}
                          <div className="text-[10px] text-slate-400">Dispo: {formatNum(whQty)}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== idx) }))
                          }
                          className="col-span-1 text-red-500 hover:text-red-700"
                        >
                          <X className="h-4 w-4 mx-auto" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Remise (MAD)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.discountAmount}
                    onChange={(e) => setForm({ ...form, discountAmount: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">TVA (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.taxRate}
                    onChange={(e) => setForm({ ...form, taxRate: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                {!editingId && (
                  <>
                    <div>
                      <label className="block text-xs font-medium mb-1">Montant encaissé (MAD)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={form.initialPayment}
                        onChange={(e) => setForm({ ...form, initialPayment: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Mode paiement</label>
                      <select
                        value={form.paymentMethod}
                        onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        {['Espèces', 'Chèque', 'Virement bancaire', 'Effet de commerce', 'Carte bancaire'].map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

              {canOversell && (
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.allowOversell}
                    onChange={(e) => setForm({ ...form, allowOversell: e.target.checked })}
                  />
                  <span>Autoriser exceptionnellement la vente au-delà du stock disponible</span>
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-4">
                <div className="text-sm">
                  Sous-total HT : <strong className="font-mono-num">{formatMAD(summary.sub)}</strong> · TVA :{' '}
                  <strong className="font-mono-num">{formatMAD(summary.tax)}</strong> · Total TTC :{' '}
                  <strong className="font-mono-num text-teal-700 dark:text-teal-400 text-base">
                    {formatMAD(summary.total)}
                  </strong>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    disabled={saving || form.items.length === 0}
                    className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {saving ? 'Validation...' : 'Valider la facture'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail / Print / PDF Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="font-mono-num text-xs text-teal-700 dark:text-teal-400">
                  {detailData.sale.invoiceNumber} · {formatDateFR(detailData.sale.saleDate)}
                </div>
                <h3 className="font-display text-lg font-bold mt-0.5">
                  {detailData.sale.customer?.companyName || detailData.sale.customer?.name}
                </h3>
                <div className="text-xs text-slate-500">
                  Entrepôt : {detailData.sale.warehouse?.name} · Statut : {detailData.sale.status}
                </div>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => handleExportPdf(detailData)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Facture PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimer</span>
                </button>
                <button type="button" onClick={() => setDetailData(null)} className="p-1 text-slate-400">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <table className="mt-4 w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                <tr>
                  <th className="px-3 py-2">SKU</th>
                  <th className="px-3 py-2">Produit</th>
                  <th className="px-3 py-2 text-right">Qté</th>
                  <th className="px-3 py-2 text-right">PU HT</th>
                  <th className="px-3 py-2 text-right">Total HT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {detailData.items.map((it: any) => (
                  <tr key={it.id}>
                    <td className="px-3 py-2 font-mono-num">{it.sku}</td>
                    <td className="px-3 py-2 font-medium">{it.productName}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{formatNum(it.quantity)}</td>
                    <td className="px-3 py-2 text-right font-mono-num">{formatMAD(it.unitPrice)}</td>
                    <td className="px-3 py-2 text-right font-mono-num font-semibold">{formatMAD(it.totalPrice)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-4 flex flex-col items-end gap-1 text-sm border-t border-slate-200 dark:border-slate-800 pt-3">
              <div>Sous-total HT : <span className="font-mono-num font-semibold">{formatMAD(detailData.sale.subtotal)}</span></div>
              <div>TVA : <span className="font-mono-num">{formatMAD(detailData.sale.taxAmount)}</span></div>
              <div className="text-base font-bold">Total TTC : <span className="font-mono-num text-teal-700 dark:text-teal-400">{formatMAD(detailData.sale.totalAmount)}</span></div>
              <div className="text-xs text-slate-500">Encaissé : <span className="font-mono-num">{formatMAD(detailData.sale.paidAmount)}</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <h3 className="font-display text-base font-bold mb-3">
              Encaisser · {payTarget.invoiceNumber}
            </h3>
            <form onSubmit={handleRegisterPayment} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Montant (MAD) *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={payForm.amount}
                  onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Mode de paiement</label>
                <select
                  value={payForm.paymentMethod}
                  onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {['Espèces', 'Chèque', 'Virement bancaire', 'Effet de commerce', 'Carte bancaire'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Référence</label>
                <input
                  value={payForm.reference}
                  onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  Valider l’encaissement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(cancelTarget)}
        title="Annuler cette facture ?"
        message={`L'annulation de ${cancelTarget?.invoiceNumber} réintégrera automatiquement les quantités vendues en stock.`}
        confirmLabel="Annuler la facture"
        loading={saving}
        onConfirm={handleCancelSale}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
};
