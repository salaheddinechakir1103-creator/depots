import React, { useEffect, useState } from 'react';
import { Lock, Mail, Eye, EyeOff, ArrowRight, KeyRound, ShieldCheck, User, UserPlus } from 'lucide-react';
import {
  readJsonSafe,
  sendFirebasePasswordReset,
  setStaffBearerToken,
  signInWithGoogle,
} from '../lib/firebase.ts';

interface AuthScreenProps {
  onAuthenticated: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'setup' | 'reset'>('login');
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetch('/api/auth/setup-status')
      .then((res) => (res.ok ? readJsonSafe(res) : null))
      .then((data) => {
        if (!cancelled && data?.needsAdminSetup) {
          setNeedsAdminSetup(true);
          setMode('setup');
        }
      })
      .catch(() => {
        // Ignore transient status fetch failure; standard login remains available
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGoogleLogin = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Échec de connexion avec Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login-staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await readJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || 'Identifiants invalides.');
      }
      setStaffBearerToken(data.token);
      onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Erreur de connexion.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/setup-admin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName, email, password }),
      });
      const data = await readJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || 'Impossible de créer le compte administrateur.');
      }
      setStaffBearerToken(data.token);
      onAuthenticated();
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de la configuration.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/request-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await readJsonSafe(res);
      if (!res.ok) {
        throw new Error(data.error || 'Impossible de traiter la demande.');
      }
      try {
        await sendFirebasePasswordReset(email);
      } catch {
        // Ignore if account is internal staff-only
      }
      setSuccessMsg(
        data.message || 'Demande de réinitialisation transmise avec succès.',
      );
    } catch (err: any) {
      setError(err?.message || 'Impossible de traiter la demande.');
    } finally {
      setLoading(false);
    }
  };

  const heading =
    mode === 'setup'
      ? 'Initialiser le compte Administrateur'
      : mode === 'reset'
        ? 'Réinitialiser le mot de passe'
        : 'Connexion à votre espace';

  const subtitle =
    mode === 'setup'
      ? 'Première utilisation : créez votre identifiant administrateur par email et mot de passe.'
      : mode === 'reset'
        ? 'Saisissez votre adresse email professionnelle pour demander une réinitialisation.'
        : 'Connectez-vous avec votre adresse email et mot de passe ou via Google.';

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-slate-50 dark:bg-slate-950">
      {/* Left architectural warehouse hero */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-slate-900 p-10 text-white">
        <img
          src="/src/assets/images/warehouse_login_banner_1797595445587.jpg"
          alt="Entrepôt logistique STOCK PRO Casablanca"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-50"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-slate-950/40" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-600 font-display text-lg font-bold tracking-tight text-white">
            SP
          </div>
          <span className="font-display text-xl font-bold tracking-tight">STOCK PRO</span>
        </div>

        <div className="relative z-10 max-w-lg">
          <h1 className="font-display text-3xl font-bold leading-tight tracking-tight text-balance">
            Pilotage commercial, entrepôts multiples et facturation de gros.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            Centralisez vos stocks en temps réel, vos achats fournisseurs, vos factures clients en MAD et l’analyse automatisée de vos documents par intelligence artificielle.
          </p>
          <div className="mt-8 grid grid-cols-3 gap-4 border-t border-white/15 pt-6 text-sm">
            <div>
              <div className="font-mono-num text-lg font-semibold text-white">Multi-Dépôts</div>
              <div className="text-slate-400">Transferts tracés</div>
            </div>
            <div>
              <div className="font-mono-num text-lg font-semibold text-white">Scanner IA</div>
              <div className="text-slate-400">OCR Factures & BL</div>
            </div>
            <div>
              <div className="font-mono-num text-lg font-semibold text-white">MAD / TVA</div>
              <div className="text-slate-400">Comptabilité nette</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-400">
          Fuseau horaire Africa/Casablanca · Accès contrôlé par rôles
        </div>
      </div>

      {/* Right login card */}
      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-sm">
          <div className="flex items-center gap-3 lg:hidden mb-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-700 font-display text-base font-bold text-white">
              SP
            </div>
            <span className="font-display text-lg font-bold text-slate-900 dark:text-white">STOCK PRO</span>
          </div>

          <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {heading}
          </h2>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            {subtitle}
          </p>

          {error && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
              {successMsg}
            </div>
          )}

          {mode === 'setup' && (
            <>
              <form onSubmit={handleAdminSetup} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Nom complet
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Ex: Ahmed Benali"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Adresse email administrateur
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@entreprise.ma"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Mot de passe (min. 8 caractères)
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-10 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Confirmer le mot de passe
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors disabled:opacity-60"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{loading ? 'Création en cours...' : 'Créer et accéder à STOCK PRO'}</span>
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-400">ou</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleGoogleLogin}
                  className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
                >
                  <ShieldCheck className="h-4 w-4 text-teal-700" />
                  <span>Continuer avec Google</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
                >
                  J’ai déjà un compte (Connexion Email / Mot de passe)
                </button>
              </div>
            </>
          )}

          {mode === 'login' && (
            <>
              <form onSubmit={handleStaffLogin} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Adresse email
                  </label>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nom@entreprise.ma"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Mot de passe
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset');
                        setError('');
                        setSuccessMsg('');
                      }}
                      className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                    >
                      Mot de passe oublié ?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-10 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors disabled:opacity-60"
                >
                  <span>{loading ? 'Vérification...' : 'Se connecter'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-400">ou</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="flex w-full items-center justify-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4 text-teal-700" />
                <span>Continuer avec Google</span>
              </button>

              {needsAdminSetup && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('setup');
                    setError('');
                  }}
                  className="mt-4 w-full text-center text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                >
                  Première installation ? Créer le compte Administrateur
                </button>
              )}
            </>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleResetRequest} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Adresse email professionnelle
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nom@entreprise.ma"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-900 dark:text-slate-100 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 transition-colors disabled:opacity-60"
              >
                {loading ? 'Envoi...' : 'Envoyer la demande'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setSuccessMsg('');
                }}
                className="w-full text-center text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                Retour à la connexion
              </button>
            </form>
          )}

          <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
            L’inscription libre est désactivée. Les comptes collaborateurs sont créés par l’administrateur.
          </p>
        </div>
      </div>
    </div>
  );
};
