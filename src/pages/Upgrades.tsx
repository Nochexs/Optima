import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Gpu,
  MemoryStick,
  Monitor,
  RefreshCw,
  Scale,
  Search,
  Sparkles,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import type { AppTranslations } from '../i18n/translations';
import {
  calculateRamScore,
  findCatalogMatch,
  findMonitorCatalogMatch,
  findRamCatalogMatch,
  getHardwareCatalog,
  getMonitorCatalog,
  getRamCatalog,
} from '../services/hardwareService';
import type {
  CardDensity,
  HardwareCatalogItem,
  SystemSnapshot,
} from '../types';

interface UpgradesProps {
  snapshot: SystemSnapshot;
  cardDensity?: CardDensity;
  t: AppTranslations;
}

type CompareMode = 'gpu' | 'cpu' | 'monitor' | 'ram';
type TierFilter = 'ALL' | 'entry' | 'mid' | 'high' | 'enthusiast';
type SortMode = 'score' | 'year' | 'name';
type MonitorResFilter = 'ALL' | '1080p' | '1440p' | '4K' | 'ULTRAWIDE';
type MonitorSortMode = 'hz' | 'size' | 'name';
type RamDdrFilter = 'ALL' | 'DDR4' | 'DDR5';
type RamSortMode = 'score' | 'speed' | 'capacity' | 'name';

/** Çözünürlük string'inden toplam piksel sayısını hesaplar */
function getPixelCount(res: string): number {
  const m = /^(\d+)\s*x\s*(\d+)$/i.exec(res.trim());
  if (!m) return 0;
  return Number(m[1]) * Number(m[2]);
}

/** Çözünürlük string'ini filtre kategorisine eşler */
function classifyResolution(res: string): Exclude<MonitorResFilter, 'ALL'> | 'OTHER' {
  const m = /^(\d+)\s*x\s*(\d+)$/i.exec(res.trim());
  if (!m) return 'OTHER';
  const w = Number(m[1]);
  const h = Number(m[2]);
  if (h > 0 && w / h >= 2.1) return 'ULTRAWIDE';
  if (w >= 3840 || h >= 2160) return '4K';
  if (w >= 2560 || h >= 1440) return '1440p';
  if (w >= 1920 || h >= 1080) return '1080p';
  return 'OTHER';
}

/** Mevcut donanım ile aday donanımı karşılaştırıp kesin yargı üretir */
function getUpgradeVerdict(
  currentScore: number | null,
  candidateScore: number,
  t: AppTranslations,
): { badge: string; pctText: string; strong: boolean } {
  if (currentScore === null || currentScore <= 0) {
    return {
      badge: t.upgrades.badgeSuggestion,
      pctText: `${t.upgrades.scoreLabel} ${candidateScore}`,
      strong: false,
    };
  }

  const diff = candidateScore - currentScore;
  const pct = Math.round((diff / currentScore) * 100);

  if (diff >= 20) {
    return {
      badge: t.upgrades.badgeMuchStronger,
      pctText: t.upgrades.pointsGain(diff, pct),
      strong: true,
    };
  }
  if (diff >= 10) {
    return {
      badge: t.upgrades.badgeStrongUpgrade,
      pctText: t.upgrades.pointsGain(diff, pct),
      strong: true,
    };
  }
  if (diff > 0) {
    return {
      badge: t.upgrades.badgeSlightGain,
      pctText: t.upgrades.pointsGain(diff, pct),
      strong: false,
    };
  }
  if (diff === 0) {
    return {
      badge: t.upgrades.badgeEquivalent,
      pctText: t.upgrades.pointsOnly(0),
      strong: false,
    };
  }
  return {
    badge: t.upgrades.badgeLower,
    pctText: t.upgrades.pointsLoss(diff, pct),
    strong: false,
  };
}

