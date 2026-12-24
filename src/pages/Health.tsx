import {
  AlertTriangle,
  Battery,
  BatteryCharging,
  CheckCircle2,
  Fan,
  Gpu,
  HardDrive,
  Thermometer,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import type { AppTranslations } from '../i18n/translations';
import { formatTemperature } from '../services/hardwareService';
import type { SystemSnapshot, TempUnit } from '../types';

interface HealthProps {
  snapshot: SystemSnapshot;
  tempUnit: TempUnit;
  t: AppTranslations;
}

/** GPU sıcaklığı, disk sağlığı ve sistem uyarıları sayfası */
export function Health({ snapshot, tempUnit, t }: HealthProps) {
  const { sensors } = snapshot;
  const ramRatio =
    snapshot.ramTotalGb > 0 ? snapshot.ramUsedGb / snapshot.ramTotalGb : 0;

  const warnings: string[] = [];
  if (ramRatio >= 0.85) {
    warnings.push(t.health.ramWarning(Math.round(ramRatio * 100)));
  }
  if (snapshot.cpuUsagePercent >= 85) {
    warnings.push(t.health.cpuWarning(snapshot.cpuUsagePercent.toFixed(1)));
  }
  if (sensors.gpuTempC !== null && sensors.gpuTempC >= 85) {
    warnings.push(
      t.health.gpuTempWarning(formatTemperature(sensors.gpuTempC, tempUnit)),
    );
  }
  for (const disk of snapshot.disks) {
    if (disk.usedPercent >= 90) {
      warnings.push(
        t.health.diskFullWarning(disk.mountPoint, Math.round(disk.usedPercent)),
      );
    }
  }
  if (
    snapshot.battery !== null &&
    snapshot.battery.healthPercent !== null &&
    snapshot.battery.healthPercent < 80
  ) {
    warnings.push(t.health.batteryHealthWarning(snapshot.battery.healthPercent));
  }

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
  const batteryIconClass = battery
    ? battery.isCharging || battery.chargePercent >= 50
      ? 'text-emerald-400'
      : battery.chargePercent >= 20
        ? 'text-amber-400'
        : 'text-rose-400'
    : 'text-emerald-400';
  const batteryChargeBarClass = battery
    ? battery.isCharging || battery.chargePercent >= 50
      ? 'bg-emerald-400/80'
      : battery.chargePercent >= 20
        ? 'bg-amber-400/80'
        : 'bg-rose-400/80'
    : 'bg-emerald-400/80';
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
  const batteryHealthPercent = battery?.healthPercent ?? null;
  const batteryHealthLabelText =
    batteryHealthPercent === null
      ? null
      : batteryHealthPercent >= 80
        ? t.health.batteryHealthGood
        : batteryHealthPercent >= 60
          ? t.health.batteryHealthFair
          : t.health.batteryHealthLow;
  const batteryHealthPillClass =
    batteryHealthPercent === null
      ? ''
      : batteryHealthPercent >= 80
        ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
        : batteryHealthPercent >= 60
          ? 'border-amber-400/25 bg-amber-500/10 text-amber-300'
          : 'border-rose-400/25 bg-rose-500/10 text-rose-300';
  const batteryHealthBarClass =
    batteryHealthPercent === null
      ? 'bg-emerald-400/80'
      : batteryHealthPercent >= 80
        ? 'bg-emerald-400/80'
        : batteryHealthPercent >= 60
          ? 'bg-amber-400/80'
          : 'bg-rose-400/80';
  const hasCapacity =
    battery !== null &&
    battery.fullChargeCapacityMwh !== null &&
    battery.designCapacityMwh !== null &&
    battery.fullChargeCapacityMwh > 0 &&
    battery.designCapacityMwh > 0;
  const hasCycleCount =
    battery !== null && battery.cycleCount !== null && battery.cycleCount > 0;

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-semibold text-white">{t.health.title}</h2>
        <p className="mt-1 text-sm text-slate-400">{t.health.subtitle}</p>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <GlassCard>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Thermometer className="h-4 w-4 text-orange-400" /> {t.health.gpuTemp}
          </div>
          <p className="mt-3 text-xl font-semibold tabular-nums text-white">
            {formatTemperature(sensors.gpuTempC, tempUnit)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {sensors.gpuTempC === null
              ? t.health.sensorUnavailable
              : t.health.currentCoreTemp}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Fan className="h-4 w-4 text-sky-400" /> {t.health.gpuFan}
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2 tabular-nums">
            <p className="text-xl font-semibold text-white">
              {sensors.gpuFanRpm !== null
                ? `${sensors.gpuFanRpm.toLocaleString()} RPM`
                : sensors.gpuFanPercent !== null
                  ? `%${sensors.gpuFanPercent}`
                  : '—'}
            </p>
            {sensors.gpuFanRpm !== null && sensors.gpuFanPercent !== null && (
              <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-300">
                %{sensors.gpuFanPercent}
              </span>
            )}
          </div>
          {sensors.gpuFanPercent !== null && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-300"
                style={{ width: `${Math.min(100, sensors.gpuFanPercent)}%` }}
              />
            </div>
          )}
          <p className="mt-1.5 text-xs text-slate-400">
            {sensors.gpuFanPercent === null && sensors.gpuFanRpm === null
              ? snapshot.gpus.length > 1
                ? t.health.gpuFanLaptopNote
                : t.health.gpuFanUnavailable
              : (sensors.gpuFanPercent ?? 0) === 0 &&
                  (sensors.gpuFanRpm ?? 0) === 0
                ? t.health.gpuFanIdleDesc
                : t.health.gpuFanLiveDesc}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <HardDrive className="h-4 w-4 text-emerald-400" /> {t.health.diskStatus}
          </div>
          <p className="mt-3 text-xl font-semibold tabular-nums text-white">
            {t.health.drivesCount(snapshot.disks.length)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {snapshot.disks.some((d) => d.usedPercent >= 90)
              ? t.health.diskWarningSummary
              : t.health.diskHealthySummary}
          </p>
        </GlassCard>
      </div>

      {battery !== null && (
        <GlassCard>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
              {battery.isCharging ? (
                <BatteryCharging className={`h-4 w-4 ${batteryIconClass}`} />
              ) : (
                <Battery className={`h-4 w-4 ${batteryIconClass}`} />
              )}
              <span>{t.health.batteryTitle}</span>
            </div>
            {batteryStatusText && (
              <span className="rounded-full border border-white/10 bg-black/20 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                {batteryStatusText}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-white/10 bg-black/20 p-3.5 tabular-nums">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.health.batteryCharge}
              </p>
              <p className="mt-2 text-xl font-semibold text-white">
                %{battery.chargePercent}
              </p>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${batteryChargeBarClass}`}
                  style={{
                    width: `${Math.min(100, Math.max(0, battery.chargePercent))}%`,
                  }}
                />
              </div>
              {batteryTimeText && (
                <p className="mt-1.5 text-[11px] text-slate-400">
                  {batteryTimeText}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-black/20 p-3.5 tabular-nums">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.health.batteryHealthLabel}
              </p>
              {batteryHealthPercent !== null ? (
                <>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="text-xl font-semibold text-white">
                      %{batteryHealthPercent}
                    </p>
                    {batteryHealthLabelText && (
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${batteryHealthPillClass}`}
                      >
                        {batteryHealthLabelText}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${batteryHealthBarClass}`}
                      style={{
                        width: `${Math.min(100, Math.max(0, batteryHealthPercent))}%`,
                      }}
                    />
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-2 text-xl font-semibold text-white">—</p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {t.health.batteryUnavailable}
                  </p>
                </>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-black/20 p-3.5 tabular-nums">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.health.batteryCapacity}
              </p>
              {hasCapacity ? (
                <p className="mt-2 text-lg font-semibold text-white">
                  {(battery.fullChargeCapacityMwh! / 1000).toFixed(1)} /{' '}
                  {(battery.designCapacityMwh! / 1000).toFixed(1)} Wh
                </p>
              ) : (
                <>
                  <p className="mt-2 text-xl font-semibold text-white">—</p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {t.health.batteryUnavailable}
                  </p>
                </>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-black/20 p-3.5 tabular-nums">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">
                {t.health.batteryCycleCount}
              </p>
              {hasCycleCount ? (
                <p className="mt-2 text-xl font-semibold text-white">
                  {battery.cycleCount!.toLocaleString()}
                </p>
              ) : (
                <>
                  <p className="mt-2 text-xl font-semibold text-white">—</p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {t.health.batteryUnavailable}
                  </p>
                </>
              )}
            </div>
          </div>
        </GlassCard>
      )}

      <GlassCard>
        <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <HardDrive className="h-4 w-4 text-emerald-400" />
          <span>{t.health.diskSmartTitle}</span>
        </div>

        {sensors.smartDisks.length > 0 ? (
          <div className="space-y-2.5">
            {sensors.smartDisks.map((d) => (
              <div
                key={d.device}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-xs tabular-nums"
              >
                <div>
                  <p className="font-medium text-white">{d.device}</p>
                  <p className="text-slate-400">
                    {t.health.statusPrefix}: {d.status}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-emerald-300">
                    {d.healthPercent !== null
                      ? t.health.healthPercent(d.healthPercent)
                      : d.status}
                  </p>
                  {d.tempC !== null && (
                    <p className="text-slate-400">
                      {formatTemperature(d.tempC, tempUnit)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            {snapshot.disks.map((disk) => (
              <div
                key={disk.mountPoint}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-xs tabular-nums"
              >
                <div>
                  <p className="font-medium text-white">
                    {disk.mountPoint} ({disk.kind} · {disk.fileSystem || '—'})
                  </p>
                  <p className="text-slate-400">
                    {t.health.freeOf(
                      disk.availableGb.toFixed(1),
                      disk.totalGb.toFixed(1),
                    )}
                  </p>
                </div>
                <span
                  className={
                    disk.usedPercent >= 90 ? 'text-amber-300' : 'text-emerald-300'
                  }
                >
                  {t.health.usedPercent(Math.round(disk.usedPercent))}
                </span>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {snapshot.gpus.length > 0 && (
        <GlassCard>
          <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Gpu className="h-4 w-4 text-indigo-400" />
            <span>{t.dashboard.gpuAndHealth}</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {snapshot.gpus.map((gpu, idx) => (
              <div
                key={`${gpu.name}-${idx}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-xs"
              >
                <span className="truncate font-medium text-white">{gpu.name}</span>
                <span
                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    gpu.kind === 'dedicated'
                      ? 'border-indigo-400/25 bg-indigo-500/10 text-indigo-300'
                      : 'border-amber-400/25 bg-amber-500/10 text-amber-300'
                  }`}
                >
                  {gpu.kind === 'dedicated'
                    ? t.dashboard.gpuDedicated
                    : t.dashboard.gpuIntegrated}
                </span>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      <GlassCard>
        <p className="mb-3 text-xs uppercase tracking-wider text-slate-400">
          {t.health.warningsTitle}
        </p>
        {warnings.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>{t.health.noWarnings}</span>
          </div>
        ) : (
          <ul className="space-y-2">
            {warnings.map((msg) => (
              <li
                key={msg}
                className="flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-500/10 p-2.5 text-xs text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <span>{msg}</span>
              </li>
            ))}
          </ul>
        )}
      </GlassCard>
    </div>
  );
}
