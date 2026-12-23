import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import {
  CheckCircle2,
  Download,
  FolderOpen,
  Minus,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  fetchLatestInstallerInfo,
  type LatestReleaseInfo,
} from './supabaseClient';

type SetupStep = 'welcome' | 'progress' | 'done';

interface SetupProgressPayload {
  downloaded: number;
  total: number;
}

const DEFAULT_INSTALL_DIR = 'C:\\Program Files\\Optima';
const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

/** Byte değerini MB metnine çevirir */
function formatMb(bytes: number): string {
  return (bytes / BYTES_PER_MB).toFixed(2);
}

/** Hızı MB/s veya < 1 MB/s ise KB/s olarak biçimlendirir */
function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 KB/s';
  if (bps >= BYTES_PER_MB) return `${(bps / BYTES_PER_MB).toFixed(2)} MB/s`;
  return `${Math.round(bps / BYTES_PER_KB)} KB/s`;
}

/** Kalan süreyi okunaklı biçimde döndürür */
function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Hesaplanıyor...';
  const s = Math.ceil(seconds);
  if (s < 60) return `${s} sn kaldı`;
  return `${Math.floor(s / 60)} dk ${s % 60} sn kaldı`;
}

/** Optima özel kurulum sihirbazı (Optima-Setup.exe) */
export default function App() {
  const [step, setStep] = useState<SetupStep>('welcome');
  const [installDir, setInstallDir] = useState<string>(DEFAULT_INSTALL_DIR);
  const [releaseInfo, setReleaseInfo] = useState<LatestReleaseInfo | null>(null);
  const [phaseLabel, setPhaseLabel] = useState<string>('En güncel sürüm sorgulanıyor...');
  const [downloaded, setDownloaded] = useState<number>(0);
  const [total, setTotal] = useState<number>(0);
  const [speedBps, setSpeedBps] = useState<number>(0);
  const [isInstalling, setIsInstalling] = useState<boolean>(false);
  const [launchAfterFinish, setLaunchAfterFinish] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string>('');

  const lastSampleRef = useRef<{ time: number; bytes: number } | null>(null);

  // Rust tarafından gelen indirme ve kurulum aşaması event'lerini dinle
  useEffect(() => {
    const isTauri =
      typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
    if (!isTauri) return;

    let unlistenProgress: (() => void) | undefined;
    let unlistenInstalling: (() => void) | undefined;

    listen<SetupProgressPayload>('setup-progress', (event) => {
      const { downloaded: dl, total: tot } = event.payload;
      const now = performance.now();

      setDownloaded(dl);
      if (tot > 0) setTotal(tot);

      const prev = lastSampleRef.current;
      if (!prev) {
        lastSampleRef.current = { time: now, bytes: dl };
        return;
      }

      const elapsedSec = (now - prev.time) / 1000;
      if (elapsedSec >= 0.25) {
        const instant = (dl - prev.bytes) / elapsedSec;
        setSpeedBps((old) => (old > 0 ? old * 0.4 + instant * 0.6 : instant));
        lastSampleRef.current = { time: now, bytes: dl };
      }
    }).then((fn) => {
      unlistenProgress = fn;
    });

    listen('setup-installing', () => {
      setIsInstalling(true);
      setPhaseLabel('Optima kuruluyor, lütfen bekleyin...');
    }).then((fn) => {
      unlistenInstalling = fn;
    });

    return () => {
      if (unlistenProgress) unlistenProgress();
      if (unlistenInstalling) unlistenInstalling();
    };
  }, []);

  /** Tauri dialog eklentisi ile kurulum klasörü seçtirir */
  const handleBrowseFolder = async () => {
    setErrorMessage('');
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        defaultPath: installDir,
        title: 'Optima Kurulum Klasörünü Seçin',
      });

      if (typeof selected === 'string' && selected.trim()) {
        setInstallDir(selected);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Klasör seçimi açılamadı.',
      );
    }
  };

  /** Supabase'den güncel linki çekip Rust üzerinden stream indirme ve sessiz kurulumu başlatır */
  const handleStartInstall = async () => {
    setErrorMessage('');
    setDownloaded(0);
    setTotal(0);
    setSpeedBps(0);
    setIsInstalling(false);
    setStep('progress');
    setPhaseLabel('En güncel sürüm bilgisi alınıyor...');

    try {
      const latest = await fetchLatestInstallerInfo();
      setReleaseInfo(latest);
      setPhaseLabel(`Optima v${latest.version} indiriliyor...`);
      lastSampleRef.current = { time: performance.now(), bytes: 0 };

      await invoke<void>('download_and_install_optima', {
        url: latest.download_url,
        installDir,
      });

      setStep('done');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrorMessage(msg);
      setStep('welcome');
    }
  };

  /** Kurulum bitince isteğe bağlı olarak Optima'yı başlatır ve sihirbazı kapatır */
  const handleFinish = async () => {
    try {
      if (launchAfterFinish) {
        await invoke<void>('launch_installed_optima', { installDir });
      } else {
        await invoke<void>('exit_setup');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const percent =
    total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
  const remainingSec =
    speedBps > 0 && total > 0 ? Math.max(0, total - downloaded) / speedBps : 0;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden">
      {/* Windows varsayılanı yerine özel koyu başlık çubuğu */}
      <div
        data-tauri-drag-region
        className="flex h-9 shrink-0 select-none items-center justify-between border-b border-white/10 bg-[#0b0d10]/95 pl-4"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-2 text-xs font-medium text-slate-300"
        >
          <span
            data-tauri-drag-region
            className="inline-block h-2 w-2 rounded-full bg-sky-400"
          />
          <span data-tauri-drag-region>Optima Kurulum</span>
        </div>

        <div className="flex h-full items-center">
          <button
            type="button"
            onClick={() => void getCurrentWindow().minimize()}
            aria-label="Küçült"
            className="flex h-full w-10 items-center justify-center text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void getCurrentWindow().close()}
            aria-label="Kapat"
            className="flex h-full w-10 items-center justify-center text-slate-400 transition hover:bg-rose-500/85 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center p-4">
        <div className="glass-panel flex h-full w-full flex-col justify-between p-6 shadow-2xl">
        {/* Üst başlık */}
        <header className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-white">
              Optima Kurulum Sihirbazı
            </h1>
            <p className="text-xs text-slate-400">
              Hafif, açık kaynaklı Windows sistem analiz aracı
            </p>
          </div>
          {releaseInfo && (
            <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-300 tabular-nums">
              v{releaseInfo.version}
            </span>
          )}
        </header>

        {/* Adım 1: Hoş geldiniz ve klasör seçimi */}
        {step === 'welcome' && (
          <section className="space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-base font-medium text-white">Hoş Geldiniz</h2>
              <p className="text-xs leading-relaxed text-slate-300">
                Kurulum sihirbazı Optima&apos;nın en güncel kararlı sürümünü otomatik
                olarak indirip seçtiğiniz klasöre sessiz şekilde kuracaktır.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-300">
                Kurulum Klasörü
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={installDir}
                  onChange={(e) => setInstallDir(e.target.value)}
                  className="flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-slate-100 outline-none focus:border-sky-400/50"
                />
                <button
                  type="button"
                  onClick={() => void handleBrowseFolder()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15"
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>Gözat</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                Varsayılan konum: C:\Program Files\Optima
              </p>
            </div>

            {errorMessage && (
              <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-xs text-rose-200">
                {errorMessage}
              </div>
            )}
          </section>
        )}

        {/* Adım 2: İndirme ve sessiz kurulum */}
        {step === 'progress' && (
          <section className="space-y-4">
            <div className="flex items-center gap-2.5 text-sm font-medium text-white">
              <RefreshCw className="h-4 w-4 animate-spin text-sky-400" />
              <span>{phaseLabel}</span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-300 tabular-nums">
                <span>
                  {isInstalling
                    ? 'Kurulum dosyaları kopyalanıyor...'
                    : total > 0
                      ? `${formatMb(downloaded)} / ${formatMb(total)} MB`
                      : `${formatMb(downloaded)} MB`}
                </span>
                <span className="font-semibold text-white">
                  {isInstalling ? 'Kuruluyor' : `${percent}%`}
                </span>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-all duration-300 ease-out"
                  style={{ width: `${isInstalling ? 100 : percent}%` }}
                />
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                <span>Hız: {isInstalling ? '—' : formatSpeed(speedBps)}</span>
                <span>{isInstalling ? 'Neredeyse bitti' : formatEta(remainingSec)}</span>
              </div>
            </div>
          </section>
        )}

        {/* Adım 3: Tamamlandı */}
        {step === 'done' && (
          <section className="space-y-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-8 w-8 text-emerald-400" />
              <div>
                <h2 className="text-base font-semibold text-white">
                  Kurulum Tamamlandı
                </h2>
                <p className="text-xs text-slate-400">
                  Optima başarıyla <span className="text-slate-200">{installDir}</span>{' '}
                  klasörüne kuruldu.
                </p>
              </div>
            </div>

            <label className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-black/25 p-3 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={launchAfterFinish}
                onChange={(e) => setLaunchAfterFinish(e.target.checked)}
                className="h-4 w-4 accent-sky-400"
              />
              <span>Optima&apos;yı Başlat</span>
            </label>

            {errorMessage && (
              <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 p-3 text-xs text-rose-200">
                {errorMessage}
              </div>
            )}
          </section>
        )}

        {/* Alt aksiyon çubuğu */}
        <footer className="flex items-center justify-end gap-2.5 border-t border-white/10 pt-4">
          {step === 'welcome' && (
            <>
              <button
                type="button"
                onClick={() => void invoke('exit_setup')}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/10"
              >
                İptal
              </button>
              <button
                type="button"
                onClick={() => void handleStartInstall()}
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500/90 px-5 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Kur</span>
              </button>
            </>
          )}

          {step === 'progress' && (
            <span className="text-xs text-slate-400">
              Kurulum tamamlanana kadar pencereyi kapatmayın.
            </span>
          )}

          {step === 'done' && (
            <button
              type="button"
              onClick={() => void handleFinish()}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500/90 px-5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{launchAfterFinish ? "Optima'yı Başlat" : 'Bitir'}</span>
            </button>
          )}
        </footer>
      </div>
      </div>
    </div>
  );
}
