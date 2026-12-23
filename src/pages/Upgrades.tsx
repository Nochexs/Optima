import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Scale, Sparkles } from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import {
  findCatalogMatch,
  getHardwareCatalog,
  reportMissingHardware,
} from '../services/hardwareService';
import type { HardwareCatalogItem, HardwareType, SystemSnapshot } from '../types';

interface UpgradesProps {
  snapshot: SystemSnapshot;
}

/** Mevcut donanım ile aday donanımı karşılaştırıp kesin yargı üretir */
function getUpgradeVerdict(
  currentScore: number | null,
  candidateScore: number,
): { badge: string; pctText: string; strong: boolean } {
  if (currentScore === null || currentScore <= 0) {
    return { badge: 'Öneri', pctText: `Skor ${candidateScore}`, strong: false };
  }

  const diff = candidateScore - currentScore;
  const pct = Math.round((diff / currentScore) * 100);

  if (diff >= 20) {
    return {
      badge: 'Kesinlikle Daha Güçlü',
      pctText: `+${diff} puan (~%${pct} artış)`,
      strong: true,
    };
  }
  if (diff >= 10) {
    return {
      badge: 'Belirgin Yükseltme',
      pctText: `+${diff} puan (~%${pct} artış)`,
      strong: true,
    };
  }
  if (diff > 0) {
    return {
      badge: 'Hafif Artış',
      pctText: `+${diff} puan (~%${pct})`,
      strong: false,
    };
  }
  if (diff === 0) {
    return { badge: 'Eşdeğer Performans', pctText: '0 puan', strong: false };
  }
  return {
    badge: 'Daha Düşük',
    pctText: `${diff} puan (%${pct})`,
    strong: false,
  };
}

