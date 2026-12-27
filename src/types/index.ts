// Uygulama genelinde kullanılan TypeScript arayüzleri

export type PageId =
  | 'dashboard'
  | 'health'
  | 'display'
  | 'upgrades'
  | 'benchmark'
  | 'feedback'
  | 'settings';

export type FeedbackType = 'bug' | 'suggestion';

export type HardwareType = 'cpu' | 'gpu' | 'monitor';

export type UpdateMode = 'upgrade' | 'rollback' | 'none';

export type TempUnit = 'C' | 'F';

export type LanguageCode = 'tr' | 'en';

export type ThemeMode = 'dark' | 'light' | 'midnight' | 'forest';

export type CardDensity = 'comfortable' | 'compact';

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
  gpuFanPercent: number | null;
  gpuFanRpm: number | null;
  gpuUsagePercent: number | null;
  gpuMemUsedGb: number | null;
  gpuMemTotalGb: number | null;
  cpuVoltageV: number | null;
  smartDisks: SmartDiskHealth[];
}

export type MonitorFeatureKey =
  | 'brightness'
  | 'contrast'
  | 'sharpness'
  | 'volume'
  | 'colorPreset'
  | 'inputSource'
  | 'powerMode';

export interface MonitorControlRange {
  current: number;
  min: number;
  max: number;
}

export interface MonitorControlState {
  index: number;
  name: string;
  supported: boolean;
  brightness: MonitorControlRange | null;
  contrast: MonitorControlRange | null;
  sharpness: MonitorControlRange | null;
  volume: MonitorControlRange | null;
  colorPreset: number | null;
  inputSource: number | null;
  powerMode: number | null;
}

export interface MonitorInfo {
  name: string;
  width: number;
  height: number;
  resolution: string;
  refreshHz: number;
  sizeInch: number | null;
  isPrimary: boolean;
}

export interface AppUsage {
  cpuPercent: number;
  ramMb: number;
  gpuPercent: number | null;
}

export interface RamDetails {
  brand: string | null;
  model: string | null;
  ddrType: string | null;
  speedMhz: number | null;
  sticks: number;
}

export interface RamCatalogItem {
  id: string;
  brand: string;
  name: string;
  normalizedName: string;
  ddrType: 'DDR4' | 'DDR5' | string;
  capacityGb: number;
  speedMhz: number;
  cl: number;
  score: number;
}

export interface GpuInfo {
  name: string;
  kind: 'dedicated' | 'integrated' | string;
}

export interface BatteryInfo {
  chargePercent: number;
  isCharging: boolean;
  isPluggedIn: boolean;
  status: 'charging' | 'discharging' | 'full' | 'ac' | string;
  healthPercent: number | null;
  designCapacityMwh: number | null;
  fullChargeCapacityMwh: number | null;
  cycleCount: number | null;
  timeRemainingMin: number | null;
}

export interface SystemSnapshot {
  osVersion: string;
  cpuName: string;
  cpuPhysicalCores: number;
  cpuCores: number;
  cpuUsagePercent: number;
  ramTotalGb: number;
  ramUsedGb: number;
  ramDetails: RamDetails | null;
  gpuName: string;
  gpus: GpuInfo[];
  disks: DiskInfo[];
  monitors: MonitorInfo[];
  battery: BatteryInfo | null;
  appUsage: AppUsage;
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

export interface MonitorCatalogItem {
  id: string;
  brand: string;
  name: string;
  normalizedName: string;
  resolution: string;
  refreshHz: number;
  panel: string;
  sizeInch: number;
}

export interface HardwareDatabaseStatus {
  cpuCount: number;
  gpuCount: number;
  monitorCount: number;
  ramCount: number;
  updatedAt: string | null;
  source: 'cache' | 'bundled';
}

export interface AppUpdateRecord {
  id: string;
  version: string;
  title: string;
  changelog: string;
  changelog_tr?: string | null;
  changelog_en?: string | null;
  download_url: string;
  is_mandatory: boolean;
  blocked_versions: string[];
  build_hash?: string | null;
  hotfix_notes?: string | null;
  created_at: string;
}

export interface UpdateProgressPayload {
  downloaded: number;
  total: number;
}

export interface AppHotfixRecord {
  id: string;
  version: string;
  build_number?: number | null;
  build_hash: string | null;
  title_tr: string;
  title_en: string;
  notes_tr: string;
  notes_en: string;
  download_url: string;
  created_at: string;
}

export interface UpdateCheckResult {
  mode: UpdateMode;
  currentVersion: string;
  hasUpdate: boolean;
  isHotfix?: boolean;
  hotfix?: AppHotfixRecord | null;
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
  gpus: GpuInfo[];
  ram_gb: number;
  app_version: string;
  monitor_name: string | null;
  monitor_resolution: string | null;
  monitor_refresh_hz: number | null;
  monitor_size_inch: number | null;
  monitor_panel: string | null;
  monitors: MonitorInfo[];
  ram_brand: string | null;
  ram_model: string | null;
  ram_ddr_type: string | null;
  ram_speed_mhz: number | null;
  ram_sticks: number | null;
}

/** user.json içindeki kullanıcı ayarları şeması */
export interface UserSettings {
  language: LanguageCode;
  theme: ThemeMode;
  checkUpdatesOnLaunch: boolean;
  pollingIntervalMs: number;
  tempUnit: TempUnit;
  cardDensity: CardDensity;
  showMonitors: boolean;
  showDisks: boolean;
}

export interface BenchmarkProgress {
  stage: 'cpu_single' | 'cpu_multi' | 'ram' | 'disk' | 'gpu' | 'done' | string;
  percent: number;
}

export interface DiskBenchResult {
  mountPoint: string;
  name: string;
  kind: string;
  writeMbS: number;
  readMbS: number;
  score: number;
  fileMb: number;
}

export interface SystemBenchResult {
  profileLabel: string;
  cpuSingleScore: number;
  cpuSingleOpsPerSec: number;
  cpuMultiScore: number;
  cpuMultiOpsPerSec: number;
  cpuThreadsUsed: number;
  ramScore: number;
  ramBandwidthGbS: number;
  ramBufferMb: number;
  diskScore: number;
  diskWriteMbS: number;
  diskReadMbS: number;
  diskFileMb: number;
  diskResults?: DiskBenchResult[];
  durationSec: number;
  completedAt: string;
}

export interface BenchmarkResult extends SystemBenchResult {
  overallScore: number;
  gpuScore: number;
  gpuAvgFps: number;
  gpuLow1Fps: number;
  gpuTriangles: number;
  gpuRenderer?: string | null;
  gpuStages?: Array<{
    id: 'light' | 'standard' | 'heavy';
    label: string;
    avgFps: number;
    low1Fps: number;
    avgFrameMs: number;
    score: number;
  }>;
}

/** %APPDATA%\com.optima.app\user.json dosya şeması */
export interface UserProfile {
  device_id: string;
  consent: boolean | null;
  desktop_shortcut_prompted: boolean;
  settings: UserSettings;
}
