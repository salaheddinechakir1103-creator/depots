import React, { useEffect, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, RefreshCw, SlidersHorizontal, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateTimeFR, formatMAD, formatNum } from '../utils/format.ts';
import type { Product, UserProfile, Warehouse } from '../types/erp.ts';

interface StockViewProps {
  profile: UserProfile;
}

export const StockView: React.FC<StockViewProps> = ({ profile }) => {
  const canAdjust = profile.roleName === 'Administrateur' || profile.permissions.includes('stock.adjust');

  const [tab, setTab] = useState<'movements' | 'valuation' | 'alerts'>('movements');
  const [movements, setMovements] = useState<any[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [typeFilter, setTypeFilter] = useState('all');
  const [whFilter, setWhFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjForm, setAdjForm] = useState({
    productId: '',
    warehouseId: '',
    actionType: 'ENTREE',
    quantity: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (typeFilter !== 'all') qs.set('movementType', typeFilter);
      if (whFilter) qs.set('warehouseId', whFilter);

      const [mRes, pRes, wRes] = await Promise.all([
        authFetch(`/api/stock/movements?${qs.toString()}`),
        authFetch('/api/products'),
        authFetch('/api/warehouses'),
      ]);
      const [mJson, pJson, wJson] = await Promise.all([mRes.json(), pRes.json(), wRes.json()]);
      if (!mRes.ok) throw new Error(mJson.error);
      setMovements(mJson.movements || []);
      setProducts(pJson.products || []);
      setWarehouses(wJson.warehouses || []);
    } catch (err: any) {
      setError(err.message || 'Erreur chargement du stock');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [typeFilter, whFilter]);

  const openAdjust = (defaultType = 'ENTREE', prodId?: number) => {
    setAdjForm({
      productId: prodId ? String(prodId) : products[0]?.id ? String(products[0].id) : '',
      warehouseId: warehouses[0]?.id ? String(warehouses[0].id) : '',
      actionType: defaultType,
      quantity: '',
      notes: '',
    });
    setAdjustOpen(true);
  };

  const handleSaveAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/stock/adjust', {
        method: 'POST',
        body: JSON.stringify({
          productId: Number(adjForm.productId),
          warehouseId: Number(adjForm.warehouseId),
          actionType: adjForm.actionType,
          quantity: Number(adjForm.quantity),
          notes: adjForm.notes,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Échec ajustement stock');
      setAdjustOpen(false);
      setBanner('Mouvement de stock enregistré avec traçabilité complète.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const alertProducts = products.filter((p) => Number(p.currentQuantity) <= Number(p.minStockThreshold));
  const totalStockPurchaseVal = products.reduce(
    (a, p) => a + Number(p.currentQuantity) * Number(p.purchasePrice),
    0,
  );
  const totalStockWholesaleVal = products.reduce(
    (a, p) => a + Number(p.currentQuantity) * Number(p.wholesalePrice),
    0,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Gestion des Stocks & Mouvements
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Traçabilité intégrale : chaque variation crée automatiquement un mouvement horodaté
          </p>
        </div>
        {canAdjust && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openAdjust('ENTREE')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              <ArrowDownCircle className="h-4 w-4" />
              <span>Entrée stock</span>
            </button>
            <button
              type="button"
              onClick={() => openAdjust('SORTIE')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <ArrowUpCircle className="h-4 w-4" />
              <span>Sortie stock</span>
            </button>
            <button
              type="button"
              onClick={() => openAdjust('AJUSTEMENT')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <SlidersHorizontal className="h-4 w-4" />
              <span>Ajustement / Inventaire</span>
            </button>
          </div>
        )}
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

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          {[
            { id: 'movements', label: 'Historique des mouvements' },
            { id: 'valuation', label: 'Valorisation du stock' },
            { id: 'alerts', label: `Alertes stock (${alertProducts.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as any)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'movements' && (
          <div className="flex items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
            >
              <option value="all">Tous types</option>
              {['ENTREE', 'SORTIE', 'AJUSTEMENT', 'CORRECTION', 'ACHAT', 'VENTE', 'TRANSFERT_ENTREE', 'TRANSFERT_SORTIE', 'ANNULATION_ACHAT', 'ANNULATION_VENTE'].map(
                (t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ),
              )}
            </select>
            <select
              value={whFilter}
              onChange={(e) => setWhFilter(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
            >
              <option value="">Tous entrepôts</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={loadData}
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-500 hover:text-slate-900"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        )}
      </div>

      {tab === 'movements' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Date & Heure</th>
                  <th className="px-4 py-3">Produit</th>
                  <th className="px-4 py-3">Entrepôt</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Avant</th>
                  <th className="px-4 py-3 text-right">Variation</th>
                  <th className="px-4 py-3 text-right">Après</th>
                  <th className="px-4 py-3">Document / Notes</th>
                  <th className="px-4 py-3">Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.map((m) => {
                  const q = Number(m.quantity);
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono-num text-xs whitespace-nowrap">
                        {formatDateTimeFR(m.createdAt)}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-900 dark:text-white">{m.productName}</div>
                        <div className="font-mono-num text-xs text-slate-500">{m.sku}</div>
                      </td>
                      <td className="px-4 py-2.5 text-xs">{m.warehouseName}</td>
                      <td className="px-4 py-2.5 text-xs font-semibold">{m.movementType}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-xs text-slate-500">
                        {formatNum(m.previousQuantity)}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right font-mono-num font-bold ${
                          q >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {q >= 0 ? `+${formatNum(q)}` : formatNum(q)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num font-semibold">
                        {formatNum(m.newQuantity)}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-500 max-w-xs truncate">
                        {m.referenceNumber ? `${m.referenceNumber} · ` : ''}
                        {m.notes || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-xs">{m.userName || 'Système'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'valuation' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Valeur au coût d’achat HT</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-slate-900 dark:text-white">
                {formatMAD(totalStockPurchaseVal)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Valeur potentielle vente en gros</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-teal-700 dark:text-teal-400">
                {formatMAD(totalStockWholesaleVal)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs text-slate-500">Marge potentielle sur stock</div>
              <div className="mt-1 font-mono-num text-xl font-bold text-emerald-600 dark:text-emerald-400">
                {formatMAD(totalStockWholesaleVal - totalStockPurchaseVal)}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Produit</th>
                  <th className="px-4 py-3 text-right">Quantité</th>
                  <th className="px-4 py-3 text-right">Coût Achat</th>
                  <th className="px-4 py-3 text-right">Valeur Stock</th>
                  <th className="px-4 py-3 text-right">Valeur Vente Gros</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {products.map((p) => {
                  const qty = Number(p.currentQuantity);
                  const valBuy = qty * Number(p.purchasePrice);
                  const valSell = qty * Number(p.wholesalePrice);
                  return (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-mono-num text-xs">{p.sku}</td>
                      <td className="px-4 py-2.5 font-medium">{p.name}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num">
                        {formatNum(qty)} {p.unit}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num">{formatMAD(p.purchasePrice)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num font-semibold">{formatMAD(valBuy)}</td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-teal-700 dark:text-teal-400">
                        {formatMAD(valSell)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'alerts' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-3">Gravité</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Produit</th>
                <th className="px-4 py-3 text-right">Stock Actuel</th>
                <th className="px-4 py-3 text-right">Seuil Min</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {alertProducts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Aucune alerte : tous les produits sont au-dessus de leur seuil minimum.
                  </td>
                </tr>
              ) : (
                alertProducts.map((p) => {
                  const isOut = Number(p.currentQuantity) <= 0;
                  return (
                    <tr key={p.id}>
                      <td
                        className={`px-4 py-3 text-xs font-bold ${
                          isOut ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {isOut ? 'Rupture totale' : 'Stock faible'}
                      </td>
                      <td className="px-4 py-3 font-mono-num text-xs">{p.sku}</td>
                      <td className="px-4 py-3 font-medium">{p.name}</td>
                      <td className="px-4 py-3 text-right font-mono-num font-bold">
                        {formatNum(p.currentQuantity)} {p.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-500">
                        {formatNum(p.minStockThreshold)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canAdjust && (
                          <button
                            type="button"
                            onClick={() => openAdjust('ENTREE', p.id)}
                            className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                          >
                            Réapprovisionner
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Adjustment Modal */}
      {adjustOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Mouvement de stock manuel
              </h3>
              <button type="button" onClick={() => setAdjustOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSaveAdjust} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium mb-1">Type d’opération</label>
                <select
                  value={adjForm.actionType}
                  onChange={(e) => setAdjForm({ ...adjForm, actionType: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="ENTREE">Entrée de stock (+)</option>
                  <option value="SORTIE">Sortie de stock (-)</option>
                  <option value="AJUSTEMENT">Ajustement inventaire (nouveau stock cible)</option>
                  <option value="CORRECTION">Correction (nouveau stock cible)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Produit *</label>
                <select
                  required
                  value={adjForm.productId}
                  onChange={(e) => setAdjForm({ ...adjForm, productId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name} (Global : {formatNum(p.currentQuantity)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Entrepôt *</label>
                <select
                  required
                  value={adjForm.warehouseId}
                  onChange={(e) => setAdjForm({ ...adjForm, warehouseId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {adjForm.actionType === 'AJUSTEMENT' || adjForm.actionType === 'CORRECTION'
                    ? 'Nouvelle quantité exacte dans cet entrepôt *'
                    : 'Quantité à ajouter / retirer *'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={adjForm.quantity}
                  onChange={(e) => setAdjForm({ ...adjForm, quantity: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Motif / Note justificative *</label>
                <input
                  required
                  value={adjForm.notes}
                  onChange={(e) => setAdjForm({ ...adjForm, notes: e.target.value })}
                  placeholder="Ex : Réception palette, casse, inventaire mensuel..."
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {saving ? 'Validation...' : 'Valider le mouvement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
