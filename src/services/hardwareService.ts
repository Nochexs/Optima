import { invoke } from '@tauri-apps/api/core';
import defaultCpuCatalog from '../data/cpus.json';
import defaultGpuCatalog from '../data/gpus.json';
import defaultMonitorCatalog from '../data/monitors.json';
import defaultRamCatalog from '../data/rams.json';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { getCurrentAppVersion } from './updateService';
import type {
  HardwareCatalogItem,
  HardwareDatabaseStatus,
  HardwareType,
  MonitorCatalogItem,
  RamCatalogItem,
  SystemSnapshot,
  TelemetryPayload,
  TempUnit,
} from '../types';

const HARDWARE_CACHE_KEY = 'optima_hardware_db_cache_v5';

// GitHub üzerindeki güncel donanım veritabanı dosyalarının varsayılan temel adresi
const DEFAULT_GITHUB_DATA_BASE_URL =
  'https://raw.githubusercontent.com/Nochexs/Optima/main/src/data';

// Tauri dışı tarayıcı önizlemesi için yedek örnek veri
const FALLBACK_SNAPSHOT: SystemSnapshot = {
  osVersion: 'Windows 11 (Önizleme)',
  cpuName: 'AMD Ryzen 5 5600',
  cpuPhysicalCores: 6,
  cpuCores: 12,
  cpuUsagePercent: 14.2,
  ramTotalGb: 16.0,
  ramUsedGb: 6.4,
  ramDetails: {
    brand: 'Corsair',
    model: 'CMK16GX4M2B3200C16',
    ddrType: 'DDR4',
    speedMhz: 3200,
    sticks: 2,
  },
  gpuName: 'NVIDIA GeForce RTX 3060',
  gpus: [{ name: 'NVIDIA GeForce RTX 3060', kind: 'dedicated' }],
  disks: [
    {
      name: 'Sistem',
      mountPoint: 'C:\\',
      fileSystem: 'NTFS',
      kind: 'SSD',
      totalGb: 476.9,
      availableGb: 184.2,
      usedPercent: 61.4,
    },
  ],
  monitors: [
    {
      name: 'Generic PnP Monitor',
      width: 2560,
      height: 1440,
      resolution: '2560x1440',
      refreshHz: 165,
      sizeInch: 27,
      isPrimary: true,
    },
  ],
  battery: null,
  appUsage: {
    cpuPercent: 0.4,
    ramMb: 48.2,
    gpuPercent: null,
  },
  sensors: {
    status: 'sidecar_unavailable',
    cpuTempC: null,
    gpuTempC: null,
    gpuFanPercent: null,
    gpuFanRpm: null,
    gpuUsagePercent: null,
    gpuMemUsedGb: null,
    gpuMemTotalGb: null,
    cpuVoltageV: null,
    smartDisks: [],
  },
};

type CatalogKey = 'cpus' | 'gpus' | 'monitors' | 'rams';

interface CachedHardwareDb {
  cpus: HardwareCatalogItem[];
  gpus: HardwareCatalogItem[];
  monitors: MonitorCatalogItem[];
  rams: RamCatalogItem[];
  etags?: Partial<Record<CatalogKey, string>>;
  updatedAt: string | null;
  source: 'cache' | 'bundled';
}

let memoryHardwareCache: CachedHardwareDb | null = null;

/** Tauri çalışma ortamında olup olmadığını kontrol eder */
function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Önbellekteki donanım kataloğunu okur; yoksa yerleşik JSON dosyalarını döndürür */
function loadHardwareCache(): CachedHardwareDb {
  if (memoryHardwareCache) return memoryHardwareCache;

  try {
    const raw = localStorage.getItem(HARDWARE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedHardwareDb>;
      if (
        Array.isArray(parsed.cpus) &&
        Array.isArray(parsed.gpus) &&
        Array.isArray(parsed.monitors) &&
        Array.isArray(parsed.rams)
      ) {
        memoryHardwareCache = {
          cpus: parsed.cpus,
          gpus: parsed.gpus,
          monitors: parsed.monitors,
          rams: parsed.rams,
          etags: parsed.etags && typeof parsed.etags === 'object' ? parsed.etags : undefined,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
          source: 'cache',
        };
        return memoryHardwareCache;
      }
    }
  } catch {
    // Bozuk önbellek varsa yerleşik kataloğa düş
  }

  memoryHardwareCache = {
    cpus: defaultCpuCatalog as HardwareCatalogItem[],
    gpus: defaultGpuCatalog as HardwareCatalogItem[],
    monitors: defaultMonitorCatalog as MonitorCatalogItem[],
    rams: defaultRamCatalog as RamCatalogItem[],
    updatedAt: null,
    source: 'bundled',
  };
  return memoryHardwareCache;
}

