import { Activity, ArrowUpCircle, HeartPulse, Settings } from 'lucide-react';
import type { PageId } from '../types';
import { CURRENT_APP_VERSION } from '../services/updateService';

interface SidebarProps {
  activePage: PageId;
  onSelect: (page: PageId) => void;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof Activity }> = [
  { id: 'dashboard', label: 'Genel Bakış', icon: Activity },
  { id: 'health', label: 'Sağlık', icon: HeartPulse },
  { id: 'upgrades', label: 'Yükseltmeler', icon: ArrowUpCircle },
  { id: 'settings', label: 'Ayarlar', icon: Settings },
];

/** Sol gezinme menüsü */
export function Sidebar({ activePage, onSelect }: SidebarProps) {
  return (
    <aside className="flex w-56 shrink-0 flex-col justify-between border-r border-white/10 bg-[#0d1016]/80 p-4 backdrop-blur-xl">
      <div>
        <div className="mb-8 px-2">
          <h1 className="text-lg font-semibold tracking-tight text-white">Optima</h1>
          <p className="text-xs text-slate-400">Sistem Analiz Aracı</p>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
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
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-white/10 px-2 pt-3 text-xs text-slate-500">
        <span className="tabular-nums">v{CURRENT_APP_VERSION}</span> · Açık Kaynak
      </div>
    </aside>
  );
}
