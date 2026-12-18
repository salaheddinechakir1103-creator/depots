import React, { useEffect, useState } from 'react';
import { Edit3, Plus, Shield, UserCheck, UserX, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateTimeFR } from '../utils/format.ts';
import type { UserProfile } from '../types/erp.ts';

interface AdminViewProps {
  profile: UserProfile;
  onProfileUpdated: () => void;
}

export const AdminView: React.FC<AdminViewProps> = ({ profile, onProfileUpdated }) => {
  const isAdmin = profile.roleName === 'Administrateur' || profile.permissions.includes('users.manage');

  const [tab, setTab] = useState<'profile' | 'users' | 'logs'>(isAdmin ? 'users' : 'profile');
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [banner, setBanner] = useState('');
  const [error, setError] = useState('');

  // Personal Profile Form
  const [myForm, setMyForm] = useState({
    fullName: profile.fullName,
    phone: profile.phone || '',
    newPassword: '',
  });

  // User Modal
  const [userModal, setUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [userForm, setUserForm] = useState({
    email: '',
    fullName: '',
    phone: '',
    roleName: 'Employé',
    password: '',
    isActive: true,
    customPermissions: [] as string[],
  });
  const [saving, setSaving] = useState(false);

  const loadAdminData = async () => {
    if (!isAdmin) return;
    try {
      const [uRes, lRes] = await Promise.all([authFetch('/api/admin/users'), authFetch('/api/admin/logs')]);
      const [uJ, lJ] = await Promise.all([uRes.json(), lRes.json()]);
      if (!uRes.ok) throw new Error(uJ.error);
      setUsers(uJ.users || []);
      setRoles(uJ.roles || []);
      setPermissions(uJ.permissions || []);
      setLogs(lJ.logs || []);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAdminData();
  }, [isAdmin]);

  const handleSaveMyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify(myForm),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setMyForm((prev) => ({ ...prev, newPassword: '' }));
      setBanner('Votre profil personnel a été mis à jour.');
      onProfileUpdated();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const openCreateUser = () => {
    setEditingUser(null);
    setUserForm({
      email: '',
      fullName: '',
      phone: '',
      roleName: 'Employé',
      password: '',
      isActive: true,
      customPermissions: [],
    });
    setUserModal(true);
  };

  const openEditUser = (u: any) => {
    setEditingUser(u);
    setUserForm({
      email: u.email,
      fullName: u.fullName,
      phone: u.phone || '',
      roleName: u.roleName,
      password: '',
      isActive: u.isActive,
      customPermissions: u.customPermissions || [],
    });
    setUserModal(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const url = editingUser ? `/api/admin/users/${editingUser.id}` : '/api/admin/users';
      const method = editingUser ? 'PUT' : 'POST';
      const bodyPayload: any = {
        email: userForm.email,
        fullName: userForm.fullName,
        phone: userForm.phone,
        roleName: userForm.roleName,
        isActive: userForm.isActive,
        customPermissions: userForm.customPermissions,
      };
      if (userForm.password) {
        if (editingUser) bodyPayload.newPassword = userForm.password;
        else bodyPayload.password = userForm.password;
      }
      const res = await authFetch(url, { method, body: JSON.stringify(bodyPayload) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setUserModal(false);
      setBanner(editingUser ? 'Compte utilisateur mis à jour.' : 'Utilisateur créé avec succès.');
      loadAdminData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleUserStatus = async (u: any) => {
    try {
      const res = await authFetch(`/api/admin/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setBanner(`Compte ${u.email} ${!u.isActive ? 'activé' : 'désactivé'}.`);
      loadAdminData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const toggleCustomPerm = (code: string) => {
    setUserForm((prev) => ({
      ...prev,
      customPermissions: prev.customPermissions.includes(code)
        ? prev.customPermissions.filter((c) => c !== code)
        : [...prev.customPermissions, code],
    }));
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Administration, Utilisateurs & Audit
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Contrôle des accès par rôle (Administrateur, Gestionnaire, Employé) et journal des opérations
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    tab === 'users' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-500'
                  }`}
                >
                  Utilisateurs ({users.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('logs')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                    tab === 'logs' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-500'
                  }`}
                >
                  Journal d’activité
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setTab('profile')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === 'profile' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-500'
              }`}
            >
              Mon profil
            </button>
          </div>
          {isAdmin && tab === 'users' && (
            <button
              type="button"
              onClick={openCreateUser}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Plus className="h-4 w-4" />
              <span>Créer utilisateur</span>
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

      {tab === 'users' && isAdmin && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-3">Utilisateur</th>
                  <th className="px-4 py-3">Rôle</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Dernière connexion</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{u.fullName}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">
                      <span className="inline-flex items-center gap-1">
                        <Shield className="h-3.5 w-3.5 text-teal-700" />
                        {u.roleName}
                      </span>
                    </td>
                    <td
                      className={`px-4 py-3 text-xs font-semibold ${
                        u.isActive ? 'text-emerald-600' : 'text-red-600'
                      }`}
                    >
                      {u.isActive ? 'Actif' : 'Désactivé'}
                    </td>
                    <td className="px-4 py-3 font-mono-num text-xs text-slate-500">
                      {formatDateTimeFR(u.lastLoginAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="Modifier rôle / permissions / mot de passe"
                          onClick={() => openEditUser(u)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        {u.id !== profile.id && (
                          <button
                            type="button"
                            title={u.isActive ? 'Désactiver le compte' : 'Activer le compte'}
                            onClick={() => toggleUserStatus(u)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            {u.isActive ? (
                              <UserX className="h-4 w-4 text-red-500" />
                            ) : (
                              <UserCheck className="h-4 w-4 text-emerald-600" />
                            )}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'logs' && isAdmin && (
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date & Heure</th>
                  <th className="px-4 py-3">Utilisateur</th>
                  <th className="px-4 py-3">Module</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-4 py-2.5 font-mono-num whitespace-nowrap">{formatDateTimeFR(l.createdAt)}</td>
                    <td className="px-4 py-2.5 font-medium">{l.userName || 'Système'}</td>
                    <td className="px-4 py-2.5 font-semibold text-teal-700 dark:text-teal-400">{l.module}</td>
                    <td className="px-4 py-2.5">{l.action}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'profile' && (
        <div className="max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h3 className="font-display text-base font-bold mb-1">Profil utilisateur</h3>
          <p className="text-xs text-slate-500 mb-4">
            Rôle actuel : <strong>{profile.roleName}</strong> · Email : {profile.email}
          </p>
          <form onSubmit={handleSaveMyProfile} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nom complet</label>
              <input
                required
                value={myForm.fullName}
                onChange={(e) => setMyForm({ ...myForm, fullName: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Téléphone</label>
              <input
                value={myForm.phone}
                onChange={(e) => setMyForm({ ...myForm, phone: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Définir / Modifier mot de passe collaborateur (min. 8 caractères)
              </label>
              <input
                type="password"
                minLength={8}
                value={myForm.newPassword}
                onChange={(e) => setMyForm({ ...myForm, newPassword: e.target.value })}
                placeholder="Laisser vide pour ne pas modifier"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              {saving ? 'Enregistrement...' : 'Mettre à jour le profil'}
            </button>
          </form>
        </div>
      )}

      {/* User Create/Edit Modal */}
      {userModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-base font-bold">
                {editingUser ? `Modifier ${editingUser.email}` : 'Créer un compte collaborateur'}
              </h3>
              <button type="button" onClick={() => setUserModal(false)}>
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <form onSubmit={handleSaveUser} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium mb-1">Email *</label>
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingUser)}
                    value={userForm.email}
                    onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Nom complet *</label>
                  <input
                    required
                    value={userForm.fullName}
                    onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Rôle *</label>
                  <select
                    value={userForm.roleName}
                    onChange={(e) => setUserForm({ ...userForm, roleName: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  >
                    {(roles.length > 0
                      ? roles
                      : [{ name: 'Administrateur' }, { name: 'Gestionnaire' }, { name: 'Employé' }]
                    ).map((r) => (
                      <option key={r.name} value={r.name}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {editingUser ? 'Réinitialiser mot de passe (opt.)' : 'Mot de passe initial (min. 8 car.)'}
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={userForm.password}
                    onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                    placeholder="Optionnel si connexion Google"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold mb-2">Permissions additionnelles personnalisées</div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  {permissions.map((p) => (
                    <label key={p.code} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={userForm.customPermissions.includes(p.code)}
                        onChange={() => toggleCustomPerm(p.code)}
                      />
                      <span>
                        <strong>{p.module}</strong> : {p.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUserModal(false)}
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
    </div>
  );
};
