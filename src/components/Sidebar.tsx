import { useEffect, useState } from 'react';
import {
  Activity,
  ArrowUpCircle,
  Gauge,
  HeartPulse,
  MessageSquarePlus,
  Monitor,
  Settings,
} from 'lucide-react';
import type { AppTranslations } from '../i18n/translations';
import {
  CURRENT_APP_VERSION,
  getCurrentAppVersion,
} from '../services/updateService';
import type { AppUsage, PageId } from '../types';

interface SidebarProps {
  activePage: PageId;
  hasPendingUpdate?: boolean;
  appUsage: AppUsage;
  t: AppTranslations;
  onSelect: (page: PageId) => void;
}

/** Sol gezinme menüsü */
export function Sidebar({
  activePage,
  hasPendingUpdate = false,
  appUsage,
  t,
  onSelect,
}: SidebarProps) {
  const [appVersion, setAppVersion] = useState(CURRENT_APP_VERSION);

  useEffect(() => {
    let active = true;
    void getCurrentAppVersion().then((v) => {
      if (active) setAppVersion(v);
    });
    return () => {
      active = false;
    };
  }, []);

  const navItems: Array<{ id: PageId; label: string; icon: typeof Activity }> = [
    { id: 'dashboard', label: t.sidebar.dashboard, icon: Activity },
    { id: 'health', label: t.sidebar.health, icon: HeartPulse },
    { id: 'display', label: t.sidebar.display, icon: Monitor },
    { id: 'upgrades', label: t.sidebar.upgrades, icon: ArrowUpCircle },
    { id: 'benchmark', label: t.sidebar.benchmark, icon: Gauge },
    { id: 'feedback', label: t.sidebar.feedback, icon: MessageSquarePlus },
    { id: 'settings', label: t.sidebar.settings, icon: Settings },
  ];

  return (
    <aside className="flex w-56 shrink-0 flex-col justify-between border-r border-white/10 bg-[#0d1016]/80 p-4 backdrop-blur-xl">
      <div>
        <div className="mb-8 px-2">
          <h1 className="text-lg font-semibold tracking-tight text-white">Optima</h1>
          <p className="text-xs text-slate-400">{t.sidebar.subtitle}</p>
        </div>

        <nav className="space-y-1">
          {navItems.map(({ id, label, icon: Icon }) => {
            const active = activePage === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelect(id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'border border-white/10 bg-white/10 text-white'
                    : 'border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="flex-1 text-left">{label}</span>
                {id === 'settings' && hasPendingUpdate && (
                  <span
                    title={t.sidebar.newBuildTooltip}
                    className="h-2 w-2 rounded-full bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2.5 border-t border-white/10 pt-3">
        {/* Optima'nın kendi canlı kaynak tüketimi */}
        <div className="rounded-xl border border-white/10 bg-[#12151b] px-3 py-2.5 text-[11px] tabular-nums">
          <p className="mb-1.5 text-[10px] uppercase tracking-wider text-slate-500">
            {t.sidebar.appUsageLabel}
          </p>
          <div className="grid grid-cols-3 gap-1.5 text-center">
            <div>
              <p className="text-[9px] text-slate-500">CPU</p>
              <p className="font-medium text-sky-300">
                %{appUsage.cpuPercent.toFixed(1)}
              </p>
            </div>
            <div className="border-x border-white/10">
              <p className="text-[9px] text-slate-500">GPU</p>
              <p className="font-medium text-indigo-300">
                {appUsage.gpuPercent !== null
                  ? `%${appUsage.gpuPercent.toFixed(1)}`
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-[9px] text-slate-500">RAM</p>
              <p className="font-medium text-emerald-300">
                {Math.round(appUsage.ramMb)} MB
              </p>
            </div>
          </div>
        </div>

        <div className="px-2 text-xs text-slate-500">
          <span className="tabular-nums">v{appVersion}</span> ·{' '}
          {t.sidebar.openSource}
        </div>
      </div>
    </aside>
  );
}
