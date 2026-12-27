import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Contrast,
  Eye,
  Film,
  Gamepad2,
  Monitor,
  Moon,
  Power,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Volume2,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import type { AppTranslations } from '../i18n/translations';
import {
  fetchMonitorControls,
  setMonitorFeature,
  setSoftwareGamma,
} from '../services/monitorService';
import type { MonitorControlState, MonitorFeatureKey } from '../types';

interface DisplayProps {
  t: AppTranslations;
}

interface QuickMode {
  id: 'standard' | 'gaming' | 'cinema' | 'reading' | 'night';
  icon: typeof Sun;
  brightness: number;
  contrast: number;
  sharpness: number;
  colorPreset: number;
  swBrightness: number;
  swWarmth: number;
}

const QUICK_MODES: QuickMode[] = [
  {
    id: 'standard',
    icon: Sun,
    brightness: 70,
    contrast: 50,
    sharpness: 50,
    colorPreset: 5,
    swBrightness: 1.0,
    swWarmth: 0.0,
  },
  {
    id: 'gaming',
    icon: Gamepad2,
    brightness: 95,
    contrast: 65,
    sharpness: 65,
    colorPreset: 6,
    swBrightness: 1.05,
    swWarmth: 0.0,
  },
  {
    id: 'cinema',
    icon: Film,
    brightness: 60,
    contrast: 75,
    sharpness: 50,
    colorPreset: 4,
    swBrightness: 0.95,
    swWarmth: 0.15,
  },
  {
    id: 'reading',
    icon: BookOpen,
    brightness: 35,
    contrast: 45,
    sharpness: 45,
    colorPreset: 4,
    swBrightness: 0.85,
    swWarmth: 0.35,
  },
  {
    id: 'night',
    icon: Moon,
    brightness: 20,
    contrast: 40,
    sharpness: 40,
    colorPreset: 4,
    swBrightness: 0.72,
    swWarmth: 0.7,
  },
];

