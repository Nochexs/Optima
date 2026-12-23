import { useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { AlertTriangle, Download, RefreshCw, X } from 'lucide-react';
import {
  downloadAndRunUpdate,
  getUpdateFileSize,
} from '../services/updateService';
import type { AppUpdateRecord, UpdateProgressPayload } from '../types';

interface UpdateModalProps {
  mode: 'upgrade' | 'rollback';
  currentVersion: string;
  update: AppUpdateRecord;
  isMandatory: boolean;
  onClose: () => void;
}

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

/** Byte değerini MB metnine çevirir */
function formatMegabytes(bytes: number): string {
  return (bytes / BYTES_PER_MB).toFixed(2);
}

/** Anlık indirme hızını MB/s veya <1 MB/s ise KB/s biçiminde döndürür */
function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec >= BYTES_PER_MB) {
    return `${(bytesPerSec / BYTES_PER_MB).toFixed(2)} MB/s`;
  }
  return `${Math.round(bytesPerSec / BYTES_PER_KB)} KB/s`;
}

/** Kalan süreyi "sn" veya "dk sn kaldı" biçiminde döndürür */
function formatRemainingTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Hesaplanıyor...';
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `${rounded} sn kaldı`;
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins} dk ${secs} sn kaldı`;
}

/** Koyu temalı, cam efektli uygulama içi güncelleme ve geri alma penceresi */
export function UpdateModal({
  mode,
  currentVersion,
  update,
  isMandatory,
  onClose,
}: UpdateModalProps) {
  const [totalBytes, setTotalBytes] = useState<number>(0);
  const [downloadedBytes, setDownloadedBytes] = useState<number>(0);
  const [speedBps, setSpeedBps] = useState<number>(0);
  const [isLoadingSize, setIsLoadingSize] = useState<boolean>(true);
  const [isDownloading, setIsDownloading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Hız hesaplaması için önceki örnek zaman ve byte bilgisini sakla
  const lastSampleRef = useRef<{ time: number; bytes: number } | null>(null);

  // Modal açıldığında uzak dosyanın gerçek boyutunu HTTP HEAD ile çek
  useEffect(() => {
    let active = true;
    setIsLoadingSize(true);
    setErrorMessage('');

    getUpdateFileSize(update.download_url)
      .then((size) => {
        if (active && size > 0) setTotalBytes(size);
      })
      .catch(() => {
        // HEAD boyutu alınamazsa indirme sırasındaki Content-Length kullanılacak
      })
      .finally(() => {
        if (active) setIsLoadingSize(false);
      });

    return () => {
      active = false;
    };
  }, [update.download_url]);

  // Rust tarafından yayınlanan "update-progress" event'lerini dinle
  useEffect(() => {
    const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (!isTauri) return;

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
        // Titremeyi azaltmak için yumuşatılmış hız ortalaması uygula
        setSpeedBps((old) => (old > 0 ? old * 0.4 + instantSpeed * 0.6 : instantSpeed));
        lastSampleRef.current = { time: now, bytes: downloaded };
      }
    }).then((unlisten) => {
      unlistenFn = unlisten;
    });

    return () => {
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
      await downloadAndRunUpdate(update.download_url);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
      setIsDownloading(false);
    }
  };

  const isRollback = mode === 'rollback';
  const heading = isRollback ? 'Kararlı Sürüme Dön' : update.title;
  const percent =
    totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : 0;
  const remainingBytes = Math.max(0, totalBytes - downloadedBytes);
  const etaSeconds = speedBps > 0 && totalBytes > 0 ? remainingBytes / speedBps : 0;
  const canDismiss = !isMandatory && !isRollback && !isDownloading;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
      <div className="glass-card relative w-full max-w-lg border border-white/15 p-6 shadow-2xl">
        {/* Üst başlık ve kapatma butonu */}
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
                v{currentVersion} → v{update.version}
              </span>
              {(isMandatory || isRollback) && (
                <span className="rounded-full border border-rose-400/30 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300">
                  Zorunlu
                </span>
              )}
            </div>

            <h3 className="text-lg font-semibold text-white">{heading}</h3>
            {isRollback && (
              <p className="text-xs text-slate-400">Hedef sürüm: {update.title}</p>
            )}
          </div>

          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Rollback uyarı kutusu */}
        {isRollback && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <p>
              Mevcut sürümünüz (<span className="tabular-nums">v{currentVersion}</span>)
              engellenen sürümler listesinde yer alıyor. Sistem kararlılığı için önerilen
              sürüme dönmeniz gerekiyor.
            </p>
          </div>
        )}

        {/* Yapılan değişiklikler (Changelog) */}
        <div className="mt-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Yapılan Değişiklikler
          </p>
          <div className="mt-2 max-h-36 overflow-y-auto whitespace-pre-line rounded-xl border border-white/10 bg-black/25 p-3 text-xs leading-relaxed text-slate-300">
            {update.changelog || 'Sürüm notu belirtilmemiş.'}
          </div>
        </div>

        {/* Boyut ve indirme istatistikleri */}
        <div className="mt-5 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
            <span>
              {isDownloading
                ? `${formatMegabytes(downloadedBytes)} / ${
                    totalBytes > 0 ? `${formatMegabytes(totalBytes)} MB` : 'Bilinmiyor'
                  }`
                : isLoadingSize
                  ? 'Dosya boyutu hesaplanıyor...'
                  : totalBytes > 0
                    ? `İndirme boyutu: ${formatMegabytes(totalBytes)} MB`
                    : 'İndirme boyutu alınamadı'}
            </span>
            <span className="font-semibold text-white">{percent}%</span>
          </div>

          {/* Akıcı ilerleme çubuğu */}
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

          {/* Anlık hız ve kalan süre */}
          <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
            <span>
              Hız: {isDownloading ? formatSpeed(speedBps) : '—'}
            </span>
            <span>
              {isDownloading ? formatRemainingTime(etaSeconds) : 'Hazır'}
            </span>
          </div>
        </div>

        {/* Hata mesajı */}
        {errorMessage && (
          <div className="mt-4 rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-xs text-rose-200">
            {errorMessage}
          </div>
        )}

        {/* Eylem butonları */}
        <div className="mt-6 flex items-center justify-end gap-2.5">
          {canDismiss && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10"
            >
              Sonra Hatırlat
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
                <span>İndiriliyor...</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>{isRollback ? 'Kararlı Sürümü Kur' : 'İndir ve Güncelle'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
