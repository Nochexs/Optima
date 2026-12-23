import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Database,
  ExternalLink,
  Eye,
  Info,
  RefreshCw,
  Shield,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import {
  getHardwareDatabaseStatus,
  refreshHardwareDatabase,
} from '../services/hardwareService';
import {
  checkForUpdates,
  CURRENT_APP_VERSION,
  getCurrentAppVersion,
} from '../services/updateService';
import type {
  HardwareDatabaseStatus,
  UpdateCheckResult,
  UserProfile,
  UserSettings,
} from '../types';

interface SettingsProps {
  profile: UserProfile;
  consentMessage: string;
  onChangeSettings: (next: UserSettings) => void;
  onToggleConsent: (consent: boolean) => void;
  onOpenUpdateModal: (result: UpdateCheckResult) => void;
}

const GITHUB_REPO_URL = 'https://github.com/Nochexs/Optima';

/** ISO tarih metnini "Son kontrol: 2 dakika önce" biçiminde Türkçe göreli zamana çevirir */
function formatRelativeTime(isoDate: string | null): string {
  if (!isoDate) return 'henüz kontrol edilmedi';
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'güncel';

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Az önce';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} dakika önce`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} saat önce`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} gün önce`;
}

/** Kapsamlı Ayarlar sayfası: tüm değişiklikler anında user.json'a kaydedilir */
export function Settings({
  profile,
  consentMessage,
  onChangeSettings,
  onToggleConsent,
  onOpenUpdateModal,
}: SettingsProps) {
  const { settings } = profile;
  const [appVersion, setAppVersion] = useState(CURRENT_APP_VERSION);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [dbStatus, setDbStatus] = useState<HardwareDatabaseStatus>(() =>
    getHardwareDatabaseStatus(),
  );
  const [refreshingDb, setRefreshingDb] = useState(false);
  const [dbMessage, setDbMessage] = useState('');
  const [, setTimeTick] = useState(0);

  useEffect(() => {
    void getCurrentAppVersion().then(setAppVersion);
  }, []);

  // "2 dakika önce" etiketinin Settings açıkken canlı güncellenmesi
  useEffect(() => {
    const timer = window.setInterval(() => setTimeTick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    const result = await checkForUpdates();
    setUpdateResult(result);
    setCheckingUpdate(false);

    if (result.mode !== 'none' && result.latest) {
      onOpenUpdateModal(result);
    }
  };

  const handleRefreshDb = async () => {
    setRefreshingDb(true);
    setDbMessage('');
    const res = await refreshHardwareDatabase();
    setRefreshingDb(false);
    setDbStatus(getHardwareDatabaseStatus());
    setDbMessage(
      res.ok
        ? `Donanım listesi yenilendi (${res.cpuCount} CPU, ${res.gpuCount} GPU).`
        : `Hata: ${res.error}`,
    );
  };

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-semibold text-white">Ayarlar</h2>
        <p className="mt-1 text-sm text-slate-400">
          Tüm değişiklikler anında yerel <code className="text-slate-300">user.json</code>{' '}
          dosyasına kaydedilir.
        </p>
      </header>

      {/* 1. Güncelleme */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <RefreshCw className="h-4 w-4 text-sky-400" />
          <span>Güncelleme</span>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-white">Mevcut Sürüm</p>
            <p className="text-xs text-slate-400 tabular-nums">Optima v{appVersion}</p>
          </div>
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdate()}
            className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
          >
            {checkingUpdate ? 'Kontrol ediliyor...' : 'Güncellemeleri Şimdi Kontrol Et'}
          </button>
        </div>

        <label className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">Açılışta güncelleme kontrol et</p>
            <p className="text-xs text-slate-400">
              Uygulama başlarken Supabase üzerinden yeni sürümü sorgula
            </p>
          </div>
          <input
            type="checkbox"
            checked={settings.checkUpdatesOnLaunch}
            onChange={(e) =>
              onChangeSettings({
                ...settings,
                checkUpdatesOnLaunch: e.target.checked,
              })
            }
            className="h-4 w-4 accent-sky-400"
          />
        </label>

        {updateResult && (
          <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-slate-300">
            {updateResult.error ? (
              <span className="text-amber-300">Hata: {updateResult.error}</span>
            ) : updateResult.hasUpdate && updateResult.latest ? (
              <span>
                Yeni sürüm mevcut:{' '}
                <strong className="tabular-nums">v{updateResult.latest.version}</strong> —{' '}
                {updateResult.latest.title}
              </span>
            ) : (
              <span>
                Optima güncel.
                {updateResult.latest ? ` (Son kayıt: v${updateResult.latest.version})` : ''}
              </span>
            )}
          </div>
        )}
      </GlassCard>

      {/* 2. Gizlilik */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Shield className="h-4 w-4 text-emerald-400" />
          <span>Gizlilik</span>
        </div>

        <label className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-white">
              Anonim sistem verilerini paylaş
            </p>
            <p className="text-xs text-slate-400">
              Donanım uyumluluğu için anonim özet ve eksik CPU/GPU bildirimlerine izin ver
            </p>
          </div>
          <input
            type="checkbox"
            checked={profile.consent === true}
            onChange={(e) => onToggleConsent(e.target.checked)}
            className="h-4 w-4 accent-sky-400"
          />
        </label>

        {/* Şeffaf veri bilgilendirme kutusu */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-black/25 p-3.5 text-xs md:grid-cols-2">
          <div className="space-y-1 text-slate-300">
            <p className="font-medium text-emerald-300">Paylaşılanlar</p>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Rastgele cihaz UUID&apos;si, işletim sistemi sürümü, CPU/GPU model adı,
              toplam RAM (GB), Optima sürümü ve katalogda olmayan donanım adı.
            </p>
          </div>
          <div className="space-y-1 text-slate-300">
            <p className="font-medium text-rose-300">Asla paylaşılmayanlar</p>
            <p className="text-[11px] leading-relaxed text-slate-400">
              Kişisel dosyalar, kullanıcı/bilgisayar adı, IP adresi, konum bilgisi,
              çalışan uygulamalar ve kullanım geçmişi.
            </p>
          </div>
        </div>

        {consentMessage && <p className="text-xs text-sky-300">{consentMessage}</p>}
      </GlassCard>

      {/* 3. Donanım Veritabanı */}
      <GlassCard className="space-y-3">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Database className="h-4 w-4 text-indigo-400" />
          <span>Donanım Veritabanı</span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5 text-xs text-slate-400 tabular-nums">
            <p className="text-sm font-medium text-white">
              {dbStatus.cpuCount} CPU · {dbStatus.gpuCount} GPU kayıtlı
            </p>
            <p>
              Kaynak:{' '}
              {dbStatus.source === 'cache'
                ? `Önbellek · Son kontrol: ${formatRelativeTime(dbStatus.updatedAt)}`
                : 'Yerleşik JSON listesi'}
            </p>
          </div>
          <button
            type="button"
            disabled={refreshingDb}
            onClick={() => void handleRefreshDb()}
            className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
          >
            {refreshingDb ? 'Yenileniyor...' : 'Donanım Listesini Yenile'}
          </button>
        </div>
        {dbMessage && <p className="text-xs text-sky-300">{dbMessage}</p>}
      </GlassCard>

      {/* 4. Görünüm & İzleme */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Eye className="h-4 w-4 text-amber-400" />
          <span>Görünüm &amp; İzleme</span>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-white">Sıcaklık Birimi</p>
            <p className="text-xs text-slate-400">Tüm sensör kartlarında kullanılır</p>
          </div>
          <div className="inline-flex rounded-xl border border-white/10 bg-black/30 p-1 text-xs">
            {(['C', 'F'] as const).map((unit) => (
              <button
                key={unit}
                type="button"
                onClick={() => onChangeSettings({ ...settings, tempUnit: unit })}
                className={`rounded-lg px-3 py-1 font-medium transition ${
                  settings.tempUnit === unit
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                °{unit}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">Yenileme Hızı</p>
            <p className="text-xs text-slate-400">Canlı veri akışı örnekleme aralığı</p>
          </div>
          <div className="inline-flex rounded-xl border border-white/10 bg-black/30 p-1 text-xs tabular-nums">
            {[1000, 2000, 5000].map((ms) => (
              <button
                key={ms}
                type="button"
                onClick={() =>
                  onChangeSettings({ ...settings, pollingIntervalMs: ms })
                }
                className={`rounded-lg px-3 py-1 font-medium transition ${
                  settings.pollingIntervalMs === ms
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ms / 1000}s
              </button>
            ))}
          </div>
        </div>
      </GlassCard>

      {/* 5. Hakkında */}
      <GlassCard className="space-y-3">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Info className="h-4 w-4 text-slate-300" />
          <span>Hakkında</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="space-y-1">
            <p className="text-sm font-medium text-white tabular-nums">
              Optima v{appVersion}
            </p>
            <p>Açık kaynaklı, hafif Windows sistem analiz aracı · MIT Lisansı</p>
          </div>

          <button
            type="button"
            onClick={() => {
              const isTauri =
                typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
              if (isTauri) {
                void invoke('open_external_url', { url: GITHUB_REPO_URL });
              } else {
                window.open(GITHUB_REPO_URL, '_blank', 'noopener,noreferrer');
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10"
          >
            <span>GitHub Deposu</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </GlassCard>
    </div>
  );
}
