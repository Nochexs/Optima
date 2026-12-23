import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import type {
  AppHotfixRecord,
  AppUpdateRecord,
  LanguageCode,
  UpdateCheckResult,
  UpdateMode,
} from '../types';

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

/** Sunucu app_updates ve app_hotfixes tablolarından en güncel sürüm/derleme kaydını kontrol eder */
export async function checkForUpdates(
  explicitCurrentVersion?: string,
  lang: LanguageCode = 'tr',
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
      error: 'Sunucu bağlantısı yapılandırılmadı.',
    };
  }

  const { data, error } = await supabase
    .from('app_updates')
    .select(
      'id, version, title, changelog, changelog_tr, changelog_en, download_url, is_mandatory, blocked_versions, build_hash, hotfix_notes, created_at',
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
  let hotfixRecord: AppHotfixRecord | null = null;

  // Sürüm numarası aynıysa ayrı app_hotfixes tablosundan + GitHub digest ile ufak derleme kontrolü yap
  if (
    mode === 'none' &&
    compareVersions(latest.version, currentVersion) === 0 &&
    isTauriRuntime()
  ) {
    try {
      const [{ data: hfData }, localHash] = await Promise.all([
        supabase
          .from('app_hotfixes')
          .select(
            'id, version, build_hash, title_tr, title_en, notes_tr, notes_en, download_url, created_at',
          )
          .eq('version', currentVersion)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        invoke<string>('get_current_exe_sha256'),
      ]);

      hotfixRecord = (hfData as AppHotfixRecord | null) ?? null;

      const remoteHash = hotfixRecord?.build_hash?.trim()
        ? hotfixRecord.build_hash.trim()
        : await invoke<string | null>('get_remote_exe_sha256', {
            downloadUrl: hotfixRecord?.download_url || latest.download_url,
          });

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

  const hotfixTitle = hotfixRecord
    ? lang === 'en'
      ? hotfixRecord.title_en
      : hotfixRecord.title_tr
    : lang === 'en'
      ? `${latest.title} (New Build)`
      : `${latest.title} (Yeni Derleme)`;

  const hotfixNotes = hotfixRecord
    ? (lang === 'en' ? hotfixRecord.notes_en : hotfixRecord.notes_tr)
    : latest.changelog;

  return {
    mode,
    currentVersion,
    hasUpdate: mode !== 'none',
    isHotfix,
    hotfix: hotfixRecord,
    isBlocked,
    isMandatory: latest.is_mandatory || isBlocked,
    latest: isHotfix
      ? {
          ...latest,
          title: hotfixTitle,
          changelog: (hotfixNotes || latest.changelog).replace(/\\n/g, '\n'),
          download_url: hotfixRecord?.download_url || latest.download_url,
        }
      : {
          ...latest,
          changelog: (latest.changelog || '').replace(/\\n/g, '\n'),
        },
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
