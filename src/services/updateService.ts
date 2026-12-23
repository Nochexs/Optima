import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import type { AppUpdateRecord, UpdateCheckResult, UpdateMode } from '../types';

export const CURRENT_APP_VERSION = '1.0.0';

/** Tauri çalışma ortamında olup olmadığını kontrol eder */
function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Sürüm metnini karşılaştırma için temizler (başındaki v/V önekini kaldırır) */
function cleanVersion(version: string): string {
  return version.trim().replace(/^v/i, '');
}

/** Uygulamanın mevcut sürümünü Tauri API'den okur (web önizlemede varsayılan döner) */
export async function getCurrentAppVersion(): Promise<string> {
  if (!isTauriRuntime()) return CURRENT_APP_VERSION;
  try {
    return await getVersion();
  } catch {
    return CURRENT_APP_VERSION;
  }
}

/** Semver sürümlerini karşılaştırır: a > b => 1, a < b => -1, eşitse 0 */
export function compareVersions(a: string, b: string): number {
  const pa = cleanVersion(a).split('.').map(Number);
  const pb = cleanVersion(b).split('.').map(Number);
  const len = Math.max(pa.length, pb.length);

  for (let i = 0; i < len; i++) {
    const na = Number.isFinite(pa[i]) ? pa[i] : 0;
    const nb = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (na > nb) return 1;
    if (na < nb) return -1;
  }
  return 0;
}

/**
 * Mevcut sürüm, uzak sürüm ve engellenen sürümlere göre güncelleme modunu belirler:
 * - current blocked_versions içindeyse "rollback"
 * - remote > current ise "upgrade"
 * - aksi halde "none"
 */
export function getUpdateMode(
  current: string,
  remote: string,
  blockedVersions: string[] = [],
): UpdateMode {
  const normalizedCurrent = cleanVersion(current);
  const isBlocked = blockedVersions.some(
    (v) => cleanVersion(v) === normalizedCurrent,
  );

  if (isBlocked) return 'rollback';
  if (compareVersions(remote, current) > 0) return 'upgrade';
  return 'none';
}

/** Supabase app_updates tablosundan en güncel sürüm kaydını kontrol eder */
export async function checkForUpdates(
  explicitCurrentVersion?: string,
): Promise<UpdateCheckResult> {
  const currentVersion = explicitCurrentVersion ?? (await getCurrentAppVersion());

  if (!isSupabaseConfigured()) {
    return {
      mode: 'none',
      currentVersion,
      hasUpdate: false,
      isBlocked: false,
      isMandatory: false,
      latest: null,
      error: 'Supabase bağlantısı yapılandırılmadı.',
    };
  }

  const { data, error } = await supabase
    .from('app_updates')
    .select(
      'id, version, title, changelog, download_url, is_mandatory, blocked_versions, created_at',
    )
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    return {
      mode: 'none',
      currentVersion,
      hasUpdate: false,
      isBlocked: false,
      isMandatory: false,
      latest: null,
      error: error.message,
    };
  }

  if (!data) {
    return {
      mode: 'none',
      currentVersion,
      hasUpdate: false,
      isBlocked: false,
      isMandatory: false,
      latest: null,
    };
  }

  const latest = data as AppUpdateRecord;
  const blocked = Array.isArray(latest.blocked_versions)
    ? latest.blocked_versions
    : [];
  let mode = getUpdateMode(currentVersion, latest.version, blocked);
  let isHotfix = false;

  // Sürüm numarası aynı olsa bile (ör. v1.0.0 UI düzeltmesi) GitHub'daki SHA-256 farklıysa güncelleme algıla
  if (
    mode === 'none' &&
    compareVersions(latest.version, currentVersion) === 0 &&
    isTauriRuntime()
  ) {
    try {
      const [localHash, remoteHash] = await Promise.all([
        invoke<string>('get_current_exe_sha256'),
        invoke<string | null>('get_remote_exe_sha256', {
          downloadUrl: latest.download_url,
        }),
      ]);

      if (
        remoteHash &&
        localHash &&
        remoteHash.toLowerCase() !== localHash.toLowerCase()
      ) {
        mode = 'upgrade';
        isHotfix = true;
      }
    } catch {
      // Hash kontrolü başarısız olursa mevcut davranışı koru (kilitleme)
    }
  }

  const isBlocked = mode === 'rollback';

  return {
    mode,
    currentVersion,
    hasUpdate: mode !== 'none',
    isHotfix,
    isBlocked,
    isMandatory: latest.is_mandatory || isBlocked,
    latest: isHotfix
      ? {
          ...latest,
          title: `${latest.title} (Yeni Derleme)`,
          changelog:
            latest.changelog ||
            'Aynı sürüm numarası altında yeni bir arayüz/hata düzeltmesi yayınlandı.',
        }
      : latest,
  };
}

/** Rust backend'den HTTP HEAD ile uzak dosyanın byte boyutunu çeker */
export async function getUpdateFileSize(url: string): Promise<number> {
  if (!isTauriRuntime()) {
    throw new Error('Dosya boyutu yalnızca Tauri masaüstü uygulamasında okunabilir.');
  }
  return invoke<number>('get_update_file_size', { url });
}

/** Rust backend'de stream indirmeyi başlatır ve bitince kurulumu çalıştırır */
export async function downloadAndRunUpdate(url: string): Promise<void> {
  if (!isTauriRuntime()) {
    throw new Error('Güncelleme indirme yalnızca Tauri masaüstü uygulamasında çalışır.');
  }
  await invoke<void>('download_and_run_update', { url });
}
