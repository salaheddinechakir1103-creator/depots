import React, { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateFR, formatMAD } from '../utils/format.ts';
import { ConfirmModal } from './ui/ConfirmModal.tsx';
import type { ExpenseRecord, PaymentRecord, UserProfile } from '../types/erp.ts';

interface FinanceViewProps {
  profile: UserProfile;
}

const EXPENSE_CATEGORIES = [
  'Loyer',
  'Salaires',
  'Transport & Livraison',
  'Électricité & Eau',
  'Télécom & Internet',
  'Entretien',
  'Taxes & Impôts',
  'Marketing',
  'Autre',
];

export const FinanceView: React.FC<FinanceViewProps> = ({ profile }) => {
  const canManage = profile.roleName === 'Administrateur' || profile.permissions.includes('finance.manage');

  const [tab, setTab] = useState<'overview' | 'payments' | 'expenses'>('overview');
  const [summary, setSummary] = useState<any | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [expModal, setExpModal] = useState(false);
  const [expForm, setExpForm] = useState({
    title: '',
    category: 'Transport & Livraison',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'Espèces',
    description: '',
    receiptUrl: '',
  });
  const [deleteExp, setDeleteExp] = useState<ExpenseRecord | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [sRes, pRes, eRes] = await Promise.all([
        authFetch('/api/finance/summary'),
        authFetch('/api/payments'),
        authFetch('/api/expenses'),
      ]);
      const [sJ, pJ, eJ] = await Promise.all([sRes.json(), pRes.json(), eRes.json()]);
      if (!sRes.ok) throw new Error(sJ.error);
      setSummary(sJ.summary);
      setPayments(pJ.payments || []);
      setExpenses(eJ.expenses || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleUploadReceipt = async (file: File) => {
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await authFetch('/api/upload/image', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setExpForm((prev) => ({ ...prev, receiptUrl: json.url }));
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({ ...expForm, amount: Number(expForm.amount) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setExpModal(false);
      setExpForm({
        title: '',
        category: 'Transport & Livraison',
        amount: '',
        expenseDate: new Date().toISOString().slice(0, 10),
        paymentMethod: 'Espèces',
        description: '',
        receiptUrl: '',
      });
      setBanner('Dépense enregistrée.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!deleteExp) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/expenses/${deleteExp.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible');
      setDeleteExp(null);
      setBanner('Dépense supprimée.');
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
            Finances, Trésorerie & Dépenses
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Revenus, bénéfices bruts & nets, caisse espèces, banque, dettes et charges d’exploitation
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {[
              { id: 'overview', label: 'Bilan financier' },
              { id: 'payments', label: 'Paiements' },
              { id: 'expenses', label: 'Dépenses' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                  tab === t.id ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-500'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {canManage && (
            <button
              type="button"
              onClick={() => setExpModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              <span>Nouvelle dépense</span>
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

      {loading && !summary ? (
        <div className="py-10 text-center text-sm text-slate-500">Calcul des bilans...</div>
      ) : (
        <>
          {tab === 'overview' && summary && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="text-xs text-slate-500">Chiffre d’affaires TTC</div>
                  <div className="mt-1 font-mono-num text-xl font-bold">{formatMAD(summary.totalSalesRevenue)}</div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="text-xs text-slate-500">Bénéfice brut (sur ventes)</div>
                  <div className="mt-1 font-mono-num text-xl font-bold text-teal-700 dark:text-teal-400">
                    {formatMAD(summary.grossProfit)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="text-xs text-slate-500">Charges & Dépenses</div>
                  <div className="mt-1 font-mono-num text-xl font-bold text-amber-600">
                    {formatMAD(summary.totalOperatingExpenses)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="text-xs text-slate-500">Bénéfice net</div>
                  <div
                    className={`mt-1 font-mono-num text-xl font-bold ${
                      summary.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600'
                    }`}
                  >
                    {formatMAD(summary.netProfit)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <h3 className="text-sm font-semibold">Trésorerie : Caisse vs Banque</h3>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <div className="text-xs text-slate-500">Solde Caisse (Espèces)</div>
                      <div className="mt-1 font-mono-num text-lg font-bold">{formatMAD(summary.cashBalance)}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        Entrées : {formatMAD(summary.cashIn)} · Sorties : {formatMAD(summary.cashOut)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <div className="text-xs text-slate-500">Solde Bancaire (Chèques / Vir.)</div>
                      <div className="mt-1 font-mono-num text-lg font-bold">{formatMAD(summary.bankBalance)}</div>
                      <div className="mt-1 text-xs text-slate-500">
                        Entrées : {formatMAD(summary.bankIn)} · Sorties : {formatMAD(summary.bankOut)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <h3 className="text-sm font-semibold">Synthèse Journalière & Mensuelle</h3>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">Aujourd’hui</div>
                      <div className="mt-1 text-xs text-slate-500">Ventes : <span className="font-mono-num text-slate-900 dark:text-white font-semibold">{formatMAD(summary.daily.revenue)}</span></div>
                      <div className="text-xs text-slate-500">Encaissé : <span className="font-mono-num text-emerald-600 font-semibold">{formatMAD(summary.daily.collected)}</span></div>
                      <div className="text-xs text-slate-500">Dépenses : <span className="font-mono-num text-amber-600 font-semibold">{formatMAD(summary.daily.expenses)}</span></div>
                    </div>
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <div className="text-xs font-semibold text-teal-700 dark:text-teal-400">Mois en cours</div>
                      <div className="mt-1 text-xs text-slate-500">Ventes : <span className="font-mono-num text-slate-900 dark:text-white font-semibold">{formatMAD(summary.monthly.revenue)}</span></div>
                      <div className="text-xs text-slate-500">Achats : <span className="font-mono-num font-semibold">{formatMAD(summary.monthly.purchases)}</span></div>
                      <div className="text-xs text-slate-500">Dépenses : <span className="font-mono-num text-amber-600 font-semibold">{formatMAD(summary.monthly.expenses)}</span></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'payments' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-3">N° Paiement</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Tiers</th>
                      <th className="px-4 py-3">Document</th>
                      <th className="px-4 py-3">Mode</th>
                      <th className="px-4 py-3 text-right">Montant</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono-num font-semibold">{p.paymentNumber}</td>
                        <td className="px-4 py-2.5 font-mono-num text-xs">{formatDateFR(p.paymentDate)}</td>
                        <td className="px-4 py-2.5 text-xs font-semibold">{p.paymentType}</td>
                        <td className="px-4 py-2.5">{p.partyName}</td>
                        <td className="px-4 py-2.5 font-mono-num text-xs text-slate-500">{p.documentNumber || '—'}</td>
                        <td className="px-4 py-2.5 text-xs">{p.paymentMethod}</td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono-num font-bold ${
                            p.paymentType === 'CLIENT' ? 'text-emerald-600' : 'text-amber-600'
                          }`}
                        >
                          {p.paymentType === 'CLIENT' ? '+' : '-'}
                          {formatMAD(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'expenses' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Libellé</th>
                      <th className="px-4 py-3">Catégorie</th>
                      <th className="px-4 py-3">Mode</th>
                      <th className="px-4 py-3">Justificatif</th>
                      <th className="px-4 py-3 text-right">Montant</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {expenses.map((e) => (
                      <tr key={e.id}>
                        <td className="px-4 py-2.5 font-mono-num text-xs">{formatDateFR(e.expenseDate)}</td>
                        <td className="px-4 py-2.5 font-medium">{e.title}</td>
                        <td className="px-4 py-2.5 text-xs">{e.category}</td>
                        <td className="px-4 py-2.5 text-xs">{e.paymentMethod}</td>
                        <td className="px-4 py-2.5 text-xs">
                          {e.receiptUrl ? (
                            <a
                              href={e.receiptUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-teal-700 hover:underline"
                            >
                              Voir reçu
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-num font-bold text-amber-600">
                          {formatMAD(e.amount)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => setDeleteExp(e)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* New Expense Modal */}
      {expModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">Enregistrer une dépense</h3>
              <button type="button" onClick={() => setExpModal(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleCreateExpense} className="space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Titre / Libellé *</label>
                <input
                  required
                  value={expForm.title}
                  onChange={(e) => setExpForm({ ...expForm, title: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Catégorie *</label>
                  <select
                    value={expForm.category}
                    onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Montant (MAD) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={expForm.amount}
                    onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Date *</label>
                  <input
                    type="date"
                    required
                    value={expForm.expenseDate}
                    onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Mode de paiement</label>
                  <select
                    value={expForm.paymentMethod}
                    onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {['Espèces', 'Virement bancaire', 'Chèque', 'Carte bancaire'].map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Justificatif / Reçu (image)</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => e.target.files?.[0] && handleUploadReceipt(e.target.files[0])}
                  className="w-full text-xs text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Description</label>
                <textarea
                  rows={2}
                  value={expForm.description}
                  onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setExpModal(false)}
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

      <ConfirmModal
        open={Boolean(deleteExp)}
        title="Supprimer cette dépense ?"
        message={`Supprimer "${deleteExp?.title}" (${formatMAD(deleteExp?.amount)}) ?`}
        confirmLabel="Supprimer"
        loading={saving}
        onConfirm={handleDeleteExpense}
        onCancel={() => setDeleteExp(null)}
      />
    </div>
  );
};
