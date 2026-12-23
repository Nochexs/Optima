// Uygulama genelinde kullanılan TypeScript arayüzleri

export type PageId = 'dashboard' | 'health' | 'upgrades' | 'settings';

export type HardwareType = 'cpu' | 'gpu';

export type UpdateMode = 'upgrade' | 'rollback' | 'none';

export type TempUnit = 'C' | 'F';

export type ThemeMode = 'dark' | 'light';

export interface DiskInfo {
  name: string;
  mountPoint: string;
  fileSystem: string;
  kind: string;
  totalGb: number;
  availableGb: number;
  usedPercent: number;
}

export interface SmartDiskHealth {
  device: string;
  healthPercent: number | null;
  tempC: number | null;
  status: string;
}

export interface SensorSnapshot {
  status: 'ok' | 'sidecar_unavailable' | 'sidecar_error' | string;
  cpuTempC: number | null;
  gpuTempC: number | null;
  cpuVoltageV: number | null;
  smartDisks: SmartDiskHealth[];
}

export interface SystemSnapshot {
  osVersion: string;
  cpuName: string;
  cpuPhysicalCores: number;
  cpuCores: number;
  cpuUsagePercent: number;
  ramTotalGb: number;
  ramUsedGb: number;
  gpuName: string;
  disks: DiskInfo[];
  sensors: SensorSnapshot;
}

export interface HardwareCatalogItem {
  id: string;
  brand: string;
  name: string;
  normalizedName: string;
  tier: 'entry' | 'mid' | 'high' | 'enthusiast';
  score: number;
  releaseYear: number;
}

export interface HardwareDatabaseStatus {
  cpuCount: number;
  gpuCount: number;
  updatedAt: string | null;
  source: 'cache' | 'bundled';
}

export interface AppUpdateRecord {
  id: string;
  version: string;
  title: string;
  changelog: string;
  download_url: string;
  is_mandatory: boolean;
  blocked_versions: string[];
  created_at: string;
}

export interface UpdateProgressPayload {
  downloaded: number;
  total: number;
}

export interface UpdateCheckResult {
  mode: UpdateMode;
  currentVersion: string;
  hasUpdate: boolean;
  isHotfix?: boolean;
  isBlocked: boolean;
  isMandatory: boolean;
  latest: AppUpdateRecord | null;
  error?: string;
}

export interface TelemetryPayload {
  device_id: string;
  os_version: string;
  cpu_name: string;
  gpu_name: string;
  ram_gb: number;
  app_version: string;
}

/** user.json içindeki kullanıcı ayarları şeması */
export interface UserSettings {
  checkUpdatesOnLaunch: boolean;
  autoStart: boolean;
  pollingIntervalMs: number;
  tempUnit: TempUnit;
  theme: ThemeMode;
}

/** %APPDATA%\com.optima.app\user.json dosya şeması */
export interface UserProfile {
  device_id: string;
  consent: boolean | null;
  desktop_shortcut_prompted: boolean;
  reported_hardware: string[];
  settings: UserSettings;
}
