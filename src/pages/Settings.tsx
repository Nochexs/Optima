import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  Check,
  Database,
  ExternalLink,
  Eye,
  Info,
  RefreshCw,
  Shield,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import type { AppTranslations } from '../i18n/translations';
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
  LanguageCode,
  UpdateCheckResult,
  UserProfile,
  UserSettings,
} from '../types';

interface SettingsProps {
  profile: UserProfile;
  consentMessage: string;
  pendingHotfix: UpdateCheckResult | null;
  t: AppTranslations;
  onChangeSettings: (next: UserSettings) => void;
  onToggleConsent: (consent: boolean) => void;
  onOpenUpdateModal: (result: UpdateCheckResult) => void;
}

const GITHUB_REPO_URL = 'https://github.com/Nochexs/Optima';

/** ISO tarih metnini seçili dile uygun göreli zamana çevirir */
function formatRelativeTime(isoDate: string | null, t: AppTranslations): string {
  if (!isoDate) return t.settings.relNotChecked;
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return t.settings.relCurrent;

  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return t.settings.relJustNow;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return t.settings.relMinAgo(diffMin);
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return t.settings.relHourAgo(diffHour);
  return t.settings.relDayAgo(Math.floor(diffHour / 24));
}

/** Kapsamlı Ayarlar sayfası: tüm değişiklikler anında user.json'a kaydedilir */
export function Settings({
  profile,
  consentMessage,
  pendingHotfix,
  t,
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
  const [hasShortcut, setHasShortcut] = useState(false);
  const [creatingShortcut, setCreatingShortcut] = useState(false);
  const [shortcutMessage, setShortcutMessage] = useState('');
  const [, setTimeTick] = useState(0);
  const isTauri =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  useEffect(() => {
    void getCurrentAppVersion().then(setAppVersion);
    if (isTauri) {
      void invoke<boolean>('has_desktop_shortcut')
        .then(setHasShortcut)
        .catch(() => {});
    }
  }, [isTauri]);

  useEffect(() => {
    const timer = window.setInterval(() => setTimeTick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    const result = await checkForUpdates(undefined, settings.language);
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
        ? t.settings.dbUpdated(
            res.cpuCount,
            res.gpuCount,
            res.monitorCount,
            res.ramCount,
          )
        : `${t.settings.errorPrefix}: ${res.error}`,
    );
  };

  const handleCreateShortcut = async () => {
    if (!isTauri) return;
    setCreatingShortcut(true);
    setShortcutMessage('');
    try {
      await invoke<void>('create_desktop_shortcut');
      setHasShortcut(true);
      setShortcutMessage(t.settings.shortcutCreated);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setShortcutMessage(`${t.settings.shortcutError}: ${msg}`);
    } finally {
      setCreatingShortcut(false);
    }
  };

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-semibold text-white">{t.settings.title}</h2>
        <p className="mt-1 text-sm text-slate-400">
          {t.settings.subtitlePrefix}{' '}
          <code className="text-slate-300">user.json</code>{' '}
          {t.settings.subtitleSuffix}
        </p>
      </header>

      {/* 1. Güncelleme */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <RefreshCw className="h-4 w-4 text-sky-400" />
          <span>{t.settings.updateSection}</span>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.currentVersion}</p>
            <p className="text-xs text-slate-400 tabular-nums">Optima v{appVersion}</p>
          </div>
          <button
            type="button"
            disabled={checkingUpdate}
            onClick={() => void handleCheckUpdate()}
            className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
          >
            {checkingUpdate ? t.settings.checking : t.settings.checkNow}
          </button>
        </div>

        <label className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.checkOnLaunch}</p>
            <p className="text-xs text-slate-400">{t.settings.checkOnLaunchDesc}</p>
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

        {pendingHotfix && !updateResult && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/25 bg-sky-500/10 p-3 text-xs text-sky-200">
            <span>{t.settings.hotfixBanner(pendingHotfix.currentVersion)}</span>
            <button
              type="button"
              onClick={() => onOpenUpdateModal(pendingHotfix)}
              className="shrink-0 rounded-lg bg-sky-500/90 px-3 py-1.5 font-semibold text-white transition hover:bg-sky-500"
            >
              {t.settings.reviewAndUpdate}
            </button>
          </div>
        )}

        {updateResult && (
          <div className="rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-slate-300">
            {updateResult.error ? (
              <span className="text-amber-300">
                {t.settings.errorPrefix}: {updateResult.error}
              </span>
            ) : updateResult.hasUpdate && updateResult.latest ? (
              <span>
                {t.settings.newVersionFound(
                  updateResult.latest.version,
                  updateResult.latest.title,
                )}
              </span>
            ) : (
              <span>
                {t.settings.upToDate}{' '}
                {updateResult.latest
                  ? t.settings.lastRecord(updateResult.latest.version)
                  : ''}
              </span>
            )}
          </div>
        )}
      </GlassCard>

      {/* 2. Gizlilik */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Shield className="h-4 w-4 text-emerald-400" />
          <span>{t.settings.privacySection}</span>
        </div>

        <label className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.shareAnonData}</p>
            <p className="text-xs text-slate-400">{t.settings.shareAnonDataDesc}</p>
          </div>
          <input
            type="checkbox"
            checked={profile.consent === true}
            onChange={(e) => onToggleConsent(e.target.checked)}
            className="h-4 w-4 accent-sky-400"
          />
        </label>

        <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-black/25 p-3.5 text-xs md:grid-cols-2">
          <div className="space-y-1 text-slate-300">
            <p className="font-medium text-emerald-300">{t.settings.sharedTitle}</p>
            <p className="text-[11px] leading-relaxed text-slate-400">
              {t.settings.sharedSummary}
            </p>
          </div>
          <div className="space-y-1 text-slate-300">
            <p className="font-medium text-rose-300">{t.settings.neverSharedTitle}</p>
            <p className="text-[11px] leading-relaxed text-slate-400">
              {t.settings.neverSharedSummary}
            </p>
          </div>
        </div>

        {consentMessage && <p className="text-xs text-sky-300">{consentMessage}</p>}
      </GlassCard>

      {/* 3. Donanım Veritabanı */}
      <GlassCard className="space-y-3">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Database className="h-4 w-4 text-indigo-400" />
          <span>{t.settings.hwDbSection}</span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5 text-xs text-slate-400 tabular-nums">
            <p className="text-sm font-medium text-white">
              {t.settings.hwDbCounts(
                dbStatus.cpuCount,
                dbStatus.gpuCount,
                dbStatus.monitorCount,
                dbStatus.ramCount,
              )}
            </p>
            <p>
              {dbStatus.source === 'cache'
                ? `${t.settings.sourceCache}: ${formatRelativeTime(dbStatus.updatedAt, t)}`
                : t.settings.sourceBundled}
            </p>
          </div>
          <button
            type="button"
            disabled={refreshingDb}
            onClick={() => void handleRefreshDb()}
            className="rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
          >
            {refreshingDb ? t.settings.refreshing : t.settings.refreshDb}
          </button>
        </div>
        {dbMessage && <p className="text-xs text-sky-300">{dbMessage}</p>}
      </GlassCard>

      {/* 4. Görünüm & İzleme */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Eye className="h-4 w-4 text-amber-400" />
          <span>{t.settings.appearanceSection}</span>
        </div>

        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.language}</p>
            <p className="text-xs text-slate-400">{t.settings.languageDesc}</p>
          </div>
          <div className="inline-flex rounded-xl border border-white/10 bg-black/30 p-1 text-xs">
            {(
              [
                { code: 'tr', label: 'TR' },
                { code: 'en', label: 'EN' },
              ] as Array<{ code: LanguageCode; label: string }>
            ).map(({ code, label }) => (
              <button
                key={code}
                type="button"
                onClick={() => onChangeSettings({ ...settings, language: code })}
                className={`rounded-lg px-3 py-1 font-medium transition ${
                  settings.language === code
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.theme}</p>
            <p className="text-xs text-slate-400">{t.settings.themeDesc}</p>
          </div>
          <div className="inline-flex flex-wrap justify-end gap-1 rounded-xl border border-white/10 bg-black/30 p-1 text-xs">
            {(
              [
                { value: 'dark', label: t.settings.themeDark, swatch: '#12151b' },
                { value: 'light', label: t.settings.themeLight, swatch: '#2a303a' },
                { value: 'midnight', label: t.settings.themeMidnight, swatch: '#152340' },
                { value: 'forest', label: t.settings.themeForest, swatch: '#162b23' },
              ] as const
            ).map(({ value, label, swatch }) => (
              <button
                key={value}
                type="button"
                onClick={() => onChangeSettings({ ...settings, theme: value })}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition ${
                  settings.theme === value
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full border border-white/25"
                  style={{ backgroundColor: swatch }}
                />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.tempUnit}</p>
            <p className="text-xs text-slate-400">{t.settings.tempUnitDesc}</p>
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
            <p className="text-sm font-medium text-white">{t.settings.pollingRate}</p>
            <p className="text-xs text-slate-400">{t.settings.pollingRateDesc}</p>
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

        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.cardDensity}</p>
            <p className="text-xs text-slate-400">{t.settings.cardDensityDesc}</p>
          </div>
          <div className="inline-flex rounded-xl border border-white/10 bg-black/30 p-1 text-xs">
            {(
              [
                { value: 'comfortable', label: t.settings.densityComfortable },
                { value: 'compact', label: t.settings.densityCompact },
              ] as const
            ).map(({ value, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => onChangeSettings({ ...settings, cardDensity: value })}
                className={`rounded-lg px-3 py-1 font-medium transition ${
                  settings.cardDensity === value
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.showMonitors}</p>
            <p className="text-xs text-slate-400">{t.settings.showMonitorsDesc}</p>
          </div>
          <input
            type="checkbox"
            checked={settings.showMonitors}
            onChange={(e) =>
              onChangeSettings({ ...settings, showMonitors: e.target.checked })
            }
            className="h-4 w-4 accent-sky-400"
          />
        </label>

        <label className="flex items-center justify-between border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">{t.settings.showDisks}</p>
            <p className="text-xs text-slate-400">{t.settings.showDisksDesc}</p>
          </div>
          <input
            type="checkbox"
            checked={settings.showDisks}
            onChange={(e) =>
              onChangeSettings({ ...settings, showDisks: e.target.checked })
            }
            className="h-4 w-4 accent-sky-400"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <div>
            <p className="text-sm font-medium text-white">
              {t.settings.desktopShortcut}
            </p>
            <p className="text-xs text-slate-400">
              {t.settings.desktopShortcutDesc}
            </p>
          </div>
          <button
            type="button"
            disabled={!isTauri || creatingShortcut}
            onClick={() => void handleCreateShortcut()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
          >
            {hasShortcut && <Check className="h-3.5 w-3.5 text-emerald-400" />}
            <span>
              {creatingShortcut
                ? t.shortcut.creating
                : hasShortcut
                  ? t.settings.shortcutExists
                  : t.settings.createShortcutBtn}
            </span>
          </button>
        </div>
        {shortcutMessage && (
          <p className="text-xs text-sky-300">{shortcutMessage}</p>
        )}
      </GlassCard>

      {/* 5. Hakkında */}
      <GlassCard className="space-y-3">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Info className="h-4 w-4 text-slate-300" />
          <span>{t.settings.aboutSection}</span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="space-y-1">
            <p className="text-sm font-medium text-white tabular-nums">
              Optima v{appVersion}
            </p>
            <p>{t.settings.aboutDesc}</p>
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
            <span>{t.settings.githubRepo}</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </GlassCard>
    </div>
  );
}
