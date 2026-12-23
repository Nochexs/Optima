import type { FeedbackType } from '../types';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import { getCurrentAppVersion } from './updateService';

/** Hata bildirimi veya öneriyi ilgili ayrı Supabase tablosuna (RPC ile) gönderir */
export async function submitBugReport(
  title: string,
  description: string,
  reportType: FeedbackType = 'bug',
  osVersion?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isSupabaseConfigured()) {
    return { ok: false, error: 'Sunucu bağlantısı yapılandırılmadı.' };
  }

  const trimmedTitle = title.trim();
  const trimmedDesc = description.trim();

  if (trimmedTitle.length < 3) {
    return { ok: false, error: 'Başlık en az 3 karakter olmalıdır.' };
  }
  if (trimmedDesc.length < 5) {
    return { ok: false, error: 'Konu en az 5 karakter olmalıdır.' };
  }

  const appVersion = await getCurrentAppVersion();
  const rpcName =
    reportType === 'suggestion' ? 'submit_suggestion' : 'submit_bug_report';

  const { error } = await supabase.rpc(rpcName, {
    p_title: trimmedTitle,
    p_description: trimmedDesc,
    p_app_version: appVersion,
    p_os_version: osVersion ?? null,
  });

  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
