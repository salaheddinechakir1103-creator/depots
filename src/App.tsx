import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Boxes,
  Building2,
  FileBarChart,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Receipt,
  ScanLine,
  Settings,
  ShoppingBag,
  Sun,
  Truck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, authFetch, getStaffBearerToken, logOut, readJsonSafe } from './lib/firebase.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { ProductsView } from './components/ProductsView.tsx';
import { StockView } from './components/StockView.tsx';
import { WarehousesView } from './components/WarehousesView.tsx';
import { PurchasesView } from './components/PurchasesView.tsx';
import { SalesView } from './components/SalesView.tsx';
import { DocumentsScannerView } from './components/DocumentsScannerView.tsx';
import { CustomersView } from './components/CustomersView.tsx';
import { SuppliersView } from './components/SuppliersView.tsx';
import { FinanceView } from './components/FinanceView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { AdminView } from './components/AdminView.tsx';
import { formatDateTimeFR } from './utils/format.ts';
import type { ActiveTab, NotificationItem, UserProfile } from './types/erp.ts';

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard, permission: 'dashboard.view' },
  { id: 'products', label: 'Produits', icon: Package, permission: 'products.view' },
  { id: 'stock', label: 'Gestion du stock', icon: Boxes, permission: 'stock.view' },
  { id: 'warehouses', label: 'Entrepôts', icon: Building2, permission: 'stock.view' },
  { id: 'purchases', label: 'Achats', icon: ShoppingBag, permission: 'purchases.view' },
  { id: 'sales', label: 'Ventes & Factures', icon: Receipt, permission: 'sales.view' },
  { id: 'documents', label: 'Documents & Scanner IA', icon: ScanLine, permission: 'documents.view' },
  { id: 'customers', label: 'Clients', icon: Users, permission: 'sales.view' },
  { id: 'suppliers', label: 'Fournisseurs', icon: Truck, permission: 'purchases.view' },
  { id: 'finance', label: 'Finances & Dépenses', icon: Wallet, permission: 'finance.view' },
  { id: 'reports', label: 'Rapports', icon: FileBarChart, permission: 'reports.export' },
  { id: 'admin', label: 'Administration & Profil', icon: Settings },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('stockpro_theme') === 'dark';
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('stockpro_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('stockpro_theme', 'light');
    }
  }, [darkMode]);

  const loadSessionProfile = async () => {
    setAuthError('');
    try {
      const res = await authFetch('/api/auth/me');
      const json = await readJsonSafe(res);
      if (!res.ok) {
        throw new Error(json.error || 'Accès refusé');
      }
      setProfile(json.profile);
      loadNotifications();
    } catch (err: any) {
      setProfile(null);
      if (err?.message && !err.message.includes('non authentifié')) {
        setAuthError(err.message);
      }
    } finally {
      setAuthReady(true);
    }
  };

  const loadNotifications = async () => {
    try {
      const res = await authFetch('/api/notifications');
      if (res.ok) {
        const json = await readJsonSafe(res);
        setNotifications(json.notifications || []);
      }
    } catch {
      // ignore background notification error
    }
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser || getStaffBearerToken()) {
        loadSessionProfile();
      } else {
        setProfile(null);
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const handleLogout = async () => {
    await logOut();
    setProfile(null);
    setActiveTab('dashboard');
  };

  const markNotifRead = async (id: number) => {
    await authFetch(`/api/notifications/${id}/read`, { method: 'POST' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  };

  const markAllRead = async () => {
    await authFetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Initialisation de STOCK PRO...
      </div>
    );
  }

  if (!profile) {
    return (
      <div>
        {authError && (
          <div className="bg-red-600 px-4 py-2 text-center text-xs font-medium text-white">
            {authError}
          </div>
        )}
        <AuthScreen onAuthenticated={loadSessionProfile} />
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!item.permission) return true;
    if (profile.roleName === 'Administrateur') return true;
    return profile.permissions.includes(item.permission);
  });

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'STOCK PRO';

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/50 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-transform duration-200 lg:static lg:translate-x-0 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 font-display text-sm font-bold text-white">
              SP
            </div>
            <span className="font-display text-base font-bold tracking-tight whitespace-nowrap">
              STOCK PRO
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-lg p-1 text-slate-400 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center gap-3">
            <img
              src={profile.avatarUrl || '/src/assets/images/erp_admin_avatar_1797595444114.jpg'}
              alt={profile.fullName}
              referrerPolicy="no-referrer"
              className="h-9 w-9 shrink-0 rounded-full object-cover border border-slate-200 dark:border-slate-700"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                {profile.fullName}
              </div>
              <div className="truncate text-[11px] text-slate-500">{profile.roleName}</div>
            </div>
            <button
              type="button"
              title="Déconnexion"
              onClick={handleLogout}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs px-4 sm:px-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <BarChart3 className="hidden sm:block h-4 w-4 text-teal-700 shrink-0" />
              <span className="text-slate-400 hidden sm:inline">STOCK PRO</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-white truncate">
                {activeNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              title={darkMode ? 'Passer au thème clair' : 'Passer au thème sombre'}
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  if (!notifOpen) loadNotifications();
                }}
                className="relative rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 font-mono-num text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl z-50">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-3">
                    <span className="text-xs font-semibold">Notifications ({unreadCount} non lues)</span>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
                    >
                      Tout marquer lu
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">Aucune notification.</div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => markNotifRead(n.id)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                            n.isRead ? 'opacity-65' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs font-semibold ${
                                n.severity === 'danger'
                                  ? 'text-red-600 dark:text-red-400'
                                  : n.severity === 'warning'
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-teal-700 dark:text-teal-400'
                              }`}
                            >
                              {n.title}
                            </span>
                            <span className="text-[10px] font-mono-num text-slate-400">
                              {formatDateTimeFR(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Active Module Content */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'dashboard' && <DashboardView onNavigate={setActiveTab} />}
          {activeTab === 'products' && <ProductsView profile={profile} />}
          {activeTab === 'stock' && <StockView profile={profile} />}
          {activeTab === 'warehouses' && <WarehousesView profile={profile} />}
          {activeTab === 'purchases' && <PurchasesView profile={profile} />}
          {activeTab === 'sales' && <SalesView profile={profile} />}
          {activeTab === 'documents' && <DocumentsScannerView profile={profile} />}
          {activeTab === 'customers' && <CustomersView profile={profile} />}
          {activeTab === 'suppliers' && <SuppliersView profile={profile} />}
          {activeTab === 'finance' && <FinanceView profile={profile} />}
          {activeTab === 'reports' && <ReportsView />}
          {activeTab === 'admin' && (
            <AdminView profile={profile} onProfileUpdated={loadSessionProfile} />
          )}
        </main>
      </div>
    </div>
  );
}
