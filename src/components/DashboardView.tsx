import React, { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatDateFR, formatDateTimeFR, formatMAD, formatNum } from '../utils/format.ts';
import type { ActiveTab } from '../types/erp.ts';

interface DashboardData {
  kpis: {
    totalProducts: number;
    totalStockValue: number;
    totalRevenue: number;
    todaySales: number;
    monthPurchases: number;
    estimatedProfit: number;
    customersCount: number;
    suppliersCount: number;
    lowStockCount: number;
    outOfStockCount: number;
    unpaidInvoicesCount: number;
    customerDebts: number;
    supplierDebts: number;
  };
  charts: {
    monthlySeries: Array<{ month: string; ventes: number; achats: number; ca: number }>;
    topProducts: Array<{ name: string; quantite: number; ca: number }>;
    stockByCategory: Array<{ name: string; value: number; qty: number; color: string }>;
  };
  recent: {
    sales: Array<{ id: number; invoiceNumber: string; customerName: string; saleDate: string; totalAmount: number; status: string }>;
    purchases: Array<{ id: number; purchaseNumber: string; supplierName: string; purchaseDate: string; totalAmount: number; status: string }>;
    movements: Array<{ id: number; productName: string; sku: string; warehouseName: string; quantity: string; movementType: string; referenceNumber: string | null; userName: string | null; createdAt: string }>;
    payments: Array<{ id: number; paymentNumber: string; paymentType: string; amount: number; paymentMethod: string; paymentDate: string; partyName: string }>;
  };
}

