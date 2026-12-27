import {
  Battery,
  BatteryCharging,
  CheckCircle2,
  Cpu,
  Fan,
  Gauge,
  Gpu,
  HardDrive,
  Laptop,
  MemoryStick,
  Monitor,
  ShieldAlert,
  Thermometer,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import type { AppTranslations } from '../i18n/translations';
import {
  calculateRamScore,
  findCatalogMatch,
  findMonitorCatalogMatch,
  formatTemperature,
} from '../services/hardwareService';
import type { CardDensity, SystemSnapshot, TempUnit } from '../types';

interface DashboardProps {
  snapshot: SystemSnapshot;
  tempUnit: TempUnit;
  cardDensity?: CardDensity;
  showMonitors?: boolean;
  showDisks?: boolean;
  t: AppTranslations;
}

/** Sistem özeti, donanım performans skoru, anlık CPU/RAM/GPU sıcaklığı ve sağlık özeti */
export function Dashboard({
  snapshot,
  tempUnit,
  cardDensity = 'comfortable',
  showMonitors = true,
  showDisks = true,
  t,
}: DashboardProps) {
  const isCompact = cardDensity === 'compact';
  const ramPercent =
    snapshot.ramTotalGb > 0
      ? Math.round((snapshot.ramUsedGb / snapshot.ramTotalGb) * 100)
      : 0;

  const cpuMatch = findCatalogMatch('cpu', snapshot.cpuName);
  const gpuMatch = findCatalogMatch('gpu', snapshot.gpuName);
  const ramScore = calculateRamScore(snapshot);

  // Genel sistem skoru: CPU %40, GPU %45, RAM %15 ağırlıklı
  const weightedParts: Array<{ score: number; weight: number }> = [];
  if (cpuMatch) weightedParts.push({ score: cpuMatch.score, weight: 0.4 });
  if (gpuMatch) weightedParts.push({ score: gpuMatch.score, weight: 0.45 });
  if (ramScore !== null) weightedParts.push({ score: ramScore, weight: 0.15 });

  const totalWeight = weightedParts.reduce((acc, p) => acc + p.weight, 0);
  const overallScore =
    totalWeight > 0
      ? Math.round(
          weightedParts.reduce((acc, p) => acc + p.score * p.weight, 0) /
            totalWeight,
        )
      : null;

  const hasHighRam = ramPercent >= 85;
  const hasHighCpu = snapshot.cpuUsagePercent >= 85;
  const hasHighTemp = (snapshot.sensors.gpuTempC ?? 0) >= 85;
  const hasFullDisk = snapshot.disks.some((d) => d.usedPercent >= 90);
  const hasLowBatteryHealth =
    snapshot.battery !== null &&
    snapshot.battery.healthPercent !== null &&
    snapshot.battery.healthPercent < 80;
  const warningCount = [
    hasHighRam,
    hasHighCpu,
    hasHighTemp,
    hasFullDisk,
    hasLowBatteryHealth,
  ].filter(Boolean).length;

  const primaryDisk = snapshot.disks[0];
  const battery = snapshot.battery;
  const batteryStatusText = battery
    ? battery.status === 'charging' || battery.isCharging
      ? t.dashboard.batteryCharging
      : battery.status === 'full'
        ? t.dashboard.batteryFull
        : battery.status === 'ac' || battery.isPluggedIn
          ? t.dashboard.batteryPlugged
          : t.dashboard.batteryDischarging
    : null;
  const batteryBarClass = battery
    ? battery.isCharging || battery.chargePercent >= 50
      ? 'bg-emerald-400/80'
      : battery.chargePercent >= 20
        ? 'bg-amber-400/80'
        : 'bg-rose-400/80'
    : 'bg-emerald-400/80';
  const batteryIconClass = battery
    ? battery.isCharging || battery.chargePercent >= 50
      ? 'text-emerald-400'
      : battery.chargePercent >= 20
        ? 'text-amber-400'
        : 'text-rose-400'
    : 'text-emerald-400';
  const batteryHealthPillClass =
    battery?.healthPercent !== null && battery?.healthPercent !== undefined
      ? battery.healthPercent >= 80
        ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
        : battery.healthPercent >= 60
          ? 'border-amber-400/25 bg-amber-500/10 text-amber-300'
          : 'border-rose-400/25 bg-rose-500/10 text-rose-300'
      : '';
  const batteryTimeText =
    battery &&
    !battery.isPluggedIn &&
    battery.timeRemainingMin !== null &&
    battery.timeRemainingMin > 0
      ? t.dashboard.batteryTimeRemaining(
          Math.floor(battery.timeRemainingMin / 60),
          battery.timeRemainingMin % 60,
        )
      : null;
  const batteryCapacityText =
    battery &&
    battery.fullChargeCapacityMwh !== null &&
    battery.designCapacityMwh !== null &&
    battery.fullChargeCapacityMwh > 0 &&
    battery.designCapacityMwh > 0
      ? `${(battery.fullChargeCapacityMwh / 1000).toFixed(1)} / ${(battery.designCapacityMwh / 1000).toFixed(1)} Wh`
      : null;
  const batteryCycleText =
    battery && battery.cycleCount !== null && battery.cycleCount > 0
      ? t.dashboard.batteryCycles(battery.cycleCount)
      : null;
  const batteryMetaParts = [
    batteryTimeText,
    batteryCapacityText,
    batteryCycleText,
  ].filter(Boolean) as string[];

  return (
    <div className={isCompact ? 'space-y-4' : 'space-y-6'}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-semibold text-white">{t.dashboard.title}</h2>
        </div>

        <div className="glass-card flex items-center gap-3 px-4 py-2.5">
          <Gauge className="h-4 w-4 text-sky-400" />
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400">
              {t.dashboard.performanceScore}
            </p>
            <p className="text-base font-semibold tabular-nums text-white">
              {overallScore !== null
                ? `${overallScore} / 100`
                : t.dashboard.unmatched}
            </p>
          </div>
        </div>
      </header>

      <div className={`grid grid-cols-1 md:grid-cols-2 ${isCompact ? 'gap-3' : 'gap-4'}`}>
        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Cpu className="h-4 w-4 text-sky-400" /> {t.dashboard.cpu}
            </span>
            {cpuMatch && (
              <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-300 tabular-nums">
                {t.dashboard.score} {cpuMatch.score}
              </span>
            )}
          </div>
          <p className="mt-3 text-base font-medium text-white">{snapshot.cpuName}</p>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400 tabular-nums">
            <span>
              {snapshot.cpuPhysicalCores} {t.dashboard.cores} / {snapshot.cpuCores}{' '}
              {t.dashboard.threads}
            </span>
            <span className="text-sky-300">
              %{snapshot.cpuUsagePercent.toFixed(1)} {t.dashboard.load}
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
              <MemoryStick className="h-4 w-4 text-emerald-400" /> {t.dashboard.ram}
            </span>
            {ramScore !== null && (
              <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300 tabular-nums">
                {t.dashboard.score} {ramScore}
              </span>
            )}
          </div>
          <p className="mt-3 text-base font-medium tabular-nums text-white">
            {snapshot.ramUsedGb.toFixed(1)} / {snapshot.ramTotalGb.toFixed(1)} GB
          </p>
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400 tabular-nums">
            <span className="truncate pr-2">
              {snapshot.ramDetails
                ? [
                    snapshot.ramDetails.brand,
                    snapshot.ramDetails.ddrType,
                    snapshot.ramDetails.speedMhz
                      ? `${snapshot.ramDetails.speedMhz} MHz`
                      : null,
                    snapshot.ramDetails.sticks > 0
                      ? `${snapshot.ramDetails.sticks}x`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : hasHighRam
                  ? t.dashboard.ramHigh
                  : t.dashboard.ramBalanced}
            </span>
            <span className="shrink-0 text-emerald-300">
              %{ramPercent} {t.dashboard.load}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-emerald-400/80 transition-all duration-300"
              style={{ width: `${Math.min(100, ramPercent)}%` }}
            />
          </div>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Thermometer className="h-4 w-4 text-amber-400" /> {t.dashboard.gpuTemp}
            </span>
            <span className="text-[11px] text-slate-500">
              {snapshot.sensors.gpuTempC !== null
                ? t.dashboard.live
                : t.dashboard.waiting}
            </span>
          </div>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-white">
            {formatTemperature(snapshot.sensors.gpuTempC, tempUnit)}
          </p>
          <p className="mt-2 text-xs text-slate-400">
            {snapshot.sensors.gpuTempC !== null
              ? t.dashboard.gpuTempDescLive
              : t.dashboard.gpuTempDescNone}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Fan
                className={`h-4 w-4 text-sky-400 ${
                  (snapshot.sensors.gpuFanPercent ?? 0) > 0 ? 'animate-spin' : ''
                }`}
              />{' '}
              {t.health.gpuFan}
            </span>
            <span className="text-[11px] text-slate-500">
              {snapshot.sensors.gpuFanPercent === null
                ? t.dashboard.waiting
                : snapshot.sensors.gpuFanPercent === 0
                  ? 'Zero-RPM'
                  : t.dashboard.live}
            </span>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
            <p className="text-2xl font-semibold text-white">
              {snapshot.sensors.gpuFanRpm !== null
                ? `${snapshot.sensors.gpuFanRpm.toLocaleString()} RPM`
                : snapshot.sensors.gpuFanPercent !== null
                  ? `%${snapshot.sensors.gpuFanPercent}`
                  : '—'}
            </p>
            {snapshot.sensors.gpuFanRpm !== null &&
              snapshot.sensors.gpuFanPercent !== null && (
                <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300">
                  %{snapshot.sensors.gpuFanPercent}
                </span>
              )}
          </div>
          {snapshot.sensors.gpuFanPercent !== null && (
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-sky-400/80 transition-all duration-300"
                style={{
                  width: `${Math.min(100, snapshot.sensors.gpuFanPercent)}%`,
                }}
              />
            </div>
          )}
          <p className="mt-2 text-xs text-slate-400">
            {snapshot.sensors.gpuFanPercent === null
              ? t.health.gpuFanUnavailable
              : snapshot.sensors.gpuFanPercent === 0
                ? t.health.gpuFanIdleDesc
                : t.health.gpuFanLiveDesc}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Gpu className="h-4 w-4 text-indigo-400" />{' '}
              {t.dashboard.gpuAndHealth}
            </span>
            <div className="flex items-center gap-1.5">
              {snapshot.gpus[0] && (
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    snapshot.gpus[0].kind === 'dedicated'
                      ? 'border-indigo-400/25 bg-indigo-500/10 text-indigo-300'
                      : 'border-amber-400/25 bg-amber-500/10 text-amber-300'
                  }`}
                >
                  {snapshot.gpus[0].kind === 'dedicated'
                    ? t.dashboard.gpuDedicated
                    : t.dashboard.gpuIntegrated}
                </span>
              )}
              {gpuMatch && (
                <span className="rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 text-[11px] text-indigo-300 tabular-nums">
                  {t.dashboard.score} {gpuMatch.score}
                </span>
              )}
            </div>
          </div>
          <p className="mt-3 text-base font-medium text-white">{snapshot.gpuName}</p>
          {snapshot.gpus.length > 1 && (
            <p className="mt-1 truncate text-[11px] text-slate-500">
              {t.dashboard.gpuIntegrated}: {snapshot.gpus[1].name}
            </p>
          )}
          <div className="mt-2.5 flex items-center justify-between text-xs text-slate-400 tabular-nums">
            <span className="truncate pr-2">
              {snapshot.sensors.gpuMemUsedGb !== null &&
              snapshot.sensors.gpuMemTotalGb !== null &&
              snapshot.sensors.gpuMemTotalGb > 0
                ? `${t.dashboard.vramLabel}: ${snapshot.sensors.gpuMemUsedGb.toFixed(1)} / ${snapshot.sensors.gpuMemTotalGb.toFixed(1)} GB`
                : t.dashboard.gpuUsage}
            </span>
            <span
              className={`shrink-0 ${
                (snapshot.sensors.gpuUsagePercent ?? 0) >= 90
                  ? 'text-amber-300'
                  : 'text-indigo-300'
              }`}
            >
              {snapshot.sensors.gpuUsagePercent !== null
                ? `%${snapshot.sensors.gpuUsagePercent.toFixed(1)} ${t.dashboard.load}`
                : '—'}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                (snapshot.sensors.gpuUsagePercent ?? 0) >= 90
                  ? 'bg-amber-400/80'
                  : 'bg-indigo-400/80'
              }`}
              style={{
                width: `${Math.min(100, Math.max(0, snapshot.sensors.gpuUsagePercent ?? 0))}%`,
              }}
            />
          </div>
          <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
            <span className="text-slate-400">
              {primaryDisk
                ? `${primaryDisk.mountPoint} (${primaryDisk.kind}) · %${Math.round(
                    primaryDisk.usedPercent,
                  )} ${t.dashboard.usedShort}`
                : t.dashboard.noDiskInfo}
            </span>
            {warningCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-amber-300 tabular-nums">
                <ShieldAlert className="h-3.5 w-3.5" />{' '}
                {t.dashboard.warningsCount(warningCount)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> {t.dashboard.healthy}
              </span>
            )}
          </div>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center justify-between text-slate-400">
            <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
              <Laptop className="h-4 w-4 text-sky-400" /> {t.dashboard.osLabel}
            </span>
          </div>
          <p className="mt-3 text-base font-medium text-white">
            {snapshot.osVersion}
          </p>
          <p className="mt-3 border-t border-white/10 pt-3 text-xs text-slate-400">
            {t.dashboard.osSubtitle}
          </p>
        </GlassCard>

        {battery !== null && (
          <GlassCard className="md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
              <span className="inline-flex items-center gap-2 text-xs uppercase tracking-wider">
                {battery.isCharging ? (
                  <BatteryCharging className={`h-4 w-4 ${batteryIconClass}`} />
                ) : (
                  <Battery className={`h-4 w-4 ${batteryIconClass}`} />
                )}
                {t.dashboard.battery}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {batteryStatusText && (
                  <span className="rounded-full border border-white/10 bg-black/20 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                    {batteryStatusText}
                  </span>
                )}
                {battery.healthPercent !== null && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${batteryHealthPillClass}`}
                  >
                    {t.dashboard.batteryHealth}: %{battery.healthPercent}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-3">
              <p className="text-2xl font-semibold tabular-nums text-white">
                %{battery.chargePercent}
              </p>
              {batteryMetaParts.length > 0 && (
                <p className="text-xs text-slate-400 tabular-nums">
                  {batteryMetaParts.join(' · ')}
                </p>
              )}
            </div>

            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full transition-all duration-300 ${batteryBarClass}`}
                style={{
                  width: `${Math.min(100, Math.max(0, battery.chargePercent))}%`,
                }}
              />
            </div>
          </GlassCard>
        )}
      </div>

      {/* Monitör Bilgileri */}
      {showMonitors && snapshot.monitors.length > 0 && (
        <GlassCard>
          <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Monitor className="h-4 w-4 text-sky-400" />
            <span>{t.dashboard.displays}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {snapshot.monitors.map((mon, idx) => {
              const monMatch = findMonitorCatalogMatch(mon.name);
              const sizeVal = mon.sizeInch ?? monMatch?.sizeInch ?? null;
              return (
                <div
                  key={`${mon.name}-${idx}`}
                  className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 px-3.5 py-3 text-xs tabular-nums"
                >
                  <div className="min-w-0 pr-2">
                    <p className="truncate font-medium text-white">{mon.name}</p>
                    <p className="mt-0.5 text-slate-400">
                      {mon.resolution}
                      {sizeVal !== null ? ` · ${sizeVal}"` : ''}
                      {monMatch?.panel ? ` · ${monMatch.panel}` : ''}
                      {mon.isPrimary ? ` · ${t.dashboard.primaryDisplay}` : ''}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-sky-400/25 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
                    {mon.refreshHz} Hz
                  </span>
                </div>
              );
            })}
          </div>
        </GlassCard>
      )}

      {showDisks && snapshot.disks.length > 0 && (
        <GlassCard>
          <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <HardDrive className="h-4 w-4 text-slate-300" />
            <span>{t.dashboard.storageDrives}</span>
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
                  {t.dashboard.freeOf(
                    disk.availableGb.toFixed(1),
                    disk.totalGb.toFixed(1),
                  )}
                </p>
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
}
