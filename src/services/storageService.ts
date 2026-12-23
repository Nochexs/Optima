import { invoke } from '@tauri-apps/api/core';
import type { LanguageCode, UserProfile, UserSettings } from '../types';

const WEB_FALLBACK_KEY = 'optima_user_json_v1';

/** Sistem diline göre varsayılan dili seçer: Türkçe ise 'tr', diğer tüm dillerde 'en' */
export function detectSystemLanguage(): LanguageCode {
  if (typeof navigator === 'undefined') return 'en';
  const lang = (navigator.language || navigator.languages?.[0] || '').toLowerCase();
  return lang.startsWith('tr') ? 'tr' : 'en';
}

/** Varsayılan kullanıcı ayarları */
export const DEFAULT_USER_SETTINGS: UserSettings = {
  language: detectSystemLanguage(),
  checkUpdatesOnLaunch: true,
  autoStart: false,
  pollingIntervalMs: 2000,
  tempUnit: 'C',
  theme: 'dark',
  cardDensity: 'comfortable',
  showMonitors: true,
  showDisks: true,
};

/** Tauri çalışma ortamında olup olmadığını kontrol eder */
function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Yeni bir cihaz UUID'si üretir */
function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `optima-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** İlk açılış için varsayılan user.json nesnesi üretir */
export function createDefaultUserProfile(): UserProfile {
  return {
    device_id: generateDeviceId(),
    consent: null,
    desktop_shortcut_prompted: false,
    reported_hardware: [],
    settings: { ...DEFAULT_USER_SETTINGS },
  };
}

/** Eksik veya bozuk alanları varsayılanlarla tamamlayarak güvenli profil döndürür */
function sanitizeUserProfile(raw: Partial<UserProfile> | null | undefined): UserProfile {
  const fallback = createDefaultUserProfile();
  if (!raw || typeof raw !== 'object') return fallback;

  const rawSettings = (raw.settings ?? {}) as Partial<UserSettings>;

  return {
    device_id:
      typeof raw.device_id === 'string' && raw.device_id.trim().length > 0
        ? raw.device_id.trim()
        : fallback.device_id,
    consent: typeof raw.consent === 'boolean' ? raw.consent : null,
    desktop_shortcut_prompted:
      typeof raw.desktop_shortcut_prompted === 'boolean'
        ? raw.desktop_shortcut_prompted
        : false,
    reported_hardware: Array.isArray(raw.reported_hardware)
      ? raw.reported_hardware.filter((x): x is string => typeof x === 'string')
      : [],
    settings: {
      language:
        rawSettings.language === 'tr' || rawSettings.language === 'en'
          ? rawSettings.language
          : detectSystemLanguage(),
      checkUpdatesOnLaunch:
        typeof rawSettings.checkUpdatesOnLaunch === 'boolean'
          ? rawSettings.checkUpdatesOnLaunch
          : DEFAULT_USER_SETTINGS.checkUpdatesOnLaunch,
      autoStart:
        typeof rawSettings.autoStart === 'boolean'
          ? rawSettings.autoStart
          : DEFAULT_USER_SETTINGS.autoStart,
      pollingIntervalMs:
        typeof rawSettings.pollingIntervalMs === 'number' &&
        rawSettings.pollingIntervalMs >= 500
          ? rawSettings.pollingIntervalMs
          : DEFAULT_USER_SETTINGS.pollingIntervalMs,
      tempUnit: rawSettings.tempUnit === 'F' ? 'F' : 'C',
      theme: rawSettings.theme === 'light' ? 'light' : 'dark',
      cardDensity:
        rawSettings.cardDensity === 'compact' ? 'compact' : 'comfortable',
      showMonitors:
        typeof rawSettings.showMonitors === 'boolean'
          ? rawSettings.showMonitors
          : DEFAULT_USER_SETTINGS.showMonitors,
      showDisks:
        typeof rawSettings.showDisks === 'boolean'
          ? rawSettings.showDisks
          : DEFAULT_USER_SETTINGS.showDisks,
    },
  };
}

/**
 * %APPDATA%\com.optima.app\user.json dosyasını okur.
 * Dosya yoksa varsayılan profili oluşturup diske yazar.
 */
export async function loadUserProfile(): Promise<{
  profile: UserProfile;
  isFirstRun: boolean;
}> {
  let rawText: string | null = null;

  try {
    if (isTauriRuntime()) {
      rawText = await invoke<string | null>('read_user_file');
    } else {
      rawText = localStorage.getItem(WEB_FALLBACK_KEY);
    }
  } catch (err) {
    console.error('user.json okunurken hata oluştu:', err);
  }

  // Dosya ilk kez oluşturuluyorsa varsayılanı diske yaz
  if (!rawText) {
    const created = createDefaultUserProfile();
    await saveUserProfile(created);
    return { profile: created, isFirstRun: true };
  }

  try {
    const parsed = JSON.parse(rawText) as Partial<UserProfile>;
    const profile = sanitizeUserProfile(parsed);
    return { profile, isFirstRun: profile.consent === null };
  } catch {
    // Bozuk JSON durumunda uygulamayı kilitlemeden yeniden oluştur
    const recreated = createDefaultUserProfile();
    await saveUserProfile(recreated);
    return { profile: recreated, isFirstRun: true };
  }
}

/** user.json dosyasını güvenli şekilde diske yazar */
export async function saveUserProfile(profile: UserProfile): Promise<void> {
  const serialized = JSON.stringify(profile, null, 2);

  if (isTauriRuntime()) {
    await invoke<void>('write_user_file', { content: serialized });
    return;
  }

  localStorage.setItem(WEB_FALLBACK_KEY, serialized);
}

/** Mevcut user.json profilini güvenli bir güncelleme fonksiyonuyla değiştirip kaydeder */
export async function updateUserProfile(
  updater: (current: UserProfile) => UserProfile,
): Promise<UserProfile> {
  const { profile } = await loadUserProfile();
  const next = sanitizeUserProfile(updater(profile));
  await saveUserProfile(next);
  return next;
}

/** Yalnızca settings alt alanını güncelleyip user.json'ı kaydeder */
export async function updateUserSettings(
  partial: Partial<UserSettings>,
): Promise<UserProfile> {
  return updateUserProfile((current) => ({
    ...current,
    settings: {
      ...current.settings,
      ...partial,
    },
  }));
}

/** Bildirilen eksik donanım adını tekrar etmeyecek şekilde reported_hardware dizisine ekler */
export async function addReportedHardware(
  normalizedName: string,
): Promise<UserProfile> {
  return updateUserProfile((current) => {
    if (current.reported_hardware.includes(normalizedName)) return current;
    return {
      ...current,
      reported_hardware: [...current.reported_hardware, normalizedName],
    };
  });
}
