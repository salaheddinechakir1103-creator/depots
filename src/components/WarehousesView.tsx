import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Building2, Edit3, Plus, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatMAD, formatNum } from '../utils/format.ts';
import type { Product, UserProfile, Warehouse } from '../types/erp.ts';

interface WarehousesViewProps {
  profile: UserProfile;
}

export const WarehousesView: React.FC<WarehousesViewProps> = ({ profile }) => {
  const canManage = profile.roleName === 'Administrateur' || profile.permissions.includes('warehouses.manage');
  const canTransfer = profile.roleName === 'Administrateur' || profile.permissions.includes('stock.adjust');

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [viewMode, setViewMode] = useState<'overview' | 'compare'>('overview');

  const [whModal, setWhModal] = useState(false);
  const [editingWh, setEditingWh] = useState<Warehouse | null>(null);
  const [whForm, setWhForm] = useState({ name: '', code: '', address: '', city: '', managerName: '', phone: '' });

  const [trfModal, setTrfModal] = useState(false);
  const [trfForm, setTrfForm] = useState({
    productId: '',
    sourceWarehouseId: '',
    targetWarehouseId: '',
    quantity: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [wRes, pRes] = await Promise.all([authFetch('/api/warehouses'), authFetch('/api/products')]);
      const [wJson, pJson] = await Promise.all([wRes.json(), pRes.json()]);
      if (!wRes.ok) throw new Error(wJson.error);
      setWarehouses(wJson.warehouses || []);
      setProducts(pJson.products || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateWh = () => {
    setEditingWh(null);
    setWhForm({ name: '', code: '', address: '', city: '', managerName: '', phone: '' });
    setWhModal(true);
  };

  const openEditWh = (w: Warehouse) => {
    setEditingWh(w);
    setWhForm({
      name: w.name,
      code: w.code,
      address: w.address || '',
      city: w.city || '',
      managerName: w.managerName || '',
      phone: w.phone || '',
    });
    setWhModal(true);
  };

  const handleSaveWh = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = editingWh ? `/api/warehouses/${editingWh.id}` : '/api/warehouses';
      const method = editingWh ? 'PUT' : 'POST';
      const res = await authFetch(url, { method, body: JSON.stringify(whForm) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setWhModal(false);
      setBanner(editingWh ? 'Entrepôt mis à jour.' : 'Nouvel entrepôt créé.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openTransfer = () => {
    setTrfForm({
      productId: products[0]?.id ? String(products[0].id) : '',
      sourceWarehouseId: warehouses[0]?.id ? String(warehouses[0].id) : '',
      targetWarehouseId: warehouses[1]?.id ? String(warehouses[1].id) : warehouses[0]?.id ? String(warehouses[0].id) : '',
      quantity: '',
      notes: '',
    });
    setTrfModal(true);
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/stock/transfer', {
        method: 'POST',
        body: JSON.stringify({
          productId: Number(trfForm.productId),
          sourceWarehouseId: Number(trfForm.sourceWarehouseId),
          targetWarehouseId: Number(trfForm.targetWarehouseId),
          quantity: Number(trfForm.quantity),
          notes: trfForm.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setTrfModal(false);
      setBanner('Transfert entre entrepôts exécuté et journalisé.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Gestion Multi-Entrepôts
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Suivi indépendant des stocks par dépôt, comparaison et transferts inter-entrepôts
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setViewMode('overview')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                viewMode === 'overview' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-500'
              }`}
            >
              Entrepôts
            </button>
            <button
              type="button"
              onClick={() => setViewMode('compare')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                viewMode === 'compare' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-500'
              }`}
            >
              Comparaison des stocks
            </button>
          </div>
          {canTransfer && warehouses.length >= 2 && (
            <button
              type="button"
              onClick={openTransfer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span>Transférer du stock</span>
            </button>
          )}
          {canManage && (
            <button
              type="button"
              onClick={openCreateWh}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              <span>Nouvel entrepôt</span>
            </button>
          )}
        </div>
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

      {loading ? (
        <div className="text-sm text-slate-500 py-8 text-center">Chargement des entrepôts...</div>
      ) : viewMode === 'overview' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {warehouses.map((w) => (
            <div
              key={w.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="font-mono-num text-xs text-slate-500">
                      {w.code} · {w.city || 'Maroc'}
                      {w.isDefault ? ' · Principal' : ''}
                    </div>
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{w.name}</h3>
                  </div>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openEditWh(w)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="mt-3 text-xs text-slate-500">
                {w.address || 'Adresse non renseignée'} · Responsable : {w.managerName || '—'} · {w.phone || '—'}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 dark:border-slate-800 pt-4 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Références</div>
                  <div className="font-mono-num font-bold">{formatNum(w.distinctProducts)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Unités en stock</div>
                  <div className="font-mono-num font-bold">{formatNum(w.totalUnits)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Valorisation</div>
                  <div className="font-mono-num font-bold text-teal-700 dark:text-teal-400">
                    {formatMAD(w.valuation)}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Produit</th>
                  {warehouses.map((w) => (
                    <th key={w.id} className="px-4 py-3 text-right">
                      {w.code} ({w.city || w.name})
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right">Total Global</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 font-mono-num text-xs">{p.sku}</td>
                    <td className="px-4 py-2.5 font-medium">{p.name}</td>
                    {warehouses.map((w) => {
                      const qty = p.stockBreakdown?.find((b) => b.warehouseId === w.id)?.quantity ?? 0;
                      return (
                        <td key={w.id} className="px-4 py-2.5 text-right font-mono-num">
                          {formatNum(qty)}
                        </td>
                      );
                    })}
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold">
                      {formatNum(p.currentQuantity)} {p.unit}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create/Edit Warehouse Modal */}
      {whModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">
                {editingWh ? 'Modifier entrepôt' : 'Nouvel entrepôt'}
              </h3>
              <button type="button" onClick={() => setWhModal(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSaveWh} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-xs font-medium mb-1">Nom de l’entrepôt *</label>
                  <input
                    required
                    value={whForm.name}
                    onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Code unique *</label>
                  <input
                    required
                    value={whForm.code}
                    onChange={(e) => setWhForm({ ...whForm, code: e.target.value })}
                    placeholder="TNG-01"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Ville</label>
                  <input
                    value={whForm.city}
                    onChange={(e) => setWhForm({ ...whForm, city: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium mb-1">Adresse</label>
                  <input
                    value={whForm.address}
                    onChange={(e) => setWhForm({ ...whForm, address: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Responsable</label>
                  <input
                    value={whForm.managerName}
                    onChange={(e) => setWhForm({ ...whForm, managerName: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Téléphone</label>
                  <input
                    value={whForm.phone}
                    onChange={(e) => setWhForm({ ...whForm, phone: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setWhModal(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  {saving ? 'Enregistrement...' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Modal */}
      {trfModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">Transfert de stock entre entrepôts</h3>
              <button type="button" onClick={() => setTrfModal(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleTransfer} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Produit *</label>
                <select
                  required
                  value={trfForm.productId}
                  onChange={(e) => setTrfForm({ ...trfForm, productId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Entrepôt source *</label>
                  <select
                    required
                    value={trfForm.sourceWarehouseId}
                    onChange={(e) => setTrfForm({ ...trfForm, sourceWarehouseId: e.target.value })}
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
                  <label className="block text-xs font-medium mb-1">Entrepôt destination *</label>
                  <select
                    required
                    value={trfForm.targetWarehouseId}
                    onChange={(e) => setTrfForm({ ...trfForm, targetWarehouseId: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Quantité à transférer *</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={trfForm.quantity}
                  onChange={(e) => setTrfForm({ ...trfForm, quantity: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Note / Bon de transfert</label>
                <input
                  value={trfForm.notes}
                  onChange={(e) => setTrfForm({ ...trfForm, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setTrfModal(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
                >
                  {saving ? 'Transfert...' : 'Exécuter le transfert'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