/** Donanım skoru bazlı darboğaz analizi, birebir karşılaştırma ve yükseltme önerileri */
export function Upgrades({ snapshot }: UpgradesProps) {
  const [reportStatus, setReportStatus] = useState<string>('');
  const cpuMatch = findCatalogMatch('cpu', snapshot.cpuName);
  const gpuMatch = findCatalogMatch('gpu', snapshot.gpuName);

  const cpuCatalog = getHardwareCatalog('cpu');
  const gpuCatalog = getHardwareCatalog('gpu');

  // Kullanıcıya birebir kıyaslama imkanı için başlangıçta en üst GPU / CPU'yu seç
  const [compareGpuId, setCompareGpuId] = useState<string>(
    () => gpuCatalog.find((g) => g.id === 'nvidia-rtx-4090')?.id ?? gpuCatalog[0]?.id ?? '',
  );
  const compareGpu = gpuCatalog.find((g) => g.id === compareGpuId) ?? null;

  const cpuSuggestions = cpuCatalog
    .filter((item) => !cpuMatch || item.score >= cpuMatch.score + 8)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const gpuSuggestions = gpuCatalog
    .filter((item) => !gpuMatch || item.score >= gpuMatch.score + 8)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  // CPU - GPU skor farkına göre darboğaz analizi yap
  let bottleneckTitle = 'Eşleşme Bekleniyor';
  let bottleneckDesc =
    'Darboğaz analizi için hem CPU hem GPU donanımınızın katalogda eşleşmesi gerekir.';

  if (cpuMatch && gpuMatch) {
    const diff = cpuMatch.score - gpuMatch.score;
    if (diff >= 15) {
      bottleneckTitle = 'GPU Odaklı Darboğaz';
      bottleneckDesc = `İşlemciniz (${cpuMatch.score}) ekran kartınızdan (${gpuMatch.score}) belirgin şekilde güçlü. En yüksek performans artışı GPU yükseltmesiyle elde edilir.`;
    } else if (diff <= -15) {
      bottleneckTitle = 'CPU Odaklı Darboğaz';
      bottleneckDesc = `Ekran kartınız (${gpuMatch.score}) işlemcinizden (${cpuMatch.score}) belirgin şekilde güçlü. CPU yükseltmesi kare hızı kararlılığını artıracaktır.`;
    } else {
      bottleneckTitle = 'Dengeli Sistem';
      bottleneckDesc = `CPU (${cpuMatch.score}) ve GPU (${gpuMatch.score}) performans skorları dengeli. Mevcut donanımlarınız birbirini kısıtlamıyor.`;
    }
  }

  const needsRamUpgrade = snapshot.ramTotalGb > 0 && snapshot.ramTotalGb < 16;

  const handleReport = async (type: HardwareType, rawName: string) => {
    setReportStatus('Gönderiliyor...');
    const res = await reportMissingHardware(type, rawName);
    setReportStatus(
      res.ok ? `${type.toUpperCase()} bildirimi iletildi.` : `Hata: ${res.error}`,
    );
  };

  const renderSuggestionList = (
    items: HardwareCatalogItem[],
    currentScore: number | null,
    accentClass: string,
  ) =>
    items.map((item) => {
      const verdict = getUpgradeVerdict(currentScore, item.score);
      return (
        <div
          key={item.id}
          className="rounded-xl border border-white/10 bg-black/20 px-3.5 py-3 text-xs"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-medium text-white">
                {item.brand} {item.name}
              </p>
              <p className="mt-0.5 text-slate-400 tabular-nums">
                {item.releaseYear} · Skor {item.score}/100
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

  // Birebir GPU karşılaştırma sonucu
  const directVerdict =
    compareGpu && gpuMatch
      ? compareGpu.score > gpuMatch.score
        ? `${compareGpu.brand} ${compareGpu.name}, mevcut ${gpuMatch.name} kartınızdan kesin olarak daha güçlüdür (+${compareGpu.score - gpuMatch.score} puan, ~%${Math.round(((compareGpu.score - gpuMatch.score) / gpuMatch.score) * 100)}).`
        : compareGpu.score < gpuMatch.score
          ? `Mevcut ${gpuMatch.name} kartınız, ${compareGpu.brand} ${compareGpu.name} modelinden daha güçlüdür (+${gpuMatch.score - compareGpu.score} puan).`
          : `${compareGpu.brand} ${compareGpu.name} ile mevcut ${gpuMatch.name} eşdeğer performanstadır.`
      : null;

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-semibold text-white">Yükseltme Önerileri</h2>
        <p className="mt-1 text-sm text-slate-400">
          Donanım performans skorlarına göre darboğaz analizi, birebir kıyaslama ve önerilen yükseltmeler.
        </p>
      </header>

      {/* Darboğaz Analizi Özeti */}
      <GlassCard>
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <Scale className="h-4 w-4 text-sky-400" />
          <span>Darboğaz Analizi</span>
        </div>
        <p className="mt-2.5 text-base font-semibold text-white">{bottleneckTitle}</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-300">{bottleneckDesc}</p>

        {needsRamUpgrade && (
          <div className="mt-3 rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-200">
            Toplam RAM ({snapshot.ramTotalGb.toFixed(0)} GB) modern iş yükleri için
            düşük. 16 GB veya 32 GB çift kanal belleğe geçmeniz önerilir.
          </div>
        )}
      </GlassCard>

      {/* Birebir Ekran Kartı Karşılaştırma */}
      {gpuMatch && (
        <GlassCard className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs uppercase tracking-wider text-slate-400">
              Birebir GPU Karşılaştırma
            </p>
            <select
              value={compareGpuId}
              onChange={(e) => setCompareGpuId(e.target.value)}
              className="rounded-lg border border-white/10 bg-[#0b0d10] px-3 py-1.5 text-xs text-slate-100 outline-none"
            >
              {gpuCatalog
                .slice()
                .sort((a, b) => b.score - a.score)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.brand} {g.name} ({g.score}/100)
                  </option>
                ))}
            </select>
          </div>

          {compareGpu && directVerdict && (
            <div className="space-y-2.5 rounded-xl border border-white/10 bg-black/25 p-3.5 text-xs">
              <div className="space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">Mevcut: {gpuMatch.name}</span>
                  <span className="font-semibold text-white">{gpuMatch.score}/100</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-slate-400"
                    style={{ width: `${gpuMatch.score}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300">
                    Hedef: {compareGpu.brand} {compareGpu.name}
                  </span>
                  <span className="font-semibold text-sky-300">
                    {compareGpu.score}/100
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-sky-400"
                    style={{ width: `${compareGpu.score}%` }}
                  />
                </div>
              </div>

              <p className="border-t border-white/10 pt-2.5 font-medium text-emerald-300">
                Kesin Sonuç: {directVerdict}
              </p>
            </div>
          )}
        </GlassCard>
      )}

      {/* Mevcut Donanım Eşleşmeleri */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <GlassCard>
          <p className="text-xs uppercase tracking-wider text-slate-400">Mevcut CPU</p>
          <p className="mt-2 text-sm font-medium text-white">{snapshot.cpuName}</p>
          {cpuMatch ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-emerald-300 tabular-nums">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Skor: {cpuMatch.score} / 100 · {cpuMatch.tier}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void handleReport('cpu', snapshot.cpuName)}
              className="mt-3 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
            >
              Eksik CPU Olarak Bildir
            </button>
          )}
        </GlassCard>

        <GlassCard>
          <p className="text-xs uppercase tracking-wider text-slate-400">Mevcut GPU</p>
          <p className="mt-2 text-sm font-medium text-white">{snapshot.gpuName}</p>
          {gpuMatch ? (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-emerald-300 tabular-nums">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Skor: {gpuMatch.score} / 100 · {gpuMatch.tier}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void handleReport('gpu', snapshot.gpuName)}
              className="mt-3 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
            >
              Eksik GPU Olarak Bildir
            </button>
          )}
        </GlassCard>
      </div>

      {reportStatus && <p className="text-xs text-sky-300">{reportStatus}</p>}

      {/* Önerilen Yükseltme Adayları */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <GlassCard>
          <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Sparkles className="h-4 w-4 text-sky-400" /> Önerilen CPU Yükseltmeleri
          </div>
          {cpuSuggestions.length === 0 ? (
            <p className="text-xs text-slate-400">
              İşlemciniz mevcut katalogdaki en üst seviyede.
            </p>
          ) : (
            <div className="space-y-2.5">
              {renderSuggestionList(
                cpuSuggestions,
                cpuMatch?.score ?? null,
                'text-sky-300',
              )}
            </div>
          )}
        </GlassCard>

        <GlassCard>
          <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Sparkles className="h-4 w-4 text-indigo-400" /> Önerilen GPU Yükseltmeleri
          </div>
          {gpuSuggestions.length === 0 ? (
            <p className="text-xs text-slate-400">
              Ekran kartınız mevcut katalogdaki en üst seviyede.
            </p>
          ) : (
            <div className="space-y-2.5">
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