/**
 * Donanım adını eşleştirme için normalize eder:
 * (r), (tm), çekirdek sayısı (6-core), cpu, processor, graphics, @ frekans vb. ifadeleri temizler.
 */
export function normalizeHardwareName(rawName: string): string {
  return rawName
    .toLowerCase()
    .replace(/\(r\)|\(tm\)|®|™/gi, ' ')
    .replace(/@\s*[\d.]+\s*ghz/gi, ' ')
    .replace(/\b\d+\s*-\s*core\b/gi, ' ')
    .replace(/\b(cpu|processor|graphics|apu|with radeon graphics|gpu)\b/gi, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Sıcaklık değerini seçilen birime (°C / °F) dönüştürür */
export function formatTemperature(tempC: number | null, unit: TempUnit): string {
  if (tempC === null || !Number.isFinite(tempC)) return '—';
  if (unit === 'F') {
    const f = (tempC * 9) / 5 + 32;
    return `${f.toFixed(1)} °F`;
  }
  return `${tempC.toFixed(1)} °C`;
}

/** Rust backend'den sistem özetini okur; web önizlemede örnek veri döner */
export async function fetchSystemSnapshot(): Promise<SystemSnapshot> {
  if (!isTauriRuntime()) return FALLBACK_SNAPSHOT;
  return invoke<SystemSnapshot>('get_system_snapshot');
}

/** Rust tarafındaki canlı veri akışının yenileme aralığını başlatır/günceller */
export async function setHardwarePollingInterval(intervalMs: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>('set_hardware_polling_interval', { intervalMs });
}

/** Yerel veya önbellekten güncellenmiş CPU/GPU kataloğunu döndürür */
export function getHardwareCatalog(type: HardwareType): HardwareCatalogItem[] {
  const db = loadHardwareCache();
  return type === 'cpu' ? db.cpus : db.gpus;
}

/** Yerel veya önbellekten güncellenmiş monitör kataloğunu döndürür */
export function getMonitorCatalog(): MonitorCatalogItem[] {
  return loadHardwareCache().monitors;
}

/** Yerel veya önbellekten güncellenmiş RAM kataloğunu döndürür */
export function getRamCatalog(): RamCatalogItem[] {
  return loadHardwareCache().rams;
}

/** Mevcut sistem RAM'ini katalogda model veya DDR+kapasite+hız ile eşleştirmeye çalışır */
export function findRamCatalogMatch(
  snapshot: SystemSnapshot,
): RamCatalogItem | null {
  const catalog = getRamCatalog();
  const details = snapshot.ramDetails;
  const totalGb = Math.round(snapshot.ramTotalGb);

  if (details?.model) {
    const modelNorm = normalizeHardwareName(details.model);
    if (modelNorm.length > 0) {
      const byModel = catalog.find((r) => {
        const catNorm = normalizeHardwareName(r.normalizedName || r.name);
        return catNorm.includes(modelNorm) || modelNorm.includes(catNorm);
      });
      if (byModel) return byModel;
    }
  }

  // Model eşleşmezse aynı DDR türü + kapasite + en yakın hız (<= 200 MHz fark) eşleşmesini dene
  if (details?.ddrType && details.speedMhz && totalGb > 0) {
    const candidates = catalog
      .filter(
        (r) =>
          r.ddrType.toUpperCase() === details.ddrType?.toUpperCase() &&
          Math.abs(r.capacityGb - totalGb) <= 2 &&
          Math.abs(r.speedMhz - (details.speedMhz ?? 0)) <= 200,
      )
      .sort(
        (a, b) =>
          Math.abs(a.speedMhz - (details.speedMhz ?? 0)) -
          Math.abs(b.speedMhz - (details.speedMhz ?? 0)),
      );
    if (candidates.length > 0) return candidates[0];
  }

  return null;
}

/** Her RAM için kapasite, DDR türü, hız (MHz) ve varsa CL değerine göre 0-100 performans skoru üretir */
export function calculateRamScore(snapshot: SystemSnapshot): number | null {
  const totalGb = Math.round(snapshot.ramTotalGb);
  if (totalGb <= 0) return null;

  const matched = findRamCatalogMatch(snapshot);
  if (matched) return matched.score;

  const ddr = (snapshot.ramDetails?.ddrType ?? '').toUpperCase();
  const speed = snapshot.ramDetails?.speedMhz ?? 0;

  // Kapasite puanı (maks 48)
  const capScore =
    totalGb >= 64
      ? 48
      : totalGb >= 48
        ? 44
        : totalGb >= 32
          ? 40
          : totalGb >= 24
            ? 33
            : totalGb >= 16
              ? 26
              : totalGb >= 12
                ? 20
                : 12;

  // DDR + hız puanı (maks 52)
  let speedScore = 20;
  if (ddr === 'DDR5' || ddr === 'LPDDR5') {
    speedScore =
      speed >= 7600
        ? 52
        : speed >= 6800
          ? 49
          : speed >= 6400
            ? 47
            : speed >= 6000
              ? 45
              : speed >= 5600
                ? 39
                : 33;
  } else if (ddr === 'DDR4' || ddr === 'LPDDR4') {
    speedScore =
      speed >= 3800
        ? 32
        : speed >= 3600
          ? 29
          : speed >= 3200
            ? 26
            : speed >= 2933
              ? 21
              : 16;
  } else if (ddr === 'DDR3') {
    speedScore = 8;
  }

  return Math.max(5, Math.min(100, Math.round(capScore + speedScore)));
}

/** Verilen monitör adının katalogda olup olmadığını kontrol eder */
export function findMonitorCatalogMatch(
  rawName: string,
): MonitorCatalogItem | null {
  const normalized = normalizeHardwareName(rawName);
  if (!normalized || normalized.includes('generic pnp')) return null;

  const catalog = getMonitorCatalog();
  const exact = catalog.find(
    (item) => normalizeHardwareName(item.normalizedName || item.name) === normalized,
  );
  if (exact) return exact;

  const contained = catalog
    .map((item) => ({
      item,
      itemNorm: normalizeHardwareName(item.normalizedName || item.name),
    }))
    .filter(({ itemNorm }) => itemNorm.length > 0 && normalized.includes(itemNorm))
    .sort((a, b) => b.itemNorm.length - a.itemNorm.length);

  return contained[0]?.item ?? null;
}

/** Donanım veritabanı özet bilgisini (sayı ve kaynak) döndürür */
export function getHardwareDatabaseStatus(): HardwareDatabaseStatus {
  const db = loadHardwareCache();
  return {
    cpuCount: db.cpus.length,
    gpuCount: db.gpus.length,
    monitorCount: db.monitors.length,
    ramCount: db.rams.length,
    updatedAt: db.updatedAt,
    source: db.source,
  };
}

/** Verilen donanım adının katalogda olup olmadığını tam ve en uzun eşleşme önceliğiyle kontrol eder */
export function findCatalogMatch(
  type: HardwareType,
  rawName: string,
): HardwareCatalogItem | null {
  const normalized = normalizeHardwareName(rawName);
  if (!normalized || normalized.includes('bilinmeyen')) return null;

  const catalog = getHardwareCatalog(type);

  // 1. Önce birebir tam eşleşmeye bak (RTX 5070 vs RTX 5070 Ti karışmasın)
  const exact = catalog.find(
    (item) => normalizeHardwareName(item.normalizedName || item.name) === normalized,
  );
  if (exact) return exact;

  // 2. Donanım adının içinde geçen en uzun katalog kaydını seç
  const contained = catalog
    .map((item) => ({
      item,
      itemNorm: normalizeHardwareName(item.normalizedName || item.name),
    }))
    .filter(({ itemNorm }) => itemNorm.length > 0 && normalized.includes(itemNorm))
    .sort((a, b) => b.itemNorm.length - a.itemNorm.length);

  if (contained.length > 0) return contained[0].item;

  // 3. Son çare: katalog kaydının içinde geçen en kısa üst eşleşme
  const reverse = catalog
    .map((item) => ({
      item,
      itemNorm: normalizeHardwareName(item.normalizedName || item.name),
    }))
    .filter(({ itemNorm }) => itemNorm.includes(normalized))
    .sort((a, b) => a.itemNorm.length - b.itemNorm.length);

  return reverse[0]?.item ?? null;
}

/**
 * Anonim sistem telemetrisini Supabase telemetry tablosuna 1 kez UPSERT eder.
 * device_id çakışmasında yeni satır açmaz (ignoreDuplicates: true).
 */
export async function sendTelemetry(
  snapshot: SystemSnapshot,
  deviceId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: 'Sunucu bağlantısı yapılandırılmadı.' };
  }

  const appVersion = await getCurrentAppVersion();
  const primaryMonitor =
    snapshot.monitors.find((m) => m.isPrimary) ?? snapshot.monitors[0] ?? null;
  const matchedMonitor = primaryMonitor
    ? findMonitorCatalogMatch(primaryMonitor.name)
    : null;

  const payload: TelemetryPayload = {
    device_id: deviceId,
    os_version: snapshot.osVersion,
    cpu_name: snapshot.cpuName,
    gpu_name: snapshot.gpuName,
    gpus: snapshot.gpus,
    ram_gb: snapshot.ramTotalGb,
    app_version: appVersion,
    monitor_name: primaryMonitor?.name ?? null,
    monitor_resolution: primaryMonitor?.resolution ?? null,
    monitor_refresh_hz: primaryMonitor?.refreshHz ?? null,
    monitor_size_inch:
      primaryMonitor?.sizeInch ?? matchedMonitor?.sizeInch ?? null,
    monitor_panel: matchedMonitor?.panel ?? null,
    monitors: snapshot.monitors,
    ram_brand: snapshot.ramDetails?.brand ?? null,
    ram_model: snapshot.ramDetails?.model ?? null,
    ram_ddr_type: snapshot.ramDetails?.ddrType ?? null,
    ram_speed_mhz: snapshot.ramDetails?.speedMhz ?? null,
    ram_sticks: snapshot.ramDetails?.sticks ?? null,
  };

  // SELECT kapalı olduğu için güvenli UPSERT işlemi submit_telemetry RPC üzerinden yapılır
  const { error } = await supabase.rpc('submit_telemetry', {
    p_device_id: payload.device_id,
    p_os_version: payload.os_version,
    p_cpu_name: payload.cpu_name,
    p_gpu_name: payload.gpu_name,
    p_ram_gb: payload.ram_gb,
    p_app_version: payload.app_version,
    p_monitor_name: payload.monitor_name,
    p_monitor_resolution: payload.monitor_resolution,
    p_monitor_refresh_hz: payload.monitor_refresh_hz,
    p_monitor_size_inch: payload.monitor_size_inch,
    p_monitor_panel: payload.monitor_panel,
    p_monitors: payload.monitors,
    p_ram_brand: payload.ram_brand,
    p_ram_model: payload.ram_model,
    p_ram_ddr_type: payload.ram_ddr_type,
    p_ram_speed_mhz: payload.ram_speed_mhz,
    p_ram_sticks: payload.ram_sticks,
    p_gpus: payload.gpus,
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** Kullanıcı paylaşımı kapattığında yalnızca kendi device_id kaydını sunucudan siler */
export async function deleteTelemetry(
  deviceId: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: 'Sunucu bağlantısı yapılandırılmadı.' };
  }

  if (!deviceId.trim()) {
    return { ok: false, error: 'Geçersiz cihaz kimliği.' };
  }

  const { error } = await supabase.rpc('delete_telemetry', {
    p_device_id: deviceId.trim(),
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

/** ETag (If-None-Match) kullanarak yalnızca sunucuda değişen JSON dosyasını indirir */
async function fetchCatalogIfChanged<T>(
  url: string,
  cachedData: T[],
  prevEtag?: string,
): Promise<{ ok: true; data: T[]; etag?: string; changed: boolean } | { ok: false; status: number }> {
  const headers: HeadersInit = {};
  if (prevEtag && cachedData.length > 0) {
    headers['If-None-Match'] = prevEtag;
  }

  const res = await fetch(url, { cache: 'no-cache', headers });
  if (res.status === 304) {
    return { ok: true, data: cachedData, etag: prevEtag, changed: false };
  }
  if (!res.ok) {
    return { ok: false, status: res.status };
  }

  const parsed = (await res.json()) as T[];
  if (!Array.isArray(parsed)) {
    return { ok: false, status: 422 };
  }
  const etag = res.headers.get('etag') ?? undefined;
  return { ok: true, data: parsed, etag, changed: true };
}

/**
 * GitHub üzerindeki cpus.json, gpus.json, monitors.json ve rams.json dosyalarını
 * ETag (If-None-Match) ile kontrol eder; yalnızca değişen dosyaları indirir (304 = 0 byte).
 */
export async function refreshHardwareDatabase(
  baseUrl: string = DEFAULT_GITHUB_DATA_BASE_URL,
): Promise<{
  ok: boolean;
  cpuCount: number;
  gpuCount: number;
  monitorCount: number;
  ramCount: number;
  updatedFiles?: CatalogKey[];
  error?: string;
}> {
  try {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const current = loadHardwareCache();
    const prevEtags = current.etags ?? {};

    const [cpuRes, gpuRes, monRes, ramRes] = await Promise.all([
      fetchCatalogIfChanged<HardwareCatalogItem>(
        `${cleanBase}/cpus.json`,
        current.cpus,
        prevEtags.cpus,
      ),
      fetchCatalogIfChanged<HardwareCatalogItem>(
        `${cleanBase}/gpus.json`,
        current.gpus,
        prevEtags.gpus,
      ),
      fetchCatalogIfChanged<MonitorCatalogItem>(
        `${cleanBase}/monitors.json`,
        current.monitors,
        prevEtags.monitors,
      ),
      fetchCatalogIfChanged<RamCatalogItem>(
        `${cleanBase}/rams.json`,
        current.rams,
        prevEtags.rams,
      ),
    ]);

    if (!cpuRes.ok || !gpuRes.ok || !monRes.ok || !ramRes.ok) {
      const cpuStatus = cpuRes.ok ? 200 : cpuRes.status;
      const gpuStatus = gpuRes.ok ? 200 : gpuRes.status;
      const monStatus = monRes.ok ? 200 : monRes.status;
      const ramStatus = ramRes.ok ? 200 : ramRes.status;
      const isNotFound =
        cpuStatus === 404 ||
        gpuStatus === 404 ||
        monStatus === 404 ||
        ramStatus === 404;
      return {
        ok: false,
        cpuCount: 0,
        gpuCount: 0,
        monitorCount: 0,
        ramCount: 0,
        error: isNotFound
          ? 'Uzak GitHub deposunda en az bir liste bulunamadı (404). Yerleşik katalog kullanılıyor.'
          : `Donanım veritabanı indirilemedi (CPU: ${cpuStatus}, GPU: ${gpuStatus}, Monitör: ${monStatus}, RAM: ${ramStatus}).`,
      };
    }

    const updatedFiles: CatalogKey[] = [];
    if (cpuRes.changed) updatedFiles.push('cpus');
    if (gpuRes.changed) updatedFiles.push('gpus');
    if (monRes.changed) updatedFiles.push('monitors');
    if (ramRes.changed) updatedFiles.push('rams');

    const nextCache: CachedHardwareDb = {
      cpus: cpuRes.data,
      gpus: gpuRes.data,
      monitors: monRes.data,
      rams: ramRes.data,
      etags: {
        cpus: cpuRes.etag ?? prevEtags.cpus,
        gpus: gpuRes.etag ?? prevEtags.gpus,
        monitors: monRes.etag ?? prevEtags.monitors,
        rams: ramRes.etag ?? prevEtags.rams,
      },
      updatedAt: new Date().toISOString(),
      source: 'cache',
    };

    memoryHardwareCache = nextCache;
    if (updatedFiles.length > 0 || current.source !== 'cache') {
      localStorage.setItem(HARDWARE_CACHE_KEY, JSON.stringify(nextCache));
    }

    return {
      ok: true,
      cpuCount: nextCache.cpus.length,
      gpuCount: nextCache.gpus.length,
      monitorCount: nextCache.monitors.length,
      ramCount: nextCache.rams.length,
      updatedFiles,
    };
  } catch (err) {
    return {
      ok: false,
      cpuCount: 0,
      gpuCount: 0,
      monitorCount: 0,
      ramCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
