import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { AlertTriangle, Download, RefreshCw, X } from 'lucide-react';
import type { AppTranslations } from '../i18n/translations';
import {
  downloadAndRunUpdate,
  getUpdateFileSize,
} from '../services/updateService';
import type {
  AppHotfixRecord,
  AppUpdateRecord,
  LanguageCode,
  UpdateProgressPayload,
} from '../types';

interface UpdateModalProps {
  mode: 'upgrade' | 'rollback';
  currentVersion: string;
  update: AppUpdateRecord;
  isHotfix?: boolean;
  hotfix?: AppHotfixRecord | null;
  lang: LanguageCode;
  isMandatory: boolean;
  autoStart?: boolean;
  t: AppTranslations;
  onClose: () => void;
}

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

function formatMegabytes(bytes: number): string {
  return (bytes / BYTES_PER_MB).toFixed(2);
}

function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec >= BYTES_PER_MB) {
    return `${(bytesPerSec / BYTES_PER_MB).toFixed(2)} MB/s`;
  }
  return `${Math.round(bytesPerSec / BYTES_PER_KB)} KB/s`;
}

function formatRemainingTime(seconds: number, t: AppTranslations): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return t.updateModal.calculating;
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return t.updateModal.secLeft(rounded);
  return t.updateModal.minSecLeft(Math.floor(rounded / 60), rounded % 60);
}