/** Monitör parlaklık, görüntü modu, DDC/CI donanım ayarları ve yazılımsal göz koruma sayfası */
export function Display({ t }: DisplayProps) {
  const [monitors, setMonitors] = useState<MonitorControlState[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Her monitör için ayrı yazılımsal parlaklık, sıcaklık ve aktif hızlı mod durumu
  const [perMonitor, setPerMonitor] = useState<
    Record<number, { brightness: number; warmth: number; mode: string | null }>
  >({});

  const timersRef = useRef<Record<string, number>>({});
  const gammaTimersRef = useRef<Record<number, number>>({});

  const loadMonitors = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const list = await fetchMonitorControls();
      setMonitors(list);
      setSelectedIdx((prev) => (prev < list.length ? prev : 0));
    } catch (err) {
      setErrorMsg(
        `${t.display.errorPrefix}: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMonitors();
    return () => {
      Object.values(timersRef.current).forEach((id) => window.clearTimeout(id));
      Object.values(gammaTimersRef.current).forEach((id) =>
        window.clearTimeout(id),
      );
    };
  }, []);

  const current = monitors[selectedIdx] ?? null;
  const currentSw = current
    ? (perMonitor[current.index] ?? { brightness: 100, warmth: 0, mode: null })
    : { brightness: 100, warmth: 0, mode: null };
  const activeMode = currentSw.mode;
  const swBrightness = currentSw.brightness;
  const swWarmth = currentSw.warmth;

  const scheduleFeatureUpdate = (
    monitorIndex: number,
    feature: MonitorFeatureKey,
    value: number,
  ) => {
    // İyimser yerel güncelleme (slider takılmadan akar)
    setMonitors((prev) =>
      prev.map((m) => {
        if (m.index !== monitorIndex) return m;
        if (feature === 'brightness' && m.brightness) {
          return { ...m, brightness: { ...m.brightness, current: value } };
        }
        if (feature === 'contrast' && m.contrast) {
          return { ...m, contrast: { ...m.contrast, current: value } };
        }
        if (feature === 'sharpness' && m.sharpness) {
          return { ...m, sharpness: { ...m.sharpness, current: value } };
        }
        if (feature === 'volume' && m.volume) {
          return { ...m, volume: { ...m.volume, current: value } };
        }
        if (feature === 'colorPreset') return { ...m, colorPreset: value };
        if (feature === 'inputSource') return { ...m, inputSource: value };
        if (feature === 'powerMode') return { ...m, powerMode: value };
        return m;
      }),
    );

    setErrorMsg('');
    const key = `${monitorIndex}-${feature}`;
    if (timersRef.current[key]) {
      window.clearTimeout(timersRef.current[key]);
    }
    timersRef.current[key] = window.setTimeout(() => {
      delete timersRef.current[key];
      void setMonitorFeature(monitorIndex, feature, value)
        .then(() => setStatusMsg(t.display.appliedMsg))
        .catch((err) =>
          setErrorMsg(
            `${t.display.errorPrefix}: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
    }, 110);
  };

  const scheduleGammaUpdate = (
    monitorIndex: number,
    brightnessPct: number,
    warmthPct: number,
  ) => {
    setPerMonitor((prev) => ({
      ...prev,
      [monitorIndex]: {
        brightness: brightnessPct,
        warmth: warmthPct,
        mode: prev[monitorIndex]?.mode ?? null,
      },
    }));
    setErrorMsg('');

    if (gammaTimersRef.current[monitorIndex]) {
      window.clearTimeout(gammaTimersRef.current[monitorIndex]);
    }
    gammaTimersRef.current[monitorIndex] = window.setTimeout(() => {
      delete gammaTimersRef.current[monitorIndex];
      void setSoftwareGamma(monitorIndex, brightnessPct / 100, warmthPct / 100)
        .then(() => setStatusMsg(t.display.appliedMsg))
        .catch((err) =>
          setErrorMsg(
            `${t.display.errorPrefix}: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
    }, 80);
  };

  const handleApplyMode = async (mode: QuickMode) => {
    if (!current) return;
    setErrorMsg('');
    setStatusMsg('');

    const swB = Math.round(mode.swBrightness * 100);
    const swW = Math.round(mode.swWarmth * 100);
    setPerMonitor((prev) => ({
      ...prev,
      [current.index]: { brightness: swB, warmth: swW, mode: mode.id },
    }));

    // 1. Donanım DDC/CI ayarlarını yalnızca seçili monitöre uygula
    if (current.supported) {
      if (current.brightness) {
        scheduleFeatureUpdate(current.index, 'brightness', mode.brightness);
      }
      if (current.contrast) {
        scheduleFeatureUpdate(current.index, 'contrast', mode.contrast);
      }
      if (current.sharpness) {
        scheduleFeatureUpdate(current.index, 'sharpness', mode.sharpness);
      }
      if (current.colorPreset !== null) {
        scheduleFeatureUpdate(current.index, 'colorPreset', mode.colorPreset);
      }
    }

    // 2. Yazılımsal parlaklık ve sıcaklığı yalnızca seçili monitöre uygula
    try {
      await setSoftwareGamma(current.index, mode.swBrightness, mode.swWarmth);
      setStatusMsg(t.display.appliedMsg);
    } catch (err) {
      if (!current.supported) {
        setErrorMsg(
          `${t.display.errorPrefix}: ${err instanceof Error ? err.message : String(err)}`,
        );
      } else {
        setStatusMsg(t.display.appliedMsg);
      }
    }
  };

  const handleResetSoftware = async () => {
    if (!current) return;
    setPerMonitor((prev) => ({
      ...prev,
      [current.index]: { brightness: 100, warmth: 0, mode: 'standard' },
    }));
    setErrorMsg('');
    try {
      await setSoftwareGamma(current.index, 1.0, 0.0);
      setStatusMsg(t.display.resetMsg);
    } catch (err) {
      setErrorMsg(
        `${t.display.errorPrefix}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  const modeLabels: Record<QuickMode['id'], { label: string; desc: string }> = {
    standard: {
      label: t.display.modeStandard,
      desc: t.display.modeStandardDesc,
    },
    gaming: { label: t.display.modeGaming, desc: t.display.modeGamingDesc },
    cinema: { label: t.display.modeCinema, desc: t.display.modeCinemaDesc },
    reading: { label: t.display.modeReading, desc: t.display.modeReadingDesc },
    night: { label: t.display.modeNight, desc: t.display.modeNightDesc },
  };

  const colorPresets = [
    { value: 4, label: t.display.preset5000 },
    { value: 5, label: t.display.preset6500 },
    { value: 6, label: t.display.preset7500 },
    { value: 8, label: t.display.preset9300 },
    { value: 11, label: t.display.presetUser },
  ];

  const inputSources = [
    { value: 15, label: t.display.inputDp1 },
    { value: 16, label: t.display.inputDp2 },
    { value: 17, label: t.display.inputHdmi1 },
    { value: 18, label: t.display.inputHdmi2 },
    { value: 27, label: t.display.inputUsbC },
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white">{t.display.title}</h2>
          <p className="mt-1 text-sm text-slate-400">{t.display.subtitle}</p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadMonitors()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? t.display.scanning : t.display.refreshBtn}</span>
        </button>
      </header>

      {/* Monitör Seçici */}
      {monitors.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {monitors.map((m, idx) => (
            <button
              key={`${m.name}-${m.index}`}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                selectedIdx === idx
                  ? 'border-sky-400/35 bg-sky-500/15 text-white'
                  : 'border-white/10 bg-black/20 text-slate-400 hover:bg-white/5 hover:text-slate-200'
              }`}
            >
              <Monitor className="h-3.5 w-3.5 text-sky-400" />
              <span>{m.name}</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] ${
                  m.supported
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {m.supported ? t.display.ddcSupported : t.display.ddcUnsupported}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Hızlı Görüntü Modları */}
      <GlassCard className="space-y-4">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Sparkles className="h-4 w-4 text-sky-400" />
          <span>{t.display.modesTitle}</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          {QUICK_MODES.map((mode) => {
            const Icon = mode.icon;
            const selected = activeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => void handleApplyMode(mode)}
                className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition ${
                  selected
                    ? 'border-sky-400/35 bg-sky-500/15 text-white'
                    : 'border-white/10 bg-black/20 text-slate-300 hover:bg-white/5'
                }`}
              >
                <Icon className="h-4 w-4 text-sky-400" />
                <span className="text-xs font-semibold text-white">
                  {modeLabels[mode.id].label}
                </span>
                <span className="text-[11px] leading-snug text-slate-400">
                  {modeLabels[mode.id].desc}
                </span>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* Donanım Kontrolleri (DDC/CI) */}
      <GlassCard className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <SlidersHorizontal className="h-4 w-4 text-indigo-400" />
            <span>{t.display.hardwareTitle}</span>
          </div>
          {current && (
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                current.supported
                  ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/25 bg-amber-500/10 text-amber-300'
              }`}
            >
              {current.supported
                ? t.display.ddcSupported
                : t.display.ddcUnsupported}
            </span>
          )}
        </div>

        {loading && monitors.length === 0 ? (
          <p className="text-xs text-slate-400">{t.display.scanning}</p>
        ) : !current ? (
          <p className="text-xs text-slate-400">{t.display.noMonitors}</p>
        ) : !current.supported ? (
          <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
            {t.display.ddcUnsupportedNote}
          </div>
        ) : (
          <div className="space-y-5">
            {current.brightness && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    {t.display.brightness}
                  </span>
                  <span className="font-semibold text-white tabular-nums">
                    %{current.brightness.current}
                  </span>
                </div>
                <input
                  type="range"
                  min={current.brightness.min}
                  max={current.brightness.max}
                  value={current.brightness.current}
                  onChange={(e) =>
                    scheduleFeatureUpdate(
                      current.index,
                      'brightness',
                      Number(e.target.value),
                    )
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-sky-400"
                />
              </div>
            )}

            {current.contrast && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <Contrast className="h-3.5 w-3.5 text-sky-400" />
                    {t.display.contrast}
                  </span>
                  <span className="font-semibold text-white tabular-nums">
                    %{current.contrast.current}
                  </span>
                </div>
                <input
                  type="range"
                  min={current.contrast.min}
                  max={current.contrast.max}
                  value={current.contrast.current}
                  onChange={(e) =>
                    scheduleFeatureUpdate(
                      current.index,
                      'contrast',
                      Number(e.target.value),
                    )
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-sky-400"
                />
              </div>
            )}

            {current.sharpness && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                    {t.display.sharpness}
                  </span>
                  <span className="font-semibold text-white tabular-nums">
                    %{current.sharpness.current}
                  </span>
                </div>
                <input
                  type="range"
                  min={current.sharpness.min}
                  max={current.sharpness.max}
                  value={current.sharpness.current}
                  onChange={(e) =>
                    scheduleFeatureUpdate(
                      current.index,
                      'sharpness',
                      Number(e.target.value),
                    )
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-sky-400"
                />
              </div>
            )}

            {current.volume && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-300">
                    <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                    {t.display.volume}
                  </span>
                  <span className="font-semibold text-white tabular-nums">
                    %{current.volume.current}
                  </span>
                </div>
                <input
                  type="range"
                  min={current.volume.min}
                  max={current.volume.max}
                  value={current.volume.current}
                  onChange={(e) =>
                    scheduleFeatureUpdate(
                      current.index,
                      'volume',
                      Number(e.target.value),
                    )
                  }
                  className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-emerald-400"
                />
              </div>
            )}

            {current.colorPreset !== null && (
              <div className="space-y-2 border-t border-white/10 pt-4">
                <p className="text-xs text-slate-300">{t.display.colorPreset}</p>
                <div className="flex flex-wrap gap-2">
                  {colorPresets.map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() =>
                        scheduleFeatureUpdate(
                          current.index,
                          'colorPreset',
                          preset.value,
                        )
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        current.colorPreset === preset.value
                          ? 'border-sky-400/35 bg-sky-500/15 text-white'
                          : 'border-white/10 bg-black/20 text-slate-400 hover:bg-white/5 hover:text-slate-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {current.inputSource !== null && (
              <div className="space-y-2 border-t border-white/10 pt-4">
                <p className="text-xs text-slate-300">{t.display.inputSource}</p>
                <div className="flex flex-wrap gap-2">
                  {inputSources.map((src) => (
                    <button
                      key={src.value}
                      type="button"
                      onClick={() =>
                        scheduleFeatureUpdate(
                          current.index,
                          'inputSource',
                          src.value,
                        )
                      }
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        current.inputSource === src.value
                          ? 'border-indigo-400/35 bg-indigo-500/15 text-white'
                          : 'border-white/10 bg-black/20 text-slate-400 hover:bg-white/5 hover:text-slate-200'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {current.powerMode !== null && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                  <Power className="h-3.5 w-3.5 text-rose-400" />
                  {t.display.powerMode}
                </span>
                <div className="inline-flex rounded-xl border border-white/10 bg-black/30 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() =>
                      scheduleFeatureUpdate(current.index, 'powerMode', 1)
                    }
                    className={`rounded-lg px-3 py-1 font-medium transition ${
                      current.powerMode === 1
                        ? 'bg-white/15 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.display.powerOn}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      scheduleFeatureUpdate(current.index, 'powerMode', 4)
                    }
                    className={`rounded-lg px-3 py-1 font-medium transition ${
                      current.powerMode === 4
                        ? 'bg-white/15 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.display.powerStandby}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </GlassCard>

      {/* Yazılımsal Parlaklık & Göz Koruma (Tüm ekranlarda çalışır) */}
      <GlassCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
              <Eye className="h-4 w-4 text-emerald-400" />
              <span>{t.display.softwareTitle}</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">{t.display.softwareDesc}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleResetSoftware()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/15"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t.display.resetBtn}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">{t.display.softwareBrightness}</span>
              <span className="font-semibold text-white tabular-nums">
                %{swBrightness}
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={115}
              value={swBrightness}
              onChange={(e) =>
                current &&
                scheduleGammaUpdate(
                  current.index,
                  Number(e.target.value),
                  swWarmth,
                )
              }
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-sky-400"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">{t.display.softwareWarmth}</span>
              <span className="font-semibold text-white tabular-nums">
                %{swWarmth}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={swWarmth}
              onChange={(e) =>
                current &&
                scheduleGammaUpdate(
                  current.index,
                  swBrightness,
                  Number(e.target.value),
                )
              }
              className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/10 accent-amber-400"
            />
          </div>
        </div>
      </GlassCard>

      {(statusMsg || errorMsg) && (
        <p className={`text-xs ${errorMsg ? 'text-amber-300' : 'text-sky-300'}`}>
          {errorMsg || statusMsg}
        </p>
      )}
    </div>
  );
}
