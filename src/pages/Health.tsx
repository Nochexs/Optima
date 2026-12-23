import {
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  Thermometer,
  Zap,
} from 'lucide-react';
import { GlassCard } from '../components/GlassCard';
import { formatTemperature } from '../services/hardwareService';
import type { SystemSnapshot, TempUnit } from '../types';

interface HealthProps {
  snapshot: SystemSnapshot;
  tempUnit: TempUnit;
}

/** Sıcaklık, voltaj, disk sağlığı ve sistem uyarıları sayfası */
export function Health({ snapshot, tempUnit }: HealthProps) {
  const { sensors } = snapshot;
  const ramRatio =
    snapshot.ramTotalGb > 0 ? snapshot.ramUsedGb / snapshot.ramTotalGb : 0;

  // Anlık eşiklere göre aktif uyarı listesini oluştur
  const warnings: string[] = [];
  if (ramRatio >= 0.85) {
    warnings.push(
      `Bellek kullanımı %${Math.round(ramRatio * 100)} seviyesinde. Arka plan uygulamalarını kapatmanız önerilir.`,
    );
  }
  if (snapshot.cpuUsagePercent >= 85) {
    warnings.push(
      `İşlemci yükü %${snapshot.cpuUsagePercent.toFixed(1)} ile yüksek seyrediyor.`,
    );
  }
  if (sensors.cpuTempC !== null && sensors.cpuTempC >= 85) {
    warnings.push(
      `CPU sıcaklığı kritik eşikte (${formatTemperature(sensors.cpuTempC, tempUnit)}).`,
    );
  }
  if (sensors.gpuTempC !== null && sensors.gpuTempC >= 85) {
    warnings.push(
      `GPU sıcaklığı kritik eşikte (${formatTemperature(sensors.gpuTempC, tempUnit)}).`,
    );
  }
  for (const disk of snapshot.disks) {
    if (disk.usedPercent >= 90) {
      warnings.push(
        `${disk.mountPoint} sürücüsü %${Math.round(disk.usedPercent)} dolu; performans düşebilir.`,
      );
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h2 className="text-2xl font-semibold text-white">Sistem Sağlığı</h2>
        <p className="mt-1 text-sm text-slate-400">
          Sıcaklık, voltaj, disk sağlığı ve aktif sistem uyarıları.
        </p>
      </header>

      {/* Sıcaklık & Voltaj kartları */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <GlassCard>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Thermometer className="h-4 w-4 text-amber-400" /> CPU Sıcaklığı
          </div>
          <p className="mt-3 text-xl font-semibold tabular-nums text-white">
            {formatTemperature(sensors.cpuTempC, tempUnit)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {sensors.cpuTempC === null
              ? 'Bu sistemde paylaşılmıyor'
              : 'Anlık paket sıcaklığı'}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Thermometer className="h-4 w-4 text-orange-400" /> GPU Sıcaklığı
          </div>
          <p className="mt-3 text-xl font-semibold tabular-nums text-white">
            {formatTemperature(sensors.gpuTempC, tempUnit)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {sensors.gpuTempC === null
              ? 'Sensör okunamadı'
              : 'Anlık çekirdek sıcaklığı'}
          </p>
        </GlassCard>

        <GlassCard>
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Zap className="h-4 w-4 text-sky-400" /> CPU Voltajı
          </div>
          <p className="mt-3 text-xl font-semibold tabular-nums text-white">
            {sensors.cpuVoltageV !== null
              ? `${sensors.cpuVoltageV.toFixed(3)} V`
              : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {sensors.cpuVoltageV === null
              ? 'Sensör okunamadı'
              : 'Çekirdek voltajı (Vcore)'}
          </p>
        </GlassCard>
      </div>

      {/* Disk Sağlığı */}
      <GlassCard>
        <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
          <HardDrive className="h-4 w-4 text-emerald-400" />
          <span>Disk &amp; SMART Durumu</span>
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
                  <p className="text-slate-400">Durum: {d.status}</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-emerald-300">
                    {d.healthPercent !== null ? `%${d.healthPercent} Sağlık` : d.status}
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
                    {disk.availableGb.toFixed(1)} GB boş / {disk.totalGb.toFixed(1)} GB
                  </p>
                </div>
                <span
                  className={
                    disk.usedPercent >= 90 ? 'text-amber-300' : 'text-emerald-300'
                  }
                >
                  %{Math.round(disk.usedPercent)} Dolu
                </span>
              </div>
            ))}
          </div>
        )}
      </GlassCard>

      {/* Aktif Uyarılar */}
      <GlassCard>
        <p className="mb-3 text-xs uppercase tracking-wider text-slate-400">
          Sağlık Uyarıları
        </p>
        {warnings.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            <span>Aktif bir sistem uyarısı bulunmuyor.</span>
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
