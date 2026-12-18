import React, { useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, Download, Eye, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { exportCommercialDocumentPDF, formatDateFR, formatMAD, formatNum } from '../utils/format.ts';
import { ConfirmModal } from './ui/ConfirmModal.tsx';
import type { Product, Purchase, Supplier, UserProfile, Warehouse } from '../types/erp.ts';

interface PurchasesViewProps {
  profile: UserProfile;
}

const PURCHASE_STATUSES = ['Brouillon', 'En attente', 'Confirmé', 'Reçu', 'Partiellement reçu', 'Annulé'];

export const PurchasesView: React.FC<PurchasesViewProps> = ({ profile }) => {
  const canManage = profile.roleName === 'Administrateur' || profile.permissions.includes('purchases.manage');

  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  // Create/Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({
    supplierId: '',
    warehouseId: '',
    status: 'Confirmé',
    purchaseDate: new Date().toISOString().slice(0, 10),
    dueDate: '',
    discountAmount: '0',
    taxRate: '20',
    initialPayment: '0',
    paymentMethod: 'Virement bancaire',
    notes: '',
    items: [] as Array<{ productId: number; quantity: number; receivedQuantity: number; unitPrice: number; discountPercent: number }>,
  });

  // Detail & Payment Modals
  const [detailData, setDetailData] = useState<any | null>(null);
  const [payTarget, setPayTarget] = useState<Purchase | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'Virement bancaire', reference: '', notes: '' });
  const [cancelTarget, setCancelTarget] = useState<Purchase | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [puRes, suRes, whRes, prRes] = await Promise.all([
        authFetch('/api/purchases'),
        authFetch('/api/suppliers'),
        authFetch('/api/warehouses'),
        authFetch('/api/products'),
      ]);
      const [puJ, suJ, whJ, prJ] = await Promise.all([puRes.json(), suRes.json(), whRes.json(), prRes.json()]);
      if (!puRes.ok) throw new Error(puJ.error);
      setPurchases(puJ.purchases || []);
      setSuppliers(suJ.suppliers || []);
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
    setForm({
      supplierId: suppliers[0]?.id ? String(suppliers[0].id) : '',
      warehouseId: warehouses[0]?.id ? String(warehouses[0].id) : '',
      status: 'Confirmé',
      purchaseDate: new Date().toISOString().slice(0, 10),
      dueDate: '',
      discountAmount: '0',
      taxRate: '20',
      initialPayment: '0',
      paymentMethod: 'Virement bancaire',
      notes: '',
      items: firstProd
        ? [
            {
              productId: firstProd.id,
              quantity: 10,
              receivedQuantity: 10,
              unitPrice: Number(firstProd.purchasePrice),
              discountPercent: 0,
            },
          ]
        : [],
    });
    setFormOpen(true);
  };

  const openEdit = async (id: number) => {
    try {
      const res = await authFetch(`/api/purchases/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      const p = json.purchase;
      setEditingId(id);
      setForm({
        supplierId: String(p.supplierId),
        warehouseId: String(p.warehouseId),
        status: p.status,
        purchaseDate: p.purchaseDate,
        dueDate: p.dueDate || '',
        discountAmount: p.discountAmount,
        taxRate: p.taxRate,
        initialPayment: '0',
        paymentMethod: 'Virement bancaire',
        notes: p.notes || '',
        items: (json.items || []).map((it: any) => ({
          productId: it.productId,
          quantity: Number(it.quantity),
          receivedQuantity: Number(it.receivedQuantity),
          unitPrice: Number(it.unitPrice),
          discountPercent: Number(it.discountPercent),
        })),
      });
      setFormOpen(true);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const addLineItem = () => {
    const firstProd = products[0];
    if (!firstProd) return;
    setForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          productId: firstProd.id,
          quantity: 1,
          receivedQuantity: 1,
          unitPrice: Number(firstProd.purchasePrice),
          discountPercent: 0,
        },
      ],
    }));
  };

  const updateLine = (idx: number, patch: Partial<(typeof form.items)[0]>) => {
    setForm((prev) => {
      const copy = [...prev.items];
      copy[idx] = { ...copy[idx], ...patch };
      if (patch.productId !== undefined) {
        const prod = products.find((p) => p.id === patch.productId);
        if (prod) copy[idx].unitPrice = Number(prod.purchasePrice);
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
      const url = editingId ? `/api/purchases/${editingId}` : '/api/purchases';
      const method = editingId ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        body: JSON.stringify({
          ...form,
          supplierId: Number(form.supplierId),
          warehouseId: Number(form.warehouseId),
          discountAmount: Number(form.discountAmount || 0),
          taxRate: Number(form.taxRate || 20),
          initialPayment: Number(form.initialPayment || 0),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFormOpen(false);
      setBanner(editingId ? 'Achat mis à jour et stock synchronisé.' : 'Bon d’achat créé avec succès.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await authFetch(`/api/purchases/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setDetailData(json);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleExportPdf = (data: any) => {
    const p = data.purchase;
    exportCommercialDocumentPDF({
      docTitle: "BON D'ACHAT",
      docNumber: p.purchaseNumber,
      date: p.purchaseDate,
      dueDate: p.dueDate,
      status: p.status,
      partyLabel: 'FOURNISSEUR',
      partyName: p.supplier?.companyName || 'Fournisseur',
      partyDetails: `${p.supplier?.city || ''} · ${p.supplier?.phone || ''} · ${p.supplier?.taxId || ''}`,
      warehouseName: p.warehouse?.name || 'Entrepôt',
      items: (data.items || []).map((it: any) => ({
        sku: it.sku,
        name: it.productName,
        qty: Number(it.quantity),
        unitPrice: Number(it.unitPrice),
        discount: Number(it.discountPercent),
        total: Number(it.totalPrice),
      })),
      subtotal: Number(p.subtotal),
      discountAmount: Number(p.discountAmount),
      taxRate: Number(p.taxRate),
      taxAmount: Number(p.taxAmount),
      totalAmount: Number(p.totalAmount),
      paidAmount: Number(p.paidAmount),
      notes: p.notes,
    });
  };

  const handleCancelPurchase = async () => {
    if (!cancelTarget) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/purchases/${cancelTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'Annulé' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setCancelTarget(null);
      setBanner(`Achat ${cancelTarget.purchaseNumber} annulé et mouvements de stock contrepassés.`);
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
          paymentType: 'FOURNISSEUR',
          purchaseId: payTarget.id,
          amount: Number(payForm.amount),
          paymentMethod: payForm.paymentMethod,
          reference: payForm.reference,
          notes: payForm.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setPayTarget(null);
      setBanner(`Paiement enregistré sur ${payTarget.purchaseNumber}.`);
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const filtered = purchases.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.purchaseNumber.toLowerCase().includes(q) ||
        (p.supplierName || '').toLowerCase().includes(q)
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
            Gestion des Achats & Réceptions
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Les achats confirmés ou reçus incrémentent le stock automatiquement sans doublons
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>Nouveau bon d’achat</span>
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
            placeholder="Rechercher par N° achat ou fournisseur..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
        >
          <option value="all">Tous statuts</option>
          {PURCHASE_STATUSES.map((st) => (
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
                <th className="px-4 py-3">N° Achat</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Fournisseur</th>
                <th className="px-4 py-3">Entrepôt</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3 text-right">Total TTC</th>
                <th className="px-4 py-3 text-right">Réglé</th>
                <th className="px-4 py-3">Paiement</th>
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
                    Aucun achat trouvé.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-mono-num font-semibold">{p.purchaseNumber}</td>
                    <td className="px-4 py-3 font-mono-num text-xs">{formatDateFR(p.purchaseDate)}</td>
                    <td className="px-4 py-3 font-medium">{p.supplierName}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{p.warehouseName}</td>
                    <td className="px-4 py-3 text-xs font-semibold">{p.status}</td>
                    <td className="px-4 py-3 text-right font-mono-num font-semibold">
                      {formatMAD(p.totalAmount)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num text-emerald-600 dark:text-emerald-400">
                      {formatMAD(p.paidAmount)}
                    </td>
                    <td className="px-4 py-3 text-xs">{p.paymentStatus}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Voir / PDF"
                          onClick={() => openDetail(p.id)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        {canManage && p.status !== 'Annulé' && (
                          <>
                            <button
                              type="button"
                              title="Enregistrer un règlement"
                              onClick={() => {
                                const rem = Math.max(0, Number(p.totalAmount) - Number(p.paidAmount));
                                setPayTarget(p);
                                setPayForm({
                                  amount: rem.toFixed(2),
                                  paymentMethod: 'Virement bancaire',
                                  reference: '',
                                  notes: '',
                                });
                              }}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700 dark:hover:bg-slate-800"
                            >
                              <CreditCard className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Modifier / Réceptionner"
                              onClick={() => openEdit(p.id)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700 dark:hover:bg-slate-800"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Annuler l'achat"
                              onClick={() => setCancelTarget(p)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create / Edit Purchase Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-4xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-lg font-bold">
                {editingId ? 'Modifier / Réceptionner le bon d’achat' : 'Créer un bon d’achat'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)}>
                <X className="h-5 w-5 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Fournisseur *</label>
                  <select
                    required
                    value={form.supplierId}
                    onChange={(e) => setForm({ ...form, supplierId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.companyName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Entrepôt de réception *</label>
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
                    {PURCHASE_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Date d’achat *</label>
                  <input
                    type="date"
                    required
                    value={form.purchaseDate}
                    onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold">Articles commandés</span>
                  <button
                    type="button"
                    onClick={addLineItem}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-xs font-medium hover:bg-slate-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Ajouter ligne</span>
                  </button>
                </div>

                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {form.items.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center text-xs">
                      <select
                        value={it.productId}
                        onChange={(e) => updateLine(idx, { productId: Number(e.target.value) })}
                        className="col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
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
                        onChange={(e) =>
                          updateLine(idx, {
                            quantity: Number(e.target.value),
                            receivedQuantity: Number(e.target.value),
                          })
                        }
                        placeholder="Qté"
                        className="col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono-num"
                      />
                      {form.status === 'Partiellement reçu' && (
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          max={it.quantity}
                          value={it.receivedQuantity}
                          onChange={(e) => updateLine(idx, { receivedQuantity: Number(e.target.value) })}
                          title="Quantité reçue"
                          placeholder="Reçue"
                          className="col-span-2 rounded-lg border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono-num"
                        />
                      )}
                      <input
                        type="number"
                        step="0.01"
                        value={it.unitPrice}
                        onChange={(e) => updateLine(idx, { unitPrice: Number(e.target.value) })}
                        placeholder="PU HT"
                        className={`${
                          form.status === 'Partiellement reçu' ? 'col-span-2' : 'col-span-3'
                        } rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 font-mono-num`}
                      />
                      <div className="col-span-2 text-right font-mono-num font-semibold">
                        {formatMAD(it.quantity * it.unitPrice * (1 - (it.discountPercent || 0) / 100))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({ ...prev, items: prev.items.filter((_, i) => i !== idx) }))
                        }
                        className="col-span-1 text-center text-red-500 hover:text-red-700"
                      >
                        <X className="h-4 w-4 mx-auto" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <label className="block text-xs font-medium mb-1">Remise globale (MAD)</label>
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
                      <label className="block text-xs font-medium mb-1">Acompte payé (MAD)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={form.initialPayment}
                        onChange={(e) => setForm({ ...form, initialPayment: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">Mode règlement</label>
                      <select
                        value={form.paymentMethod}
                        onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                        className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                      >
                        {['Virement bancaire', 'Espèces', 'Chèque', 'Effet de commerce'].map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>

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
                    {saving ? 'Traitement...' : 'Enregistrer'}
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
                  {detailData.purchase.purchaseNumber} · {formatDateFR(detailData.purchase.purchaseDate)}
                </div>
                <h3 className="font-display text-lg font-bold mt-0.5">
                  {detailData.purchase.supplier?.companyName}
                </h3>
                <div className="text-xs text-slate-500">
                  Entrepôt : {detailData.purchase.warehouse?.name} · Statut : {detailData.purchase.status}
                </div>
              </div>
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => handleExportPdf(detailData)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exporter PDF</span>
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
                  <th className="px-3 py-2">Article</th>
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
              <div>Sous-total HT : <span className="font-mono-num font-semibold">{formatMAD(detailData.purchase.subtotal)}</span></div>
              <div>TVA : <span className="font-mono-num">{formatMAD(detailData.purchase.taxAmount)}</span></div>
              <div className="text-base font-bold">Total TTC : <span className="font-mono-num text-teal-700 dark:text-teal-400">{formatMAD(detailData.purchase.totalAmount)}</span></div>
              <div className="text-xs text-slate-500">Réglé : <span className="font-mono-num">{formatMAD(detailData.purchase.paidAmount)}</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <h3 className="font-display text-base font-bold mb-3">
              Régler le fournisseur · {payTarget.purchaseNumber}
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
                  {['Virement bancaire', 'Espèces', 'Chèque', 'Effet de commerce'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Référence (N° chèque / virement)</label>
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
                  Enregistrer le paiement
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(cancelTarget)}
        title="Annuler cet achat ?"
        message={`L'annulation de ${cancelTarget?.purchaseNumber} contrepassera automatiquement les entrées de stock associées.`}
        confirmLabel="Annuler l'achat"
        loading={saving}
        onConfirm={handleCancelPurchase}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
};
