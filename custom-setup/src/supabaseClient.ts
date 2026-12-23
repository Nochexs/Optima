import { createClient } from '@supabase/supabase-js';

// .env dosyasından Supabase proje bilgilerini oku
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(
  supabaseUrl ?? 'https://placeholder.supabase.co',
  supabaseAnonKey ?? 'placeholder-anon-key',
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  },
);

export interface LatestReleaseInfo {
  version: string;
  title: string;
  download_url: string;
}

/** Supabase app_updates tablosundan en güncel Optima-Update.exe linkini çeker */
export async function fetchLatestInstallerInfo(): Promise<LatestReleaseInfo> {
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Supabase ortam değişkenleri (.env) eksik.');
  }

  const { data, error } = await supabase
    .from('app_updates')
    .select('version, title, download_url')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Sürüm bilgisi alınamadı: ${error.message}`);
  }

  if (!data || !data.download_url) {
    throw new Error('Supabase app_updates tablosunda geçerli indirme linki bulunamadı.');
  }

  return data as LatestReleaseInfo;
}
