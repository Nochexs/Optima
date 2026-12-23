import { invoke } from '@tauri-apps/api/core';
import defaultCpuCatalog from '../data/cpus.json';
import defaultGpuCatalog from '../data/gpus.json';
import { addReportedHardware } from './storageService';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { getCurrentAppVersion } from './updateService';
import type {
  HardwareCatalogItem,
  HardwareDatabaseStatus,
  HardwareType,
  SystemSnapshot,
  TelemetryPayload,
  TempUnit,
  UserProfile,
} from '../types';

const HARDWARE_CACHE_KEY = 'optima_hardware_db_cache_v1';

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
  gpuName: 'NVIDIA GeForce RTX 3060',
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
  sensors: {
    status: 'sidecar_unavailable',
    cpuTempC: null,
    gpuTempC: null,
    cpuVoltageV: null,
    smartDisks: [],
  },
};

interface CachedHardwareDb {
  cpus: HardwareCatalogItem[];
  gpus: HardwareCatalogItem[];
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
      if (Array.isArray(parsed.cpus) && Array.isArray(parsed.gpus)) {
        memoryHardwareCache = {
          cpus: parsed.cpus,
          gpus: parsed.gpus,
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

/** Donanım veritabanı özet bilgisini (sayı ve kaynak) döndürür */
export function getHardwareDatabaseStatus(): HardwareDatabaseStatus {
  const db = loadHardwareCache();
  return {
    cpuCount: db.cpus.length,
    gpuCount: db.gpus.length,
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

/** Katalogda bulunmayan CPU/GPU bilgisini RPC ile Supabase'e bildirir */
export async function reportMissingHardware(
  hwType: HardwareType,
  rawName: string,
): Promise<{ ok: boolean; normalizedName: string; error?: string }> {
  const normalizedName = normalizeHardwareName(rawName);

  if (!isSupabaseConfigured()) {
    return {
      ok: false,
      normalizedName,
      error: 'Sunucu bağlantısı yapılandırılmadı.',
    };
  }

  if (!rawName.trim() || !normalizedName || normalizedName.includes('bilinmeyen')) {
    return { ok: false, normalizedName, error: 'Geçersiz donanım adı.' };
  }

  const { error } = await supabase.rpc('report_missing_hardware', {
    p_hw_type: hwType,
    p_raw_name: rawName.trim(),
    p_normalized_name: normalizedName,
  });

  if (error) return { ok: false, normalizedName, error: error.message };
  return { ok: true, normalizedName };
}

/**
 * Mevcut sistemdeki CPU ve GPU'yu yerel katalogla karşılaştırır.
 * Listede yoksa, consent === true ise ve user.json.reported_hardware içinde henüz yoksa
 * Supabase RPC'yi çağırır ve başarılı olunca user.json'ı günceller.
 */
export async function checkAndReportMissingHardware(
  snapshot: SystemSnapshot,
  profile: UserProfile,
): Promise<UserProfile> {
  if (profile.consent !== true || !isSupabaseConfigured()) {
    return profile;
  }

  let updatedProfile = profile;
  const targets: Array<{ type: HardwareType; rawName: string }> = [
    { type: 'cpu', rawName: snapshot.cpuName },
    { type: 'gpu', rawName: snapshot.gpuName },
  ];

  for (const target of targets) {
    const normalized = normalizeHardwareName(target.rawName);
    if (!normalized || normalized.includes('bilinmeyen')) continue;

    const existsInCatalog = findCatalogMatch(target.type, target.rawName) !== null;
    if (existsInCatalog) continue;

    if (updatedProfile.reported_hardware.includes(normalized)) continue;

    const result = await reportMissingHardware(target.type, target.rawName);
    if (result.ok) {
      updatedProfile = await addReportedHardware(result.normalizedName);
    }
  }

  return updatedProfile;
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

  const payload: TelemetryPayload = {
    device_id: deviceId,
    os_version: snapshot.osVersion,
    cpu_name: snapshot.cpuName,
    gpu_name: snapshot.gpuName,
    ram_gb: snapshot.ramTotalGb,
    app_version: appVersion,
  };

  // SELECT kapalı olduğu için güvenli UPSERT işlemi submit_telemetry RPC üzerinden yapılır
  const { error } = await supabase.rpc('submit_telemetry', {
    p_device_id: payload.device_id,
    p_os_version: payload.os_version,
    p_cpu_name: payload.cpu_name,
    p_gpu_name: payload.gpu_name,
    p_ram_gb: payload.ram_gb,
    p_app_version: payload.app_version,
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

/**
 * GitHub üzerindeki güncel cpus.json ve gpus.json dosyalarını indirip
 * yerel önbelleğe kaydeder (manuel / isteğe bağlı güncelleme).
 */
export async function refreshHardwareDatabase(
  baseUrl: string = DEFAULT_GITHUB_DATA_BASE_URL,
): Promise<{ ok: boolean; cpuCount: number; gpuCount: number; error?: string }> {
  try {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const [cpuRes, gpuRes] = await Promise.all([
      fetch(`${cleanBase}/cpus.json`, { cache: 'no-store' }),
      fetch(`${cleanBase}/gpus.json`, { cache: 'no-store' }),
    ]);

    if (!cpuRes.ok || !gpuRes.ok) {
      const isNotFound = cpuRes.status === 404 || gpuRes.status === 404;
      return {
        ok: false,
        cpuCount: 0,
        gpuCount: 0,
        error: isNotFound
          ? 'Uzak GitHub deposu henüz yayınlanmadı (404). Yerleşik katalog kullanılıyor.'
          : `Donanım veritabanı indirilemedi (CPU: ${cpuRes.status}, GPU: ${gpuRes.status}).`,
      };
    }

    const cpus = (await cpuRes.json()) as HardwareCatalogItem[];
    const gpus = (await gpuRes.json()) as HardwareCatalogItem[];

    if (!Array.isArray(cpus) || !Array.isArray(gpus)) {
      return {
        ok: false,
        cpuCount: 0,
        gpuCount: 0,
        error: 'İndirilen JSON formatı geçersiz.',
      };
    }

    const nextCache: CachedHardwareDb = {
      cpus,
      gpus,
      updatedAt: new Date().toISOString(),
      source: 'cache',
    };

    memoryHardwareCache = nextCache;
    localStorage.setItem(HARDWARE_CACHE_KEY, JSON.stringify(nextCache));

    return { ok: true, cpuCount: cpus.length, gpuCount: gpus.length };
  } catch (err) {
    return {
      ok: false,
      cpuCount: 0,
      gpuCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
