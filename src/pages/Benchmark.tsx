import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  Check,
  Copy,
  Cpu,
  Gauge,
  Gpu,
  HardDrive,
  Maximize2,
  MemoryStick,
  Play,
  ShieldCheck,
  Square,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import {
  GpuBenchmarkScene,
  type GpuBenchResult,
} from '../components/GpuBenchmarkScene';
import type { AppTranslations } from '../i18n/translations';
import type {
  BenchmarkProgress,
  BenchmarkResult,
  SystemBenchResult,
  SystemSnapshot,
} from '../types';

interface BenchmarkProps {
  snapshot: SystemSnapshot;
  t: AppTranslations;
}

const LAST_BENCH_KEY = 'optima_last_benchmark_v2';

function loadLastResult(): BenchmarkResult | null {
  try {
    const raw = localStorage.getItem(LAST_BENCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BenchmarkResult;
    return typeof parsed?.overallScore === 'number' &&
      typeof parsed?.gpuScore === 'number'
      ? parsed
      : null;
  } catch {
    return null;
  }
}

/** Geekbench tarzı detaylı sistem bilgileri, büyük skor kartları ve iş yükü dökümlü Benchmark ekranı */
export function Benchmark({ snapshot, t }: BenchmarkProps) {
  const [running, setRunning] = useState(false);
  const [showGpuConfirm, setShowGpuConfirm] = useState(false);
  const [runningGpu, setRunningGpu] = useState(false);
  const [copied, setCopied] = useState(false);
  const [pendingSysResult, setPendingSysResult] =
    useState<SystemBenchResult | null>(null);
  const [progress, setProgress] = useState<BenchmarkProgress>({
    stage: '',
    percent: 0,
  });
  const [statusMsg, setStatusMsg] = useState('');
  const [selectedGpuIdx, setSelectedGpuIdx] = useState<number>(() => {
    const idx = snapshot.gpus.findIndex((g) => g.kind === 'dedicated');
    return idx >= 0 ? idx : 0;
  });
  const [result, setResult] = useState<BenchmarkResult | null>(() =>
    loadLastResult(),
  );
  const benchStartRef = useRef<number>(0);

  const safeGpuIdx =
    selectedGpuIdx >= 0 && selectedGpuIdx < snapshot.gpus.length
      ? selectedGpuIdx
      : 0;
  const selectedGpu = snapshot.gpus[safeGpuIdx] ?? null;

  const isTauri =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  useEffect(() => {
    if (!isTauri) return;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    listen<BenchmarkProgress>('benchmark-progress', (event) => {
      setProgress(event.payload);
    }).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [isTauri]);

  const stageText = (() => {
    switch (progress.stage) {
      case 'cpu_single':
        return t.benchmark.stageSingle;
      case 'cpu_multi':
        return t.benchmark.stageMulti;
      case 'ram':
        return t.benchmark.stageRam;
      case 'disk':
        return t.benchmark.stageDisk;
      case 'gpu':
        return t.benchmark.stageGpu;
      case 'done':
        return t.benchmark.stageDone;
      default:
        return t.benchmark.runningBtn;
    }
  })();

  const handleGpuComplete = useCallback(
    (gpuRes: GpuBenchResult) => {
      setRunningGpu(false);
      setRunning(false);
      setProgress({ stage: 'done', percent: 100 });

      if (!pendingSysResult) return;

      const overallScore = Math.max(
        5,
        Math.min(
          100,
          Math.round(
            pendingSysResult.cpuSingleScore * 0.15 +
              pendingSysResult.cpuMultiScore * 0.25 +
              gpuRes.score * 0.3 +
              pendingSysResult.ramScore * 0.15 +
              pendingSysResult.diskScore * 0.15,
          ),
        ),
      );

      const finalResult: BenchmarkResult = {
        ...pendingSysResult,
        overallScore,
        gpuScore: gpuRes.score,
        gpuAvgFps: gpuRes.avgFps,
        gpuLow1Fps: gpuRes.low1Fps,
        gpuTriangles: gpuRes.triangles,
        gpuRenderer: gpuRes.rendererName,
        gpuStages: gpuRes.stages,
        durationSec:
          benchStartRef.current > 0
            ? Math.round(((performance.now() - benchStartRef.current) / 1000) * 10) / 10
            : pendingSysResult.durationSec,
      };

      setResult(finalResult);
      setPendingSysResult(null);
      try {
        localStorage.setItem(LAST_BENCH_KEY, JSON.stringify(finalResult));
      } catch {
        // Önbellek hatasında sonucu bozma
      }
    },
    [pendingSysResult],
  );

  const handleGpuError = useCallback((err: string) => {
    setRunningGpu(false);
    setRunning(false);
    setPendingSysResult(null);
    setProgress({ stage: '', percent: 0 });
    setStatusMsg(err);
  }, []);

  const handleGpuProgress = useCallback((pct: number) => {
    setProgress({
      stage: 'gpu',
      percent: Math.min(99, 80 + Math.round(pct * 0.19)),
    });
  }, []);

  const handleStart = async () => {
    if (!isTauri) {
      setStatusMsg(t.benchmark.tauriOnlyWarn);
      return;
    }
    benchStartRef.current = performance.now();
    setRunning(true);
    setShowGpuConfirm(false);
    setRunningGpu(false);
    setPendingSysResult(null);
    setStatusMsg('');
    setProgress({ stage: 'cpu_single', percent: 5 });

    try {
      const sysRes = await invoke<SystemBenchResult>('run_system_benchmark');
      setPendingSysResult(sysRes);
      setProgress({ stage: 'gpu', percent: 80 });
      setShowGpuConfirm(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg(msg.includes('iptal') ? t.benchmark.cancelledMsg : msg);
      setProgress({ stage: '', percent: 0 });
      setRunning(false);
    }
  };

  const handleConfirmGpuStart = () => {
    setShowGpuConfirm(false);
    setRunningGpu(true);
  };

  const handleCancel = async () => {
    if (showGpuConfirm || runningGpu) {
      setShowGpuConfirm(false);
      setRunningGpu(false);
      setRunning(false);
      setPendingSysResult(null);
      setProgress({ stage: '', percent: 0 });
      setStatusMsg(t.benchmark.cancelledMsg);
      return;
    }
    if (!isTauri) return;
    await invoke('cancel_system_benchmark').catch(() => undefined);
  };

  const handleCopySummary = async () => {
    if (!result) return;
    const diskLines =
      result.diskResults && result.diskResults.length > 0
        ? [
            `Disk Score: ${result.diskScore}/100`,
            ...result.diskResults.map(
              (d) =>
                `Disk ${d.mountPoint} (${d.kind}) Write / Read: ${d.writeMbS} / ${d.readMbS} MB/s`,
            ),
          ]
        : [
            `Disk Write / Read: ${result.diskScore}/100 (${result.diskWriteMbS} / ${result.diskReadMbS} MB/s)`,
          ];
    const summary = [
      `Optima Benchmark Summary`,
      `Overall: ${result.overallScore}/100`,
      `CPU Single-Core: ${result.cpuSingleScore}/100 (${result.cpuSingleOpsPerSec.toFixed(1)} ops/s)`,
      `CPU Multi-Core: ${result.cpuMultiScore}/100 (${result.cpuMultiOpsPerSec.toFixed(1)} ops/s, ${result.cpuThreadsUsed} threads)`,
      `GPU (Three.js 3D): ${result.gpuScore}/100 (${result.gpuAvgFps} FPS, 1% Low: ${result.gpuLow1Fps} FPS)`,
      `RAM Bandwidth: ${result.ramScore}/100 (${result.ramBandwidthGbS.toFixed(2)} GB/s)`,
      ...diskLines,
      `Hardware: ${snapshot.cpuName} | ${snapshot.gpuName} | ${Math.round(snapshot.ramTotalGb)} GB RAM`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Pano erişimi yoksa sessizce geç
    }
  };

  const primaryMonitor =
    snapshot.monitors.find((m) => m.isPrimary) ?? snapshot.monitors[0] ?? null;

  const ramSummaryText = [
    `${snapshot.ramTotalGb.toFixed(1)} GB`,
    snapshot.ramDetails?.brand,
    snapshot.ramDetails?.ddrType,
    snapshot.ramDetails?.speedMhz ? `${snapshot.ramDetails.speedMhz} MHz` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  // Geekbench tarzı satır tabanlı iş yükü dökümü
  const workloadRows = result
    ? [
        {
          key: 'cpu_s',
          label: t.benchmark.cpuSingle,
          metric: `${result.cpuSingleOpsPerSec.toFixed(1)} ops/s`,
          score: result.cpuSingleScore,
          barClass: 'bg-sky-400',
          icon: Cpu,
        },
        {
          key: 'cpu_m',
          label: t.benchmark.cpuMulti,
          metric: `${result.cpuMultiOpsPerSec.toFixed(1)} ops/s · ${result.cpuThreadsUsed}T`,
          score: result.cpuMultiScore,
          barClass: 'bg-cyan-400',
          icon: Cpu,
        },
        ...(result.gpuStages ?? []).map((st) => ({
          key: `gpu_${st.id}`,
          label: `GPU · ${
            st.id === 'heavy'
              ? t.benchmark.gpuStageHeavy
              : st.id === 'standard'
                ? t.benchmark.gpuStageStandard
                : t.benchmark.gpuStageLight
          }`,
          metric: `${st.avgFps} FPS · ${st.avgFrameMs.toFixed(1)} ms`,
          score: st.score,
          barClass:
            st.id === 'heavy'
              ? 'bg-amber-400'
              : st.id === 'standard'
                ? 'bg-indigo-400'
                : 'bg-emerald-400',
          icon: Gpu,
        })),
        {
          key: 'ram',
          label: t.benchmark.ramBandwidth,
          metric: `${result.ramBandwidthGbS.toFixed(2)} GB/s · ${result.ramBufferMb} MB`,
          score: result.ramScore,
          barClass: 'bg-emerald-400',
          icon: MemoryStick,
        },
        ...(result.diskResults && result.diskResults.length > 0
          ? result.diskResults.flatMap((d) => [
              {
                key: `disk_w_${d.mountPoint}`,
                label: `${d.mountPoint} (${d.kind}) · ${t.benchmark.writeLabel}`,
                metric: `${d.writeMbS} MB/s`,
                score: Math.max(5, Math.min(100, Math.round((d.writeMbS / 2500) * 100))),
                barClass: 'bg-amber-400',
                icon: HardDrive,
              },
              {
                key: `disk_r_${d.mountPoint}`,
                label: `${d.mountPoint} (${d.kind}) · ${t.benchmark.readLabel}`,
                metric: `${d.readMbS} MB/s`,
                score: Math.max(5, Math.min(100, Math.round((d.readMbS / 2500) * 100))),
                barClass: 'bg-orange-400',
                icon: HardDrive,
              },
            ])
          : [
              {
                key: 'disk_w',
                label: `Disk · ${t.benchmark.writeLabel}`,
                metric: `${result.diskWriteMbS} MB/s`,
                score: Math.max(5, Math.min(100, Math.round((result.diskWriteMbS / 2500) * 100))),
                barClass: 'bg-amber-400',
                icon: HardDrive,
              },
              {
                key: 'disk_r',
                label: `Disk · ${t.benchmark.readLabel}`,
                metric: `${result.diskReadMbS} MB/s`,
                score: Math.max(5, Math.min(100, Math.round((result.diskReadMbS / 2500) * 100))),
                barClass: 'bg-orange-400',
                icon: HardDrive,
              },
            ]),
      ]
    : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white">{t.benchmark.title}</h2>
          <p className="mt-1 text-sm text-slate-400">{t.benchmark.subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          {result && (
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? t.benchmark.copiedBtn : t.benchmark.copyBtn}
            </button>
          )}
          {running ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-400/30 bg-rose-500/15 px-4 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
            >
              <Square className="h-3.5 w-3.5" />
              {t.benchmark.cancelBtn}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleStart()}
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500/90 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
            >
              <Play className="h-3.5 w-3.5" />
              {t.benchmark.startBtn}
            </button>
          )}
        </div>
      </header>

      {/* Sade ve ferah test bilgilendirme şeridi */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-emerald-300">
          <ShieldCheck className="h-4 w-4" />
          <span>{t.benchmark.noticeTitle}</span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">
              {t.benchmark.labelCpu}
            </p>
            <p className="mt-1 text-xs font-medium text-slate-100">
              {t.benchmark.infoCpuValue}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">
              {t.benchmark.labelGpu}
            </p>
            <p className="mt-1 text-xs font-medium text-slate-100">
              {t.benchmark.infoGpuValue}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">
              RAM / Disk
            </p>
            <p className="mt-1 text-xs font-medium tabular-nums text-slate-100">
              {t.benchmark.infoRamDiskValue(snapshot.disks.length || 1)}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/25 px-3.5 py-3">
            <p className="text-[10px] uppercase tracking-wider text-slate-500">
              {t.benchmark.labelDuration}
            </p>
            <p className="mt-1 text-xs font-medium tabular-nums text-slate-100">
              {t.benchmark.infoDurationValue}
            </p>
          </div>
        </div>

        {snapshot.gpus.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/20 px-3.5 py-2.5 text-xs">
            <span className="text-slate-400">{t.benchmark.selectGpuLabel}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {snapshot.gpus.map((gpu, idx) => (
                <button
                  key={`${gpu.name}-${idx}`}
                  type="button"
                  disabled={running}
                  onClick={() => setSelectedGpuIdx(idx)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                    safeGpuIdx === idx
                      ? 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200'
                      : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                  }`}
                >
                  {gpu.kind === 'dedicated'
                    ? t.dashboard.gpuDedicated
                    : t.dashboard.gpuIntegrated}
                  : {gpu.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {(running || (progress.percent > 0 && progress.percent < 100)) && (
          <div className="space-y-1.5 border-t border-white/10 pt-3 text-xs tabular-nums">
            <div className="flex items-center justify-between text-slate-300">
              <span>{stageText}</span>
              <span className="font-semibold text-sky-300">%{progress.percent}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-300"
                style={{ width: `${Math.min(100, progress.percent)}%` }}
              />
            </div>
          </div>
        )}

        {showGpuConfirm && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-md">
            <div className="glass-card w-full max-w-md space-y-4 border border-white/15 p-6 shadow-2xl">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-400/25 bg-sky-500/10 text-sky-300">
                  <Maximize2 className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-white">
                    {t.benchmark.gpuFsTitle}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-300">
                    {t.benchmark.gpuFsBody}
                  </p>
                </div>
              </div>

              <p className="rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[11px] text-slate-400">
                {t.benchmark.gpuFsNote}
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCancel()}
                  className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10"
                >
                  {t.benchmark.gpuFsDecline}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmGpuStart}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500/90 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  {t.benchmark.gpuFsAccept}
                </button>
              </div>
            </div>
          </div>
        )}

        {runningGpu && pendingSysResult && (
          <div className="pt-2">
            <GpuBenchmarkScene
              highLoad={
                selectedGpu
                  ? selectedGpu.kind === 'dedicated'
                  : snapshot.gpus.length === 0 ||
                    snapshot.gpus.some((g) => g.kind === 'dedicated')
              }
              preparingLabel={t.benchmark.gpuFsPreparing}
              stageLabels={{
                light: t.benchmark.gpuStageLight,
                standard: t.benchmark.gpuStageStandard,
                heavy: t.benchmark.gpuStageHeavy,
              }}
              objectsUnit={t.benchmark.gpuObjectsUnit}
              cancelLabel={t.benchmark.gpuCancelEsc}
              onProgress={handleGpuProgress}
              onComplete={handleGpuComplete}
              onError={handleGpuError}
              onCancel={() => void handleCancel()}
            />
          </div>
        )}

        {statusMsg && <p className="text-xs text-amber-300">{statusMsg}</p>}
      </GlassCard>

      {/* Geekbench Tarzı Sonuç Görünümü */}
      {result && (
        <div className="space-y-5">
          {/* 1. Üst Büyük Skor Kartları */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <GlassCard className="text-center">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.benchmark.overallScore}
              </p>
              <p className="mt-2 text-4xl font-bold tabular-nums text-white">
                {result.overallScore}
              </p>
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-sky-400"
                  style={{ width: `${result.overallScore}%` }}
                />
              </div>
            </GlassCard>

            <GlassCard className="text-center">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.benchmark.cpuSingle}
              </p>
              <p className="mt-2 text-4xl font-bold tabular-nums text-sky-300">
                {result.cpuSingleScore}
              </p>
              <p className="mt-2 text-[11px] text-slate-500 tabular-nums">
                {result.cpuSingleOpsPerSec.toFixed(0)} ops/s
              </p>
            </GlassCard>

            <GlassCard className="text-center">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.benchmark.cpuMulti}
              </p>
              <p className="mt-2 text-4xl font-bold tabular-nums text-cyan-300">
                {result.cpuMultiScore}
              </p>
              <p className="mt-2 text-[11px] text-slate-500 tabular-nums">
                {result.cpuMultiOpsPerSec.toFixed(0)} ops/s
              </p>
            </GlassCard>

            <GlassCard className="text-center">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.benchmark.gpu3d}
              </p>
              <p className="mt-2 text-4xl font-bold tabular-nums text-indigo-300">
                {result.gpuScore}
              </p>
              <p className="mt-2 text-[11px] text-slate-500 tabular-nums">
                {result.gpuAvgFps} FPS (1% Low: {result.gpuLow1Fps})
              </p>
            </GlassCard>
          </div>

          {/* 2. Geekbench Tarzı Sistem Bilgileri Tablosu */}
          <GlassCard className="space-y-3">
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
              <Gauge className="h-4 w-4 text-sky-400" />
              <span>{t.benchmark.sysInfoTitle}</span>
            </div>

            <div className="grid grid-cols-1 gap-x-8 gap-y-2 border-t border-white/10 pt-3 text-xs md:grid-cols-2">
              <div className="flex items-center justify-between gap-4 border-b border-white/5 py-1.5">
                <span className="text-slate-400">{t.benchmark.labelOs}</span>
                <span className="truncate font-medium text-slate-100">
                  {snapshot.osVersion}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-white/5 py-1.5">
                <span className="text-slate-400">{t.benchmark.labelCpu}</span>
                <span className="truncate font-medium text-slate-100">
                  {snapshot.cpuName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-white/5 py-1.5">
                <span className="text-slate-400">{t.benchmark.labelGpu}</span>
                <span className="truncate font-medium text-slate-100">
                  {result.gpuRenderer || snapshot.gpuName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 border-b border-white/5 py-1.5">
                <span className="text-slate-400">{t.benchmark.labelRam}</span>
                <span className="truncate font-medium tabular-nums text-slate-100">
                  {ramSummaryText}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-1.5">
                <span className="text-slate-400">{t.benchmark.labelDisplay}</span>
                <span className="truncate font-medium tabular-nums text-slate-100">
                  {primaryMonitor
                    ? `${primaryMonitor.name} (${primaryMonitor.resolution} · ${primaryMonitor.refreshHz}Hz)`
                    : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-4 py-1.5">
                <span className="text-slate-400">{t.benchmark.labelDuration}</span>
                <span className="font-medium tabular-nums text-slate-100">
                  {result.durationSec.toFixed(1)} s
                </span>
              </div>
            </div>
          </GlassCard>

          {/* 3. Detaylı İş Yükü Dökümü */}
          <GlassCard className="space-y-3">
            <div className="grid grid-cols-12 items-center gap-3 border-b border-white/10 pb-2 text-[11px] uppercase tracking-wider text-slate-400">
              <span className="col-span-5 sm:col-span-4">{t.benchmark.breakdownTitle}</span>
              <span className="col-span-4 hidden sm:block" />
              <span className="col-span-5 text-right sm:col-span-3">{t.benchmark.colMetric}</span>
              <span className="col-span-2 text-right sm:col-span-1">{t.benchmark.colScore}</span>
            </div>

            <div className="divide-y divide-white/5">
              {workloadRows.map(({ key, label, metric, score, barClass, icon: Icon }) => (
                <div
                  key={key}
                  className="grid grid-cols-12 items-center gap-3 py-2.5 text-xs tabular-nums"
                >
                  <div className="col-span-5 flex items-center gap-2 truncate sm:col-span-4">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate font-medium text-slate-100">
                      {label}
                    </span>
                  </div>

                  <div className="col-span-4 hidden items-center sm:flex">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full ${barClass}`}
                        style={{ width: `${Math.min(100, score)}%` }}
                      />
                    </div>
                  </div>

                  <div className="col-span-5 text-right text-slate-400 sm:col-span-3">
                    {metric}
                  </div>

                  <div className="col-span-2 text-right font-semibold text-white sm:col-span-1">
                    {score}
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>

          {/* Laptop'ta harici kart varken 3D test dahili GPU'da çalıştıysa uyar */}
          {snapshot.gpus.some((g) => g.kind === 'dedicated') &&
            result.gpuRenderer &&
            /uhd|iris|intel\(r\) hd|intel\(r\) graphics|radeon\(tm\) graphics|vega/i.test(
              result.gpuRenderer,
            ) && (
              <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                {t.benchmark.gpuIgpuWarning}
              </div>
            )}

          <p className="text-xs text-slate-500">
            {t.benchmark.lastResultNote}
          </p>
        </div>
      )}
    </div>
  );
}
