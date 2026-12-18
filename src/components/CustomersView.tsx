import React, { useEffect, useState } from 'react';
import { Download, Edit3, Eye, Plus, Search, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { exportTableToPDF, formatDateFR, formatMAD } from '../utils/format.ts';
import { ConfirmModal } from './ui/ConfirmModal.tsx';
import type { Customer, UserProfile } from '../types/erp.ts';

interface CustomersViewProps {
  profile: UserProfile;
}

export const CustomersView: React.FC<CustomersViewProps> = ({ profile }) => {
  const canManage = profile.roleName === 'Administrateur' || profile.permissions.includes('customers.manage');

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({
    name: '',
    companyName: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    taxId: '',
    notes: '',
  });
  const [detailData, setDetailData] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/customers?search=${encodeURIComponent(search)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setCustomers(json.customers || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [search]);

  const openCreate = () => {
    setEditing(null);
    setForm({ name: '', companyName: '', phone: '', email: '', address: '', city: '', taxId: '', notes: '' });
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    setForm({
      name: c.name,
      companyName: c.companyName || '',
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      city: c.city || '',
      taxId: c.taxId || '',
      notes: c.notes || '',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = editing ? `/api/customers/${editing.id}` : '/api/customers';
      const method = editing ? 'PUT' : 'POST';
      const res = await authFetch(url, { method, body: JSON.stringify(form) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setFormOpen(false);
      setBanner(editing ? 'Client mis à jour.' : 'Client créé avec succès.');
      loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: number) => {
    try {
      const res = await authFetch(`/api/customers/${id}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setDetailData(json);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await authFetch(`/api/customers/${deleteTarget.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setDeleteTarget(null);
      setBanner('Client supprimé.');
      loadData();
    } catch (err: any) {
      setError(err.message);
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const exportStatementPDF = (d: any) => {
    exportTableToPDF({
      title: `Relevé Client : ${d.customer.companyName || d.customer.name}`,
      subtitle: `ICE/IF : ${d.customer.taxId || '—'} · Tél : ${d.customer.phone || '—'}`,
      columns: ['N° Facture', 'Date', 'Statut', 'Total TTC', 'Payé', 'Solde Dû'],
      rows: (d.sales || []).map((s: any) => [
        s.invoiceNumber,
        formatDateFR(s.saleDate),
        s.status,
        formatMAD(s.totalAmount),
        formatMAD(s.paidAmount),
        formatMAD(Math.max(0, Number(s.totalAmount) - Number(s.paidAmount))),
      ]),
      fileName: `Releve_Client_${d.customer.id}`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Gestion des Clients (CRM)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Comptes clients, historiques d’achats, règlements et soldes impayés
          </p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-4 w-4" />
            <span>Nouveau client</span>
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

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un client, entreprise, ville..."
            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-2 pl-9 pr-3 text-sm"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-4 py-3">Client / Société</th>
                <th className="px-4 py-3">Ville & Contact</th>
                <th className="px-4 py-3 text-right">Total Achats</th>
                <th className="px-4 py-3 text-right">Total Payé</th>
                <th className="px-4 py-3 text-right">Solde Dû</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Chargement...
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {c.companyName || c.name}
                      </div>
                      <div className="text-xs text-slate-500">
                        {c.name} {c.taxId ? `· ${c.taxId}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      <div>{c.city || '—'} · {c.phone || '—'}</div>
                      <div className="text-slate-400">{c.email || ''}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num">{formatMAD(c.totalPurchased)}</td>
                    <td className="px-4 py-3 text-right font-mono-num text-emerald-600 dark:text-emerald-400">
                      {formatMAD(c.totalPaid)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono-num font-bold ${
                        (c.outstandingBalance || 0) > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-500'
                      }`}
                    >
                      {formatMAD(c.outstandingBalance)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Dossier & relevé"
                          onClick={() => openDetail(c.id)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        {canManage && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(c)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(c)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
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

      {/* Add/Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">
                {editing ? 'Modifier client' : 'Ajouter un client'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSave} className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nom du contact *</label>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Société / Enseigne</label>
                <input
                  value={form.companyName}
                  onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Téléphone</label>
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Ville</label>
                <input
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">ICE / Identifiant Fiscal</label>
                <input
                  value={form.taxId}
                  onChange={(e) => setForm({ ...form, taxId: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono-num"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium mb-1">Adresse</label>
                <input
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-medium mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div className="col-span-2 flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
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

      {/* Client Statement / Dossier Modal */}
      {detailData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="font-display text-lg font-bold">
                  {detailData.customer.companyName || detailData.customer.name}
                </h3>
                <div className="text-xs text-slate-500">
                  {detailData.customer.address || ''} · {detailData.customer.city || ''} · {detailData.customer.taxId || ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportStatementPDF(detailData)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Relevé PDF</span>
                </button>
                <button type="button" onClick={() => setDetailData(null)}>
                  <X className="h-5 w-5 text-slate-400" />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <h4 className="text-xs font-semibold mb-2">Factures & Historique d’achats</h4>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">N° Facture</th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Statut</th>
                        <th className="px-3 py-2 text-right">Total TTC</th>
                        <th className="px-3 py-2 text-right">Payé</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detailData.sales.map((s: any) => (
                        <tr key={s.id}>
                          <td className="px-3 py-2 font-mono-num font-semibold">{s.invoiceNumber}</td>
                          <td className="px-3 py-2 font-mono-num">{formatDateFR(s.saleDate)}</td>
                          <td className="px-3 py-2">{s.status}</td>
                          <td className="px-3 py-2 text-right font-mono-num">{formatMAD(s.totalAmount)}</td>
                          <td className="px-3 py-2 text-right font-mono-num text-emerald-600">{formatMAD(s.paidAmount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold mb-2">Historique des paiements</h4>
                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500">
                      <tr>
                        <th className="px-3 py-2">N° Paiement</th>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Mode</th>
                        <th className="px-3 py-2 text-right">Montant</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detailData.payments.map((p: any) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono-num">{p.paymentNumber}</td>
                          <td className="px-3 py-2 font-mono-num">{formatDateFR(p.paymentDate)}</td>
                          <td className="px-3 py-2">{p.paymentMethod}</td>
                          <td className="px-3 py-2 text-right font-mono-num font-semibold">{formatMAD(p.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Supprimer ce client ?"
        message={`Voulez-vous supprimer le client "${deleteTarget?.companyName || deleteTarget?.name}" ?`}
        confirmLabel="Supprimer"
        loading={saving}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
