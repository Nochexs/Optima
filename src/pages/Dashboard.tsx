import {
  CheckCircle2,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Monitor,
  ShieldAlert,
  Thermometer,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import {
  findCatalogMatch,
  formatTemperature,
} from '../services/hardwareService';
import type { SystemSnapshot, TempUnit } from '../types';

interface DashboardProps {
  snapshot: SystemSnapshot;
  tempUnit: TempUnit;
}

/** Sistem özeti, donanım performans skoru, anlık CPU/RAM/sıcaklık ve sağlık özeti */
export function Dashboard({ snapshot, tempUnit }: DashboardProps) {
  const ramPercent =
    snapshot.ramTotalGb > 0
      ? Math.round((snapshot.ramUsedGb / snapshot.ramTotalGb) * 100)
      : 0;

  const cpuMatch = findCatalogMatch('cpu', snapshot.cpuName);
  const gpuMatch = findCatalogMatch('gpu', snapshot.gpuName);

  // Eşleşen donanım puanlarından genel performans skorunu hesapla
  const matchedScores = [cpuMatch?.score, gpuMatch?.score].filter(
    (s): s is number => typeof s === 'number',
  );
  const overallScore =
    matchedScores.length > 0
      ? Math.round(
          matchedScores.reduce((acc, v) => acc + v, 0) / matchedScores.length,
        )
      : null;

  const hasHighRam = ramPercent >= 85;
  const hasHighCpu = snapshot.cpuUsagePercent >= 85;
  const hasHighTemp =
    (snapshot.sensors.cpuTempC ?? 0) >= 85 ||
    (snapshot.sensors.gpuTempC ?? 0) >= 85;
  const hasFullDisk = snapshot.disks.some((d) => d.usedPercent >= 90);
  const warningCount = [hasHighRam, hasHighCpu, hasHighTemp, hasFullDisk].filter(
    Boolean,
  ).length;

  const primaryDisk = snapshot.disks[0];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white">Genel Bakış</h2>
          <p className="mt-1 text-sm text-slate-400">{snapshot.osVersion}</p>
        </div>

        <div className="glass-card flex items-center gap-3 px-4 py-2.5">
          <Gauge className="h-4 w-4 text-sky-400" />
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              Performans Skoru
            </p>
            <p className="text-base font-semibold tabular-nums text-white">
              {overallScore !== null ? `${overallScore} / 100` : 'Eşleşmedi'}
            </p>
          </div>
        </div>
      </header>

      {/* Anlık CPU, RAM, Sıcaklık ve Sağlık Özeti kartları */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Cpu className="h-4 w-4 text-sky-400" /> İşlemci (CPU)
            </span>
            {cpuMatch && (
              <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-300 tabular-nums">
                Skor {cpuMatch.score}
              </span>
            )}
          </div>
          <p className="mt-3 text-base font-medium text-white">{snapshot.cpuName}</p>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400 tabular-nums">
            <span>
              {snapshot.cpuPhysicalCores} Çekirdek / {snapshot.cpuCores} İş Parçacığı
            </span>
            <span className="text-sky-300">
              %{snapshot.cpuUsagePercent.toFixed(1)} yük
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-sky-400/80 transition-all duration-300"
              style={{ width: `${Math.min(100, snapshot.cpuUsagePercent)}%` }}
            />
          </div>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <MemoryStick className="h-4 w-4 text-emerald-400" /> Bellek (RAM)
            </span>
            <span className="text-xs text-emerald-300 tabular-nums">%{ramPercent}</span>
          </div>
          <p className="mt-3 text-base font-medium tabular-nums text-white">
            {snapshot.ramUsedGb.toFixed(1)} / {snapshot.ramTotalGb.toFixed(1)} GB
          </p>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-emerald-400/80 transition-all duration-300"
              style={{ width: `${Math.min(100, ramPercent)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-slate-400">
            {hasHighRam ? 'Bellek kullanımı yüksek.' : 'Bellek kapasitesi dengeli.'}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Thermometer className="h-4 w-4 text-amber-400" /> Sıcaklık & Sensörler
            </span>
            <span className="text-[11px] text-slate-500">
              {snapshot.sensors.status === 'ok'
                ? 'Sidecar Aktif'
                : snapshot.sensors.status === 'partial_native'
                  ? 'NVIDIA Yerel'
                  : 'Yedek Mod'}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 tabular-nums">
            <div className="rounded-xl border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] text-slate-400">CPU Sıcaklığı</p>
              <p className="mt-1 text-base font-semibold text-white">
                {formatTemperature(snapshot.sensors.cpuTempC, tempUnit)}
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] text-slate-400">GPU Sıcaklığı</p>
              <p className="mt-1 text-base font-semibold text-white">
                {formatTemperature(snapshot.sensors.gpuTempC, tempUnit)}
              </p>
            </div>
          </div>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Monitor className="h-4 w-4 text-indigo-400" /> Ekran Kartı & Sağlık
            </span>
            {gpuMatch && (
              <span className="rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 text-[11px] text-indigo-300 tabular-nums">
                Skor {gpuMatch.score}
              </span>
            )}
          </div>
          <p className="mt-3 text-base font-medium text-white">{snapshot.gpuName}</p>
          <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
            <span className="text-slate-400">
              {primaryDisk
                ? `${primaryDisk.mountPoint} (${primaryDisk.kind}) · %${Math.round(
                    primaryDisk.usedPercent,
                  )} dolu`
                : 'Disk bilgisi yok'}
            </span>
            {warningCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-amber-300 tabular-nums">
                <ShieldAlert className="h-3.5 w-3.5" /> {warningCount} Uyarı
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Sağlıklı
              </span>
            )}
          </div>
        </GlassCard>
      </div>

      {/* Depolama özeti */}
      {snapshot.disks.length > 0 && (
        <GlassCard>
          <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <HardDrive className="h-4 w-4 text-slate-300" />
            <span>Depolama Sürücüleri</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {snapshot.disks.map((disk) => (
              <div
                key={disk.mountPoint}
                className="rounded-xl border border-white/10 bg-black/20 p-3"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-white">
                    {disk.mountPoint} {disk.name ? `(${disk.name})` : ''}
                  </span>
                  <span className="text-slate-400">{disk.kind}</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full ${
                      disk.usedPercent >= 90 ? 'bg-amber-400' : 'bg-sky-400/80'
                    }`}
                    style={{ width: `${Math.min(100, disk.usedPercent)}%` }}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                  {disk.availableGb.toFixed(1)} GB boş / {disk.totalGb.toFixed(1)} GB
                </p>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