interface DashboardViewProps {
  onNavigate: (tab: ActiveTab) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/dashboard');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Erreur chargement tableau de bord');
      setData(json);
    } catch (err: any) {
      setError(err.message || 'Impossible de charger les indicateurs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-6 text-sm text-red-700 dark:text-red-300">
        <p className="font-medium">{error}</p>
        <button
          type="button"
          onClick={loadDashboard}
          className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
        >
          Réessayer
        </button>
      </div>
    );
  }

  if (!data) return null;

  const { kpis, charts, recent } = data;

  const primaryKpis = [
    { label: "Chiffre d'affaires", value: formatMAD(kpis.totalRevenue), sub: `Ventes du jour : ${formatMAD(kpis.todaySales)}`, tab: 'sales' as ActiveTab },
    { label: 'Bénéfice estimé', value: formatMAD(kpis.estimatedProfit), sub: 'Marge nette après charges', tab: 'finance' as ActiveTab },
    { label: 'Valeur totale du stock', value: formatMAD(kpis.totalStockValue), sub: `${formatNum(kpis.totalProducts)} produits actifs`, tab: 'products' as ActiveTab },
    { label: 'Achats du mois', value: formatMAD(kpis.monthPurchases), sub: `${formatNum(kpis.suppliersCount)} fournisseurs · ${formatNum(kpis.customersCount)} clients`, tab: 'purchases' as ActiveTab },
  ];

  const secondaryKpis = [
    { label: 'Nombre total de produits', value: formatNum(kpis.totalProducts), state: 'nominal', tab: 'products' as ActiveTab },
    { label: 'Ventes du jour', value: formatMAD(kpis.todaySales), state: 'nominal', tab: 'sales' as ActiveTab },
    { label: 'Clients enregistrés', value: formatNum(kpis.customersCount), state: 'nominal', tab: 'customers' as ActiveTab },
    { label: 'Fournisseurs actifs', value: formatNum(kpis.suppliersCount), state: 'nominal', tab: 'suppliers' as ActiveTab },
    { label: 'Produits en stock faible', value: formatNum(kpis.lowStockCount), state: kpis.lowStockCount > 0 ? 'warning' : 'nominal', tab: 'stock' as ActiveTab },
    { label: 'Produits en rupture', value: formatNum(kpis.outOfStockCount), state: kpis.outOfStockCount > 0 ? 'danger' : 'nominal', tab: 'stock' as ActiveTab },
    { label: 'Factures impayées', value: formatNum(kpis.unpaidInvoicesCount), state: kpis.unpaidInvoicesCount > 0 ? 'warning' : 'nominal', tab: 'sales' as ActiveTab },
    { label: 'Dettes clients', value: formatMAD(kpis.customerDebts), state: kpis.customerDebts > 0 ? 'warning' : 'nominal', tab: 'customers' as ActiveTab },
    { label: 'Dettes fournisseurs', value: formatMAD(kpis.supplierDebts), state: kpis.supplierDebts > 0 ? 'warning' : 'nominal', tab: 'suppliers' as ActiveTab },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
            Synthèse de l’activité commerciale
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Indicateurs calculés en temps réel depuis la base PostgreSQL · Devise MAD
          </p>
        </div>
        <button
          type="button"
          onClick={loadDashboard}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualiser</span>
        </button>
      </div>

      {/* Top 4 Executive Financial KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {primaryKpis.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onNavigate(item.tab)}
            className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 hover:border-teal-600/50 transition-colors"
          >
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.label}</div>
            <div className="mt-2 font-mono-num text-2xl font-bold text-slate-900 dark:text-white">
              {item.value}
            </div>
            <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{item.sub}</div>
          </button>
        ))}
      </div>

      {/* Secondary Operational & Risk Strip (all remaining required KPIs) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
        {secondaryKpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => onNavigate(kpi.tab)}
            className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 hover:border-teal-600/50 transition-colors"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {kpi.label}
            </div>
            <div
              className={`mt-1.5 font-mono-num text-sm font-bold ${
                kpi.state === 'danger'
                  ? 'text-red-600 dark:text-red-400'
                  : kpi.state === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-white'
              }`}
            >
              {kpi.value}
            </div>
          </button>
        ))}
      </div>

      {/* Interactive Charts Row 1 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Ventes & Achats par mois (MAD)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Comparatif mensuel des flux commerciaux</p>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(value: any) => formatMAD(Number(value))}
                  contentStyle={{ borderRadius: 8, fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="ventes" name="Ventes (MAD)" fill="#0F766E" radius={[4, 4, 0, 0]} />
                <Bar dataKey="achats" name="Achats (MAD)" fill="#64748B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Évolution du chiffre d’affaires (MAD)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Tendance des ventes confirmées sur 6 mois</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.monthlySeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(value: any) => formatMAD(Number(value))}
                  contentStyle={{ borderRadius: 8, fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="ca"
                  name="Chiffre d'affaires"
                  stroke="#0F766E"
                  fill="#0F766E"
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Interactive Charts Row 2 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Produits les plus vendus (CA HT)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Classement des meilleures références</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.topProducts} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" width={145} tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(value: any) => formatMAD(Number(value))}
                  contentStyle={{ borderRadius: 8, fontSize: 12 }}
                />
                <Bar dataKey="ca" name="CA HT (MAD)" fill="#0F766E" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Répartition du stock par catégorie
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Valeur d’inventaire valorisée au coût d’achat</p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.stockByCategory}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={88}
                  paddingAngle={2}
                >
                  {charts.stockByCategory.map((entry, index) => (
                    <Cell key={index} fill={entry.color || '#0F766E'} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value: any) => formatMAD(Number(value))}
                  contentStyle={{ borderRadius: 8, fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Activity Feeds (4 panels) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Latest Sales */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Dernières ventes</h3>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              <span>Voir tout</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recent.sales.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white truncate">
                    <span className="font-mono-num">{s.invoiceNumber}</span> · {s.customerName}
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatDateFR(s.saleDate)} · {s.status}
                  </div>
                </div>
                <div className="font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap ml-3">
                  {formatMAD(s.totalAmount)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Latest Purchases */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Derniers achats</h3>
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              <span>Voir tout</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recent.purchases.map((p) => (
              <div key={p.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white truncate">
                    <span className="font-mono-num">{p.purchaseNumber}</span> · {p.supplierName}
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatDateFR(p.purchaseDate)} · {p.status}
                  </div>
                </div>
                <div className="font-mono-num font-semibold text-slate-900 dark:text-white whitespace-nowrap ml-3">
                  {formatMAD(p.totalAmount)}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Latest Stock Movements */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Derniers mouvements de stock</h3>
            <button
              type="button"
              onClick={() => onNavigate('stock')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              <span>Voir tout</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recent.movements.map((m) => {
              const q = Number(m.quantity);
              return (
                <div key={m.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-900 dark:text-white truncate">
                      <span className="font-mono-num">{m.sku}</span> · {m.productName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {m.movementType} · {m.warehouseName} · {formatDateTimeFR(m.createdAt)}
                    </div>
                  </div>
                  <div
                    className={`font-mono-num font-semibold whitespace-nowrap ml-3 ${
                      q >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {q >= 0 ? `+${formatNum(q)}` : formatNum(q)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Latest Payments */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Derniers paiements</h3>
            <button
              type="button"
              onClick={() => onNavigate('finance')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              <span>Voir tout</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recent.payments.map((pay) => (
              <div key={pay.id} className="flex items-center justify-between py-2.5 text-sm">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-white truncate">
                    <span className="font-mono-num">{pay.paymentNumber}</span> · {pay.partyName}
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatDateFR(pay.paymentDate)} · {pay.paymentMethod} · {pay.paymentType}
                  </div>
                </div>
                <div
                  className={`font-mono-num font-semibold whitespace-nowrap ml-3 ${
                    pay.paymentType === 'CLIENT'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {pay.paymentType === 'CLIENT' ? '+' : '-'}
                  {formatMAD(pay.amount)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