/** Koyu temalı, cam efektli uygulama içi güncelleme ve geri alma penceresi */
export function UpdateModal({
  mode,
  currentVersion,
  update,
  isHotfix = false,
  hotfix = null,
  lang,
  isMandatory,
  autoStart = false,
  t,
  onClose,
}: UpdateModalProps) {
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [downloadedBytes, setDownloadedBytes] = useState<number>(0);
  const [speedBps, setSpeedBps] = useState<number>(0);
  const [isLoadingSize, setIsLoadingSize] = useState<boolean>(true);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const lastSampleRef = useRef<{ time: number; bytes: number } | null>(null);
  const autoStartedRef = useRef(false);

  useEffect(() => {
    let active = true;
    setIsLoadingSize(true);
    setErrorMessage('');

    getUpdateFileSize(update.download_url)
      .then((size) => {
        if (active && size > 0) setTotalBytes(size);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingSize(false);
      });

    return () => {
      active = false;
    };
  }, [update.download_url]);

  useEffect(() => {
    const isTauri =
      typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (!isTauri) return;

    let cancelled = false;
    let unlistenFn: (() => void) | undefined;

    listen<UpdateProgressPayload>('update-progress', (event) => {
      const { downloaded, total } = event.payload;
      const now = performance.now();

      setDownloadedBytes(downloaded);
      if (total > 0) setTotalBytes(total);

      const prev = lastSampleRef.current;
      if (!prev) {
        lastSampleRef.current = { time: now, bytes: downloaded };
        return;
      }

      const elapsedSec = (now - prev.time) / 1000;
      if (elapsedSec >= 0.25) {
        const deltaBytes = downloaded - prev.bytes;
        const instantSpeed = deltaBytes / elapsedSec;
        setSpeedBps((old) =>
          old > 0 ? old * 0.4 + instantSpeed * 0.6 : instantSpeed,
        );
        lastSampleRef.current = { time: now, bytes: downloaded };
      }
    }).then((unlisten) => {
      if (cancelled) {
        unlisten();
      } else {
        unlistenFn = unlisten;
      }
    });

    return () => {
      cancelled = true;
      if (unlistenFn) unlistenFn();
    };
  }, []);

  const handleStartDownload = async () => {
    setErrorMessage('');
    setDownloadedBytes(0);
    setSpeedBps(0);
    lastSampleRef.current = { time: performance.now(), bytes: 0 };
    setIsDownloading(true);

    try {
      const expectedSha256 = hotfix?.build_hash ?? update.build_hash ?? null;
      await downloadAndRunUpdate(update.download_url, expectedSha256);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
      setIsDownloading(false);
    }
  };

  useEffect(() => {
    if (!autoStart || import.meta.env.DEV || autoStartedRef.current) return;
    autoStartedRef.current = true;
    void handleStartDownload();
  }, [autoStart]);

  const isRollback = mode === 'rollback';
  const heading = isRollback
    ? t.updateModal.rollbackTitle
    : isHotfix && hotfix
      ? lang === 'en'
        ? hotfix.title_en
        : hotfix.title_tr
      : update.title;
  const changelogText = (
    isHotfix && hotfix
      ? lang === 'en'
        ? hotfix.notes_en || hotfix.notes_tr
        : hotfix.notes_tr || hotfix.notes_en
      : lang === 'en'
        ? update.changelog_en || update.changelog || update.changelog_tr || ''
        : update.changelog_tr || update.changelog || update.changelog_en || ''
  )
    .replace(/\\n/g, '\n')
    .trim();
  const badgeText = isHotfix
    ? `v${currentVersion} · ${t.updateModal.hotfixBadge}`
    : `v${currentVersion} → v${update.version}`;
  const percent =
    totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : 0;
  const remainingBytes = Math.max(0, totalBytes - downloadedBytes);
  const etaSeconds =
    speedBps > 0 && totalBytes > 0 ? remainingBytes / speedBps : 0;
  const canDismiss = !isMandatory && !isRollback && !isDownloading;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="glass-card relative w-full max-w-lg border border-white/15 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                  isRollback
                    ? 'border-amber-400/30 bg-amber-500/15 text-amber-300'
                    : 'border-sky-400/30 bg-sky-500/15 text-sky-300'
                }`}
              >
                {badgeText}
              </span>
              {(isMandatory || isRollback) && (
                <span className="rounded-full border border-rose-400/30 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                  {t.updateModal.mandatory}
                </span>
              )}
            </div>

            <h3 className="text-lg font-semibold text-white">{heading}</h3>
            {isRollback && (
              <p className="text-xs text-slate-400">
                {t.updateModal.targetVersion}: {update.title}
              </p>
            )}
          </div>

          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t.updateModal.close}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {isRollback && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p>{t.updateModal.rollbackWarn(currentVersion)}</p>
          </div>
        )}

        <div className="mt-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            {t.updateModal.changelogTitle}
          </p>
          <div className="mt-2 max-h-36 overflow-y-auto whitespace-pre-line rounded-xl border border-white/10 bg-black/25 p-3 text-xs leading-relaxed text-slate-300">
            {changelogText || t.updateModal.noChangelog}
          </div>
        </div>

        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
            <span>
              {isDownloading
                ? `${formatMegabytes(downloadedBytes)} / ${
                    totalBytes > 0
                      ? `${formatMegabytes(totalBytes)} MB`
                      : t.updateModal.unknownSize
                  }`
                : isLoadingSize
                  ? t.updateModal.calculatingSize
                  : totalBytes > 0
                    ? t.updateModal.downloadSize(formatMegabytes(totalBytes))
                    : t.updateModal.sizeUnavailable}
            </span>
            <span className="font-semibold text-white">{percent}%</span>
          </div>

          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full transition-all duration-300 ease-out ${
                isRollback
                  ? 'bg-gradient-to-r from-amber-500 to-orange-400'
                  : 'bg-gradient-to-r from-sky-500 to-cyan-400'
              }`}
              style={{ width: `${percent}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
            <span>
              {t.updateModal.speed}: {isDownloading ? formatSpeed(speedBps) : '—'}
            </span>
            <span>
              {isDownloading
                ? formatRemainingTime(etaSeconds, t)
                : t.updateModal.ready}
            </span>
          </div>
        </div>

        {errorMessage && (
          <div className="mt-4 space-y-2">
            <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-xs text-rose-200">
              {errorMessage}
            </div>
            {/sha-?256/i.test(errorMessage) && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-200">
                {t.updateModal.sha256RetryHint}
              </div>
            )}
          </div>
        )}

        {autoStart && isDownloading && !errorMessage && (
          <p className="mt-3 text-[11px] text-sky-300">
            {t.updateModal.autoDownloading}
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10"
            >
              {t.updateModal.remindLater}
            </button>
          )}

          <button
            type="button"
            disabled={isDownloading}
            onClick={() => void handleStartDownload()}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-60 ${
              isRollback
                ? 'bg-amber-500/90 hover:bg-amber-500'
                : 'bg-sky-500/90 hover:bg-sky-500'
            }`}
          >
            {isDownloading ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                <span>{t.updateModal.downloading}</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>
                  {isRollback
                    ? t.updateModal.installStable
                    : t.updateModal.downloadAndUpdate}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