/** Donanım skoru bazlı darboğaz analizi, birebir GPU/CPU/Monitör karşılaştırma ve öneriler */
export function Upgrades({
  snapshot,
  cardDensity = 'comfortable',
  t,
}: UpgradesProps) {
  const isCompact = cardDensity === 'compact';
  const [compareMode, setCompareMode] = useState<CompareMode>('gpu');
  const [cpuSuggestionSeed, setCpuSuggestionSeed] = useState(0);
  const [gpuSuggestionSeed, setGpuSuggestionSeed] = useState(0);
  const [brandFilter, setBrandFilter] = useState<string>('ALL');
  const [tierFilter, setTierFilter] = useState<TierFilter>('ALL');
  const [resFilter, setResFilter] = useState<MonitorResFilter>('ALL');
  const [sortMode, setSortMode] = useState<SortMode>('score');
  const [monitorSortMode, setMonitorSortMode] = useState<MonitorSortMode>('hz');
  const [ddrFilter, setDdrFilter] = useState<RamDdrFilter>('ALL');
  const [ramSortMode, setRamSortMode] = useState<RamSortMode>('score');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedMonitorIdx, setSelectedMonitorIdx] = useState<number>(() => {
    const idx = snapshot.monitors.findIndex((m) => m.isPrimary);
    return idx >= 0 ? idx : 0;
  });

  const cpuMatch = findCatalogMatch('cpu', snapshot.cpuName);
  const gpuMatch = findCatalogMatch('gpu', snapshot.gpuName);
  const ramMatch = findRamCatalogMatch(snapshot);
  const ramScore = calculateRamScore(snapshot);
  const safeMonitorIdx =
    selectedMonitorIdx >= 0 && selectedMonitorIdx < snapshot.monitors.length
      ? selectedMonitorIdx
      : Math.max(
          0,
          snapshot.monitors.findIndex((m) => m.isPrimary),
        );
  const primaryMonitor = snapshot.monitors[safeMonitorIdx] ?? null;
  const monitorMatch = primaryMonitor
    ? findMonitorCatalogMatch(primaryMonitor.name)
    : null;

  const cpuCatalog = useMemo(() => getHardwareCatalog('cpu'), []);
  const gpuCatalog = useMemo(() => getHardwareCatalog('gpu'), []);
  const monitorCatalog = useMemo(() => getMonitorCatalog(), []);
  const ramCatalog = useMemo(() => getRamCatalog(), []);

  const [compareGpuId, setCompareGpuId] = useState<string>(
    () =>
      gpuCatalog.find((g) => g.id === 'nvidia-geforce-rtx-4090')?.id ??
      gpuCatalog[0]?.id ??
      '',
  );
  const [compareCpuId, setCompareCpuId] = useState<string>(
    () =>
      cpuCatalog.find((c) => c.id.includes('7800x3d'))?.id ??
      cpuCatalog.find((c) => c.id.includes('9800x3d'))?.id ??
      cpuCatalog.slice().sort((a, b) => b.score - a.score)[0]?.id ??
      '',
  );
  const [compareMonitorId, setCompareMonitorId] = useState<string>(
    () => monitorCatalog[0]?.id ?? '',
  );
  const [compareRamId, setCompareRamId] = useState<string>(
    () => ramCatalog.find((r) => r.id.includes('32-6000-cl30'))?.id ?? ramCatalog[0]?.id ?? '',
  );

  // CPU / GPU aktif kataloğu
  const activeHwCatalog = compareMode === 'cpu' ? cpuCatalog : gpuCatalog;
  const activeHwMatch = compareMode === 'cpu' ? cpuMatch : gpuMatch;
  const selectedHwId = compareMode === 'cpu' ? compareCpuId : compareGpuId;
  const setSelectedHwId =
    compareMode === 'cpu' ? setCompareCpuId : setCompareGpuId;

  const availableBrands = useMemo(() => {
    const source =
      compareMode === 'monitor'
        ? monitorCatalog
        : compareMode === 'ram'
          ? ramCatalog
          : activeHwCatalog;
    const set = new Set<string>();
    for (const item of source) {
      if (item.brand) set.add(item.brand);
    }
    return Array.from(set).sort();
  }, [activeHwCatalog, compareMode, monitorCatalog, ramCatalog]);

  const filteredHwCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeHwCatalog
      .filter((item) => {
        if (brandFilter !== 'ALL' && item.brand !== brandFilter) return false;
        if (tierFilter !== 'ALL' && item.tier !== tierFilter) return false;
        if (!q) return true;
        return `${item.brand} ${item.name} ${item.releaseYear}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (sortMode === 'year') return b.releaseYear - a.releaseYear || b.score - a.score;
        if (sortMode === 'name') {
          return `${a.brand} ${a.name}`.localeCompare(`${b.brand} ${b.name}`);
        }
        return b.score - a.score;
      });
  }, [activeHwCatalog, brandFilter, tierFilter, searchQuery, sortMode]);

  const filteredMonitors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return monitorCatalog
      .filter((m) => {
        if (brandFilter !== 'ALL' && m.brand !== brandFilter) return false;
        if (resFilter !== 'ALL' && classifyResolution(m.resolution) !== resFilter) {
          return false;
        }
        if (!q) return true;
        return `${m.brand} ${m.name} ${m.resolution} ${m.panel} ${m.refreshHz}hz`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (monitorSortMode === 'size') {
          return b.sizeInch - a.sizeInch || b.refreshHz - a.refreshHz;
        }
        if (monitorSortMode === 'name') {
          return `${a.brand} ${a.name}`.localeCompare(`${b.brand} ${b.name}`);
        }
        return b.refreshHz - a.refreshHz || getPixelCount(b.resolution) - getPixelCount(a.resolution);
      });
  }, [brandFilter, monitorCatalog, monitorSortMode, resFilter, searchQuery]);

  const filteredRams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ramCatalog
      .filter((r) => {
        if (brandFilter !== 'ALL' && r.brand !== brandFilter) return false;
        if (ddrFilter !== 'ALL' && r.ddrType !== ddrFilter) return false;
        if (!q) return true;
        return `${r.brand} ${r.name} ${r.ddrType} ${r.speedMhz}mhz ${r.capacityGb}gb cl${r.cl}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        if (ramSortMode === 'speed') return b.speedMhz - a.speedMhz || b.capacityGb - a.capacityGb;
        if (ramSortMode === 'capacity') return b.capacityGb - a.capacityGb || b.speedMhz - a.speedMhz;
        if (ramSortMode === 'name') {
          return `${a.brand} ${a.name}`.localeCompare(`${b.brand} ${b.name}`);
        }
        return b.score - a.score;
      });
  }, [brandFilter, ddrFilter, ramCatalog, ramSortMode, searchQuery]);

  const compareHwItem = useMemo(() => {
    const direct = filteredHwCatalog.find((item) => item.id === selectedHwId);
    if (direct) return direct;
    return filteredHwCatalog[0] ?? null;
  }, [filteredHwCatalog, selectedHwId]);

  const compareMonitor = useMemo(() => {
    const direct = filteredMonitors.find((item) => item.id === compareMonitorId);
    if (direct) return direct;
    return filteredMonitors[0] ?? null;
  }, [compareMonitorId, filteredMonitors]);

  const compareRam = useMemo(() => {
    const direct = filteredRams.find((item) => item.id === compareRamId);
    if (direct) return direct;
    return filteredRams[0] ?? null;
  }, [compareRamId, filteredRams]);

  const handleModeSwitch = (mode: CompareMode) => {
    setCompareMode(mode);
    setBrandFilter('ALL');
    setTierFilter('ALL');
    setResFilter('ALL');
    setDdrFilter('ALL');
    setSearchQuery('');
  };

  const isWorkstationOrServer = (name: string) =>
    /threadripper|xeon|epyc|quadro|ada generation|rtx a\d{4}|tesla|h100|a100|instinct|pro w\d{4}|\b(4090\s*d|5090\s*d|4080\s*d)\b/i.test(
      name,
    );

  const isMobilePart = (name: string) =>
    /\blaptop\b|\bmax-?q\b|\bmobile\b|\b\d{4}(?:hx3d|hx|hs|hk|hq|h|u|p)\b|\bg[47]\b|\brx\s*\d{4}[ms]\b|\barc\s*a\d{3}m\b|\bradeon\s*[678]\d0m\b/i.test(
      name,
    );

  const getCpuClass = (name: string): number | null => {
    const m = name.match(/\b(?:ryzen(?:\s+ai)?|core(?:\s+ultra)?)\s+i?([3579])\b/i);
    return m ? Number(m[1]) : null;
  };

  const getBaseGpuKey = (name: string): string => {
    const m = name.match(
      /\b((?:rtx|gtx)\s*\d{4}(?:\s*ti)?(?:\s*super)?|rx\s*\d{4}(?:\s*xt|\s*xtx|\s*gre)?|arc\s*[ab]\d{3})\b/i,
    );
    return m ? m[1].toLowerCase().replace(/\s+/g, ' ').trim() : name.toLowerCase();
  };

  const systemIsLaptop =
    isMobilePart(snapshot.cpuName) || isMobilePart(snapshot.gpuName);

  const pickSmartSuggestions = (
    kind: 'cpu' | 'gpu',
    catalog: HardwareCatalogItem[],
    current: HardwareCatalogItem | null,
    partnerScore: number | null,
    seed: number,
  ): HardwareCatalogItem[] => {
    let pool = catalog.filter(
      (item) =>
        !isWorkstationOrServer(item.name) &&
        (systemIsLaptop ? true : !isMobilePart(item.name)),
    );

    // GPU önerilerinde aynı çip için AIB (ASUS Dual, MSI Ventus vb.) tekrarlarını temizle; referans adı tercih et
    if (kind === 'gpu') {
      const dedup = new Map<string, HardwareCatalogItem>();
      for (const item of pool) {
        const key = getBaseGpuKey(item.name);
        const existing = dedup.get(key);
        if (!existing || item.name.length < existing.name.length) {
          dedup.set(key, item);
        }
      }
      pool = Array.from(dedup.values());
    }

    if (pool.length < 6) {
      pool = catalog.filter((item) => !isWorkstationOrServer(item.name));
    }

    // Mevcut donanım eşleşmediyse farklı sınıflardan (Orta / Üst / Amiral) 3 dengeli öneri sun
    if (!current) {
      const sorted = [...pool].sort((a, b) => a.score - b.score);
      if (sorted.length <= 3) return sorted.reverse();
      return [
        sorted[Math.floor(sorted.length * 0.55)],
        sorted[Math.floor(sorted.length * 0.78)],
        sorted[Math.floor(sorted.length * 0.94)],
      ];
    }

    const currentCpuClass = kind === 'cpu' ? getCpuClass(current.name) : null;
    let stronger = pool.filter((item) => {
      if (item.id === current.id || item.score < current.score + 6) return false;
      if (kind === 'gpu' && getBaseGpuKey(item.name) === getBaseGpuKey(current.name)) {
        return false;
      }
      return true;
    });

    // CPU'da mantıklı sınıf adımı: ör. Ryzen 5 -> en fazla Ryzen 7 (Ryzen 9 önerme), Core i5 -> en fazla Core i7
    if (kind === 'cpu' && currentCpuClass !== null && currentCpuClass < 9) {
      const maxClass = currentCpuClass === 3 ? 5 : currentCpuClass === 5 ? 7 : 9;
      const classScoped = stronger.filter((item) => {
        const cls = getCpuClass(item.name);
        return cls === null || cls <= maxClass;
      });
      if (classScoped.length >= 2) {
        stronger = classScoped;
      }
    }

    if (stronger.length === 0) return [];

    // Aynı marka ve daha güncel mimariye hafif öncelik vererek kademeli yükseltme puanı hesapla
    const rankForTarget = (targetScore: number, candidates: HardwareCatalogItem[]) =>
      [...candidates].sort((a, b) => {
        const distA = Math.abs(a.score - targetScore);
        const distB = Math.abs(b.score - targetScore);
        const brandBonusA =
          a.brand.toLowerCase() === current.brand.toLowerCase() ? -2.0 : 0;
        const brandBonusB =
          b.brand.toLowerCase() === current.brand.toLowerCase() ? -2.0 : 0;
        const yearBonusA = a.releaseYear >= 2024 ? -1.0 : a.releaseYear >= 2023 ? -0.4 : 0;
        const yearBonusB = b.releaseYear >= 2024 ? -1.0 : b.releaseYear >= 2023 ? -0.4 : 0;
        return distA + brandBonusA + yearBonusA - (distB + brandBonusB + yearBonusB);
      });

    // Karşı bileşen mevcutsa dengeyi gözeten 3 gerçekçi hedef skor belirle (Dengeli -> Güçlü -> Üst)
    const idealBase =
      partnerScore !== null
        ? Math.max(current.score + 8, Math.min(partnerScore + 8, current.score + 16))
        : current.score + 10;

    const targets = [
      Math.min(100, idealBase),
      Math.min(100, idealBase + 7),
      Math.min(100, idealBase + 16),
    ];

    const chosen: HardwareCatalogItem[] = [];
    for (let ti = 0; ti < targets.length; ti++) {
      const target = targets[ti];
      const remaining = stronger.filter(
        (item) => !chosen.some((c) => c.id === item.id),
      );
      if (remaining.length === 0) break;
      const ranked = rankForTarget(target, remaining);
      // Her yenilemede aynı basamaktaki en uygun adaylar arasında dengeli dönüşüm yap
      const windowSize = Math.min(ranked.length, 6);
      const pickIdx = (seed + ti) % windowSize;
      const best = ranked[pickIdx] ?? ranked[0];
      if (best) chosen.push(best);
    }

    // Sonuçları skor sırasına (küçükten büyüğe mantıklı yükseltme basamağı) göre göster
    return chosen.sort((a, b) => a.score - b.score);
  };

  const cpuSuggestions = pickSmartSuggestions(
    'cpu',
    cpuCatalog,
    cpuMatch,
    gpuMatch?.score ?? null,
    cpuSuggestionSeed,
  );

  const gpuSuggestions = pickSmartSuggestions(
    'gpu',
    gpuCatalog,
    gpuMatch,
    cpuMatch?.score ?? null,
    gpuSuggestionSeed,
  );

  let bottleneckTitle: string = t.upgrades.waitingMatch;
  let bottleneckDesc: string = t.upgrades.waitingMatchDesc;
  let bottleneckTone: 'amber' | 'sky' | 'emerald' | 'slate' = 'slate';
  let scoreGap: number | null = null;

  if (cpuMatch && gpuMatch) {
    const diff = cpuMatch.score - gpuMatch.score;
    scoreGap = Math.abs(diff);
    if (diff >= 15) {
      bottleneckTitle = t.upgrades.gpuBottleneck;
      bottleneckDesc = t.upgrades.gpuBottleneckDesc(cpuMatch.score, gpuMatch.score);
      bottleneckTone = 'amber';
    } else if (diff <= -15) {
      bottleneckTitle = t.upgrades.cpuBottleneck;
      bottleneckDesc = t.upgrades.cpuBottleneckDesc(cpuMatch.score, gpuMatch.score);
      bottleneckTone = 'sky';
    } else {
      bottleneckTitle = t.upgrades.balanced;
      bottleneckDesc = t.upgrades.balancedDesc(cpuMatch.score, gpuMatch.score);
      bottleneckTone = 'emerald';
    }
  }

  const toneBadgeClasses: Record<typeof bottleneckTone, string> = {
    amber: 'border-amber-400/25 bg-amber-500/10 text-amber-300',
    sky: 'border-sky-400/25 bg-sky-500/10 text-sky-300',
    emerald: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300',
    slate: 'border-white/10 bg-white/5 text-slate-300',
  };

  const needsRamUpgrade = snapshot.ramTotalGb > 0 && snapshot.ramTotalGb < 16;

  const renderSuggestionList = (
    items: HardwareCatalogItem[],
    currentScore: number | null,
    accentClass: string,
  ) =>
    items.map((item) => {
      const verdict = getUpgradeVerdict(currentScore, item.score, t);
      return (
        <div
          key={item.id}
          className={`rounded-xl border border-white/10 bg-black/20 text-xs transition hover:border-white/20 ${
            isCompact ? 'px-3 py-2' : 'px-3.5 py-3'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-medium text-white">
                {item.brand} {item.name}
              </p>
              <p className="mt-0.5 text-slate-400 tabular-nums">
                {item.releaseYear} · {t.upgrades.scoreLabel} {item.score}/100
              </p>
            </div>
            <span
              className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                verdict.strong
                  ? 'border-emerald-400/30 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-white/5 text-slate-300'
              }`}
            >
              <ArrowUpRight className="h-3 w-3" />
              {verdict.badge}
            </span>
          </div>
          <p className={`mt-1.5 text-[11px] font-medium tabular-nums ${accentClass}`}>
            {verdict.pctText}
          </p>
        </div>
      );
    });

  // Aktif GPU/CPU karşılaştırma farkı
  const isHwCompare = compareMode === 'gpu' || compareMode === 'cpu';
  const compareDiff =
    isHwCompare && compareHwItem && activeHwMatch
      ? compareHwItem.score - activeHwMatch.score
      : null;
  const comparePct =
    compareDiff !== null && activeHwMatch && activeHwMatch.score > 0
      ? Math.round((compareDiff / activeHwMatch.score) * 100)
      : null;

  const directVerdict =
    isHwCompare &&
    compareHwItem &&
    activeHwMatch &&
    compareDiff !== null
      ? compareMode === 'gpu'
        ? compareDiff > 0
          ? t.upgrades.verdictBetter(
              `${compareHwItem.brand} ${compareHwItem.name}`,
              activeHwMatch.name,
              compareDiff,
              comparePct ?? 0,
            )
          : compareDiff < 0
            ? t.upgrades.verdictLower(
                activeHwMatch.name,
                `${compareHwItem.brand} ${compareHwItem.name}`,
                Math.abs(compareDiff),
              )
            : t.upgrades.verdictEqual(
                `${compareHwItem.brand} ${compareHwItem.name}`,
                activeHwMatch.name,
              )
        : compareDiff > 0
          ? t.upgrades.verdictCpuBetter(
              `${compareHwItem.brand} ${compareHwItem.name}`,
              activeHwMatch.name,
              compareDiff,
              comparePct ?? 0,
            )
          : compareDiff < 0
            ? t.upgrades.verdictCpuLower(
                activeHwMatch.name,
                `${compareHwItem.brand} ${compareHwItem.name}`,
                Math.abs(compareDiff),
              )
            : t.upgrades.verdictCpuEqual(
                `${compareHwItem.brand} ${compareHwItem.name}`,
                activeHwMatch.name,
              )
      : null;

  const verdictColorClass =
    compareDiff === null
      ? 'text-slate-300 border-white/10 bg-black/20'
      : compareDiff > 0
        ? 'text-emerald-300 border-emerald-400/20 bg-emerald-500/5'
        : compareDiff < 0
          ? 'text-amber-300 border-amber-400/20 bg-amber-500/5'
          : 'text-slate-200 border-white/10 bg-white/5';

  // Monitör karşılaştırma sonucu
  const monitorHzDiff =
    primaryMonitor && compareMonitor
      ? compareMonitor.refreshHz - primaryMonitor.refreshHz
      : null;
  const monitorResDiff =
    primaryMonitor && compareMonitor
      ? getPixelCount(compareMonitor.resolution) -
        getPixelCount(primaryMonitor.resolution)
      : 0;

  return (
    <div className={isCompact ? 'space-y-4' : 'space-y-6'}>
      <header>
        <h2 className="text-2xl font-semibold text-white">{t.upgrades.title}</h2>
        <p className="mt-1 text-sm text-slate-400">{t.upgrades.subtitle}</p>
      </header>

      {/* 1. Modern Darboğaz Analizi & Denge Çubuğu */}
      <GlassCard>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
              <Scale className="h-4 w-4 text-sky-400" />
              <span>{t.upgrades.bottleneckTitle}</span>
            </div>
            <p className="pt-1 text-lg font-semibold text-white">{bottleneckTitle}</p>
          </div>

          <div className="flex items-center gap-2">
            {scoreGap !== null && (
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-300 tabular-nums">
                {t.upgrades.balanceGapLabel(scoreGap)}
              </span>
            )}
            <span
              className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${toneBadgeClasses[bottleneckTone]}`}
            >
              {bottleneckTitle}
            </span>
          </div>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-300">{bottleneckDesc}</p>

        {cpuMatch && gpuMatch && (
          <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-black/25 p-3.5 sm:grid-cols-2">
            <div className="space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Cpu className="h-3.5 w-3.5 text-sky-400" />
                  {t.upgrades.balanceCpuLabel}
                </span>
                <span className="font-semibold text-white">{cpuMatch.score}/100</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-sky-400 transition-all duration-500"
                  style={{ width: `${Math.min(100, cpuMatch.score)}%` }}
                />
              </div>
              <p className="truncate text-[11px] text-slate-400">{cpuMatch.name}</p>
            </div>

            <div className="space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  <Gpu className="h-3.5 w-3.5 text-indigo-400" />
                  {t.upgrades.balanceGpuLabel}
                </span>
                <span className="font-semibold text-white">{gpuMatch.score}/100</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-indigo-400 transition-all duration-500"
                  style={{ width: `${Math.min(100, gpuMatch.score)}%` }}
                />
              </div>
              <p className="truncate text-[11px] text-slate-400">{gpuMatch.name}</p>
            </div>
          </div>
        )}

        {needsRamUpgrade && (
          <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-200">
            {t.upgrades.lowRamWarning(snapshot.ramTotalGb.toFixed(0))}
          </div>
        )}
      </GlassCard>

      {/* 2. Birebir GPU / CPU / Monitör Karşılaştırma & Gelişmiş Filtreler */}
      <GlassCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs uppercase tracking-wider text-slate-400">
            {t.upgrades.directCompare}
          </p>

          {/* GPU / CPU / Monitör Sekme Seçici */}
          <div className="inline-flex rounded-xl border border-white/10 bg-black/35 p-1 text-xs">
            <button
              type="button"
              onClick={() => handleModeSwitch('gpu')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                compareMode === 'gpu'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Gpu className="h-3.5 w-3.5" />
              {t.upgrades.compareGpuTab}
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('cpu')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                compareMode === 'cpu'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              {t.upgrades.compareCpuTab}
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('monitor')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                compareMode === 'monitor'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              {t.upgrades.compareMonitorTab}
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('ram')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                compareMode === 'ram'
                  ? 'bg-white/15 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MemoryStick className="h-3.5 w-3.5" />
              {t.upgrades.compareRamTab}
            </button>
          </div>
        </div>

        {/* Filtre & Arama & Sıralama Çubuğu */}
        <div className="space-y-2.5">
          {/* Satır 1: Marka hapları */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setBrandFilter('ALL')}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                brandFilter === 'ALL'
                  ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                  : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
              }`}
            >
              {t.upgrades.compareAllBrands}
            </button>
            {availableBrands.map((brand) => (
              <button
                key={brand}
                type="button"
                onClick={() => setBrandFilter(brand)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                  brandFilter === brand
                    ? 'border-sky-400/40 bg-sky-500/15 text-sky-200'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:text-white'
                }`}
              >
                {brand}
              </button>
            ))}
          </div>

          {/* Satır 2: Arama + Sınıf/Çözünürlük Filtresi + Sıralama + Hedef Seçimi */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-12">
            <div className="relative lg:col-span-3">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.upgrades.compareSearchPlaceholder}
                className="w-full rounded-lg border border-white/10 bg-[#0b0d10] py-1.5 pl-8 pr-2.5 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-sky-400/40"
              />
            </div>

            {compareMode === 'monitor' ? (
              <>
                <select
                  value={resFilter}
                  onChange={(e) =>
                    setResFilter(e.target.value as MonitorResFilter)
                  }
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-2"
                >
                  <option value="ALL">{t.upgrades.filterResAll}</option>
                  <option value="1080p">1080p</option>
                  <option value="1440p">1440p</option>
                  <option value="4K">4K</option>
                  <option value="ULTRAWIDE">{t.upgrades.filterResUltrawide}</option>
                </select>

                <select
                  value={monitorSortMode}
                  onChange={(e) =>
                    setMonitorSortMode(e.target.value as MonitorSortMode)
                  }
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-3"
                >
                  <option value="hz">{t.upgrades.sortHz}</option>
                  <option value="size">{t.upgrades.sortSize}</option>
                  <option value="name">{t.upgrades.sortName}</option>
                </select>

                <select
                  value={compareMonitor?.id ?? ''}
                  onChange={(e) => setCompareMonitorId(e.target.value)}
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-4"
                >
                  {filteredMonitors.length === 0 ? (
                    <option value="">{t.upgrades.compareNoResults}</option>
                  ) : (
                    filteredMonitors.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.brand} {m.name} ({m.resolution} · {m.refreshHz}Hz)
                      </option>
                    ))
                  )}
                </select>
              </>
            ) : compareMode === 'ram' ? (
              <>
                <select
                  value={ddrFilter}
                  onChange={(e) => setDdrFilter(e.target.value as RamDdrFilter)}
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-2"
                >
                  <option value="ALL">{t.upgrades.filterDdrAll}</option>
                  <option value="DDR5">DDR5</option>
                  <option value="DDR4">DDR4</option>
                </select>

                <select
                  value={ramSortMode}
                  onChange={(e) => setRamSortMode(e.target.value as RamSortMode)}
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-3"
                >
                  <option value="score">{t.upgrades.sortScore}</option>
                  <option value="speed">{t.upgrades.sortSpeed}</option>
                  <option value="capacity">{t.upgrades.sortCapacity}</option>
                  <option value="name">{t.upgrades.sortName}</option>
                </select>

                    <select
                      value={compareRam?.id ?? ''}
                      onChange={(e) => setCompareRamId(e.target.value)}
                      className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-4"
                    >
                      {filteredRams.length === 0 ? (
                        <option value="">{t.upgrades.compareNoResults}</option>
                      ) : (
                        filteredRams.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.brand} {r.name} ({r.score}/100)
                          </option>
                        ))
                      )}
                    </select>
              </>
            ) : (
              <>
                <select
                  value={tierFilter}
                  onChange={(e) => setTierFilter(e.target.value as TierFilter)}
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-2"
                >
                  <option value="ALL">{t.upgrades.filterTierAll}</option>
                  <option value="entry">{t.upgrades.tierEntry}</option>
                  <option value="mid">{t.upgrades.tierMid}</option>
                  <option value="high">{t.upgrades.tierHigh}</option>
                  <option value="enthusiast">{t.upgrades.tierEnthusiast}</option>
                </select>

                <select
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-3"
                >
                  <option value="score">{t.upgrades.sortScore}</option>
                  <option value="year">{t.upgrades.sortYear}</option>
                  <option value="name">{t.upgrades.sortName}</option>
                </select>

                <select
                  value={compareHwItem?.id ?? ''}
                  onChange={(e) => setSelectedHwId(e.target.value)}
                  className="rounded-lg border border-white/10 bg-[#0b0d10] px-2.5 py-1.5 text-xs text-slate-100 outline-none transition focus:border-sky-400/40 lg:col-span-4"
                >
                  {filteredHwCatalog.length === 0 ? (
                    <option value="">{t.upgrades.compareNoResults}</option>
                  ) : (
                    filteredHwCatalog.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.brand} {item.name} ({item.score}/100)
                      </option>
                    ))
                  )}
                </select>
              </>
            )}
          </div>
        </div>

        {/* Karşılaştırma Sonuç Alanı */}
        {compareMode === 'monitor' ? (
          compareMonitor ? (
            <div className="space-y-3 rounded-xl border border-white/10 bg-black/25 p-4 text-xs">
              {!primaryMonitor ? (
                <p className="text-slate-400">{t.upgrades.monitorNoDetected}</p>
              ) : (
                <>
                  {snapshot.monitors.length > 1 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                      <span className="text-[11px] text-slate-400">
                        {t.upgrades.monitorSelectCurrent}
                      </span>
                      <select
                        value={safeMonitorIdx}
                        onChange={(e) =>
                          setSelectedMonitorIdx(Number(e.target.value))
                        }
                        className="rounded-md border border-white/10 bg-[#0b0d10] px-2.5 py-1 text-xs text-slate-100 outline-none transition focus:border-sky-400/40"
                      >
                        {snapshot.monitors.map((mon, idx) => (
                          <option key={`${mon.name}-${idx}`} value={idx}>
                            {mon.name} ({mon.resolution} · {mon.refreshHz}Hz
                            {mon.isPrimary ? ` · ${t.dashboard.primaryDisplay}` : ''})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-3">
                      <p className="text-[11px] uppercase tracking-wider text-slate-400">
                        {t.upgrades.monitorCurrentLabel}
                      </p>
                      <p className="truncate text-sm font-semibold text-white">
                        {primaryMonitor.name}
                      </p>
                      <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                        <div>
                          <span className="text-[10px] text-slate-500">
                            {t.upgrades.monitorSpecResolution}
                          </span>
                          <p className="font-medium text-slate-200">
                            {primaryMonitor.resolution}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500">
                            {t.upgrades.monitorSpecHz}
                          </span>
                          <p className="font-medium text-slate-200">
                            {primaryMonitor.refreshHz} Hz
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500">
                            {t.upgrades.monitorSpecPanel}
                          </span>
                          <p
                            className={`font-medium ${
                              monitorMatch?.panel ? 'text-slate-200' : 'text-slate-500'
                            }`}
                            title={
                              monitorMatch?.panel
                                ? undefined
                                : t.upgrades.monitorPanelUnknownTitle
                            }
                          >
                            {monitorMatch?.panel ?? t.upgrades.monitorPanelUnknown}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-500">
                            {t.upgrades.monitorSpecSize}
                          </span>
                          <p className="font-medium text-slate-200">
                            {primaryMonitor.sizeInch !== null
                              ? `${primaryMonitor.sizeInch}"`
                              : monitorMatch
                                ? `${monitorMatch.sizeInch}"`
                                : '—'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 rounded-xl border border-sky-400/20 bg-sky-500/5 p-3">
                      <p className="text-[11px] uppercase tracking-wider text-sky-300">
                        {t.upgrades.monitorTargetLabel}
                      </p>
                      <p className="truncate text-sm font-semibold text-white">
                        {compareMonitor.brand} {compareMonitor.name}
                      </p>
                      <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                        <div>
                          <span className="text-[10px] text-slate-400">
                            {t.upgrades.monitorSpecResolution}
                          </span>
                          <p className="font-medium text-white">
                            {compareMonitor.resolution}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400">
                            {t.upgrades.monitorSpecHz}
                          </span>
                          <p className="font-medium text-sky-300">
                            {compareMonitor.refreshHz} Hz
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400">
                            {t.upgrades.monitorSpecPanel}
                          </span>
                          <p className="font-medium text-white">
                            {compareMonitor.panel}
                          </p>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400">
                            {t.upgrades.monitorSpecSize}
                          </span>
                          <p className="font-medium text-white">
                            {compareMonitor.sizeInch}"
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {!monitorMatch && (
                    <p className="text-[11px] text-slate-500">
                      {t.upgrades.monitorUnmatchedHint}
                    </p>
                  )}

                  {monitorHzDiff !== null && (
                    <div
                      className={`rounded-lg border px-3 py-2 font-medium ${
                        monitorHzDiff > 0 || monitorResDiff > 0
                          ? 'border-emerald-400/20 bg-emerald-500/5 text-emerald-300'
                          : monitorHzDiff < 0 && monitorResDiff <= 0
                            ? 'border-amber-400/20 bg-amber-500/5 text-amber-300'
                            : 'border-white/10 bg-white/5 text-slate-200'
                      }`}
                    >
                      {t.upgrades.verdictLabel}:{' '}
                      {monitorHzDiff > 0
                        ? t.upgrades.monitorVerdictFaster(
                            `${compareMonitor.brand} ${compareMonitor.name}`,
                            monitorHzDiff,
                          )
                        : monitorHzDiff < 0
                          ? t.upgrades.monitorVerdictSlower(
                              `${compareMonitor.brand} ${compareMonitor.name}`,
                              Math.abs(monitorHzDiff),
                            )
                          : t.upgrades.monitorVerdictSameHz(
                              `${compareMonitor.brand} ${compareMonitor.name}`,
                            )}{' '}
                      {monitorResDiff > 0
                        ? t.upgrades.monitorResHigher
                        : monitorResDiff < 0
                          ? t.upgrades.monitorResLower
                          : t.upgrades.monitorResSame}
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <p className="rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-slate-400">
              {t.upgrades.compareNoResults}
            </p>
          )
        ) : compareMode === 'ram' ? (
          compareRam ? (
            <div className="space-y-3 rounded-xl border border-white/10 bg-black/25 p-4 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-2 rounded-xl border border-white/10 bg-black/25 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-slate-400">
                    {t.upgrades.ramCurrentLabel}
                  </p>
                  <p className="truncate text-sm font-semibold text-white">
                    {snapshot.ramDetails
                      ? [snapshot.ramDetails.brand, snapshot.ramDetails.model]
                          .filter(Boolean)
                          .join(' ') || `${Math.round(snapshot.ramTotalGb)} GB RAM`
                      : `${Math.round(snapshot.ramTotalGb)} GB RAM`}
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                    <div>
                      <span className="text-[10px] text-slate-500">
                        {t.upgrades.ramSpecCapacity}
                      </span>
                      <p className="font-medium text-slate-200">
                        {Math.round(snapshot.ramTotalGb)} GB
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500">
                        {t.upgrades.ramSpecDdr}
                      </span>
                      <p className="font-medium text-slate-200">
                        {snapshot.ramDetails?.ddrType ?? '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500">
                        {t.upgrades.ramSpecSpeed}
                      </span>
                      <p className="font-medium text-slate-200">
                        {snapshot.ramDetails?.speedMhz
                          ? `${snapshot.ramDetails.speedMhz} MHz`
                          : '—'}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500">
                        {t.upgrades.ramSpecCl}
                      </span>
                      <p
                        className={`font-medium ${
                          ramMatch ? 'text-slate-200' : 'text-slate-500'
                        }`}
                        title={ramMatch ? undefined : t.upgrades.ramClUnknownTitle}
                      >
                        {ramMatch ? `CL${ramMatch.cl}` : t.upgrades.ramClUnknown}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-3">
                  <p className="text-[11px] uppercase tracking-wider text-emerald-300">
                    {t.upgrades.ramTargetLabel}
                  </p>
                  <p className="truncate text-sm font-semibold text-white">
                    {compareRam.brand} {compareRam.name}
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
                    <div>
                      <span className="text-[10px] text-slate-400">
                        {t.upgrades.ramSpecCapacity}
                      </span>
                      <p className="font-medium text-white">
                        {compareRam.capacityGb} GB
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400">
                        {t.upgrades.ramSpecDdr}
                      </span>
                      <p className="font-medium text-emerald-300">
                        {compareRam.ddrType}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400">
                        {t.upgrades.ramSpecSpeed}
                      </span>
                      <p className="font-medium text-emerald-300">
                        {compareRam.speedMhz} MHz
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400">
                        {t.upgrades.ramSpecCl}
                      </span>
                      <p className="font-medium text-white">CL{compareRam.cl}</p>
                    </div>
                  </div>
                </div>
              </div>

              {ramScore !== null && (
                <div className="space-y-2 border-t border-white/10 pt-3 tabular-nums">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">
                        {t.upgrades.currentLabel} · {t.upgrades.scoreLabel}
                      </span>
                      <span className="font-semibold text-white">{ramScore}/100</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-slate-400 transition-all duration-500"
                        style={{ width: `${Math.min(100, ramScore)}%` }}
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">
                        {t.upgrades.targetLabel} · {t.upgrades.scoreLabel}
                      </span>
                      <span className="font-semibold text-emerald-300">
                        {compareRam.score}/100
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                        style={{ width: `${Math.min(100, compareRam.score)}%` }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {(() => {
                const curSpeed = snapshot.ramDetails?.speedMhz ?? 0;
                const diffSpeed = curSpeed > 0 ? compareRam.speedMhz - curSpeed : 0;
                const diffCap = Math.round(
                  compareRam.capacityGb - Math.round(snapshot.ramTotalGb),
                );
                const curDdr = snapshot.ramDetails?.ddrType;
                const mismatchDdr = curDdr && curDdr !== compareRam.ddrType;
                return (
                  <div
                    className={`rounded-lg border px-3 py-2 font-medium ${
                      mismatchDdr
                        ? 'border-amber-400/20 bg-amber-500/5 text-amber-300'
                        : diffSpeed > 0 || diffCap > 0
                          ? 'border-emerald-400/20 bg-emerald-500/5 text-emerald-300'
                          : 'border-white/10 bg-white/5 text-slate-200'
                    }`}
                  >
                    {t.upgrades.verdictLabel}:{' '}
                    {curSpeed > 0 && diffSpeed > 0
                      ? `${t.upgrades.ramVerdictFaster(`${compareRam.brand} ${compareRam.name}`, diffSpeed)} `
                      : ''}
                    {t.upgrades.ramVerdictCap(diffCap)}
                    {mismatchDdr
                      ? ` ${t.upgrades.ramDdrNote(compareRam.ddrType, curDdr)}`
                      : ''}
                  </div>
                );
              })()}
            </div>
          ) : (
            <p className="rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-slate-400">
              {t.upgrades.compareNoResults}
            </p>
          )
        ) : activeHwMatch && compareHwItem && directVerdict && compareDiff !== null ? (
          <div className="space-y-3 rounded-xl border border-white/10 bg-black/25 p-4 text-xs">
            <div className="space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-slate-300">
                  {t.upgrades.currentLabel}:{' '}
                  <span className="font-medium text-white">
                    {activeHwMatch.brand} {activeHwMatch.name}
                  </span>
                </span>
                <span className="shrink-0 font-semibold text-white">
                  {activeHwMatch.score}/100
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-slate-400 transition-all duration-500"
                  style={{ width: `${Math.min(100, activeHwMatch.score)}%` }}
                />
              </div>
            </div>

            <div className="space-y-1.5 tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-slate-300">
                  {t.upgrades.targetLabel}:{' '}
                  <span className="font-medium text-sky-200">
                    {compareHwItem.brand} {compareHwItem.name}
                  </span>
                  <span className="ml-1.5 text-[11px] text-slate-500">
                    ({compareHwItem.releaseYear})
                  </span>
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      compareDiff > 0
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : compareDiff < 0
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {compareDiff > 0
                      ? `+${compareDiff} (~+%${comparePct ?? 0})`
                      : compareDiff < 0
                        ? `${compareDiff} (%${comparePct ?? 0})`
                        : '0'}
                  </span>
                  <span className="font-semibold text-sky-300">
                    {compareHwItem.score}/100
                  </span>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    compareMode === 'cpu' ? 'bg-sky-400' : 'bg-indigo-400'
                  }`}
                  style={{ width: `${Math.min(100, compareHwItem.score)}%` }}
                />
              </div>
            </div>

            <div
              className={`rounded-lg border px-3 py-2 font-medium ${verdictColorClass}`}
            >
              {t.upgrades.verdictLabel}: {directVerdict}
            </div>
          </div>
        ) : (
          <p className="rounded-xl border border-white/10 bg-black/20 p-3 text-xs text-slate-400">
            {t.upgrades.compareNoResults}
          </p>
        )}
      </GlassCard>

      {/* 3. Mevcut Donanım Kartları */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <GlassCard>
          <p className="text-xs uppercase tracking-wider text-slate-400">
            {t.upgrades.currentCpu}
          </p>
          <p className="mt-2 text-sm font-medium text-white">{snapshot.cpuName}</p>
          {cpuMatch ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-emerald-300 tabular-nums">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t.upgrades.scoreLabel}: {cpuMatch.score} / 100 ·{' '}
              {cpuMatch.tier === 'entry'
                ? t.upgrades.tierEntry
                : cpuMatch.tier === 'mid'
                  ? t.upgrades.tierMid
                  : cpuMatch.tier === 'high'
                    ? t.upgrades.tierHigh
                    : t.upgrades.tierEnthusiast}
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-500">{t.dashboard.unmatched}</p>
          )}
        </GlassCard>

        <GlassCard>
          <p className="text-xs uppercase tracking-wider text-slate-400">
            {t.upgrades.currentGpu}
          </p>
          <p className="mt-2 text-sm font-medium text-white">{snapshot.gpuName}</p>
          {gpuMatch ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-emerald-300 tabular-nums">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t.upgrades.scoreLabel}: {gpuMatch.score} / 100 ·{' '}
              {gpuMatch.tier === 'entry'
                ? t.upgrades.tierEntry
                : gpuMatch.tier === 'mid'
                  ? t.upgrades.tierMid
                  : gpuMatch.tier === 'high'
                    ? t.upgrades.tierHigh
                    : t.upgrades.tierEnthusiast}
            </p>
          ) : (
            <p className="mt-2 text-xs text-slate-500">{t.dashboard.unmatched}</p>
          )}
        </GlassCard>
      </div>

      {/* 4. Önerilen Yükseltmeler */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <GlassCard>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
              <Sparkles className="h-4 w-4 text-sky-400" /> {t.upgrades.suggestedCpus}
            </div>
            {cpuSuggestions.length > 0 && (
              <button
                type="button"
                onClick={() => setCpuSuggestionSeed((s) => s + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <RefreshCw className="h-3 w-3" />
                {t.upgrades.refreshSuggestions}
              </button>
            )}
          </div>
          {cpuSuggestions.length === 0 ? (
            <p className="text-xs text-slate-400">{t.upgrades.cpuTopTier}</p>
          ) : (
            <div className={isCompact ? 'space-y-2' : 'space-y-2.5'}>
              {renderSuggestionList(
                cpuSuggestions,
                cpuMatch?.score ?? null,
                'text-sky-300',
              )}
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
              <Sparkles className="h-4 w-4 text-indigo-400" /> {t.upgrades.suggestedGpus}
            </div>
            {gpuSuggestions.length > 0 && (
              <button
                type="button"
                onClick={() => setGpuSuggestionSeed((s) => s + 1)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <RefreshCw className="h-3 w-3" />
                {t.upgrades.refreshSuggestions}
              </button>
            )}
          </div>
          {gpuSuggestions.length === 0 ? (
            <p className="text-xs text-slate-400">{t.upgrades.gpuTopTier}</p>
          ) : (
            <div className={isCompact ? 'space-y-2' : 'space-y-2.5'}>
              {renderSuggestionList(
                gpuSuggestions,
                gpuMatch?.score ?? null,
                'text-indigo-300',
              )}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
