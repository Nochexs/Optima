-- Optima başlangıç veritabanı şeması (GitHub açık kaynak yedeği)
-- Bu dosya Supabase üzerinde uygulanan init_optima_schema migration'ı ile birebir aynıdır.

-- 1. Uygulama güncellemeleri tablosu (herkese salt okunur)
CREATE TABLE IF NOT EXISTS public.app_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  changelog TEXT NOT NULL DEFAULT '',
  changelog_tr TEXT,
  changelog_en TEXT,
  download_url TEXT NOT NULL,
  is_mandatory BOOLEAN NOT NULL DEFAULT false,
  blocked_versions TEXT[] NOT NULL DEFAULT '{}',
  build_hash TEXT,
  hotfix_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_updates ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.app_updates FROM anon, authenticated;
GRANT SELECT ON public.app_updates TO anon, authenticated;

DROP POLICY IF EXISTS "app_updates_public_select" ON public.app_updates;
CREATE POLICY "app_updates_public_select"
  ON public.app_updates
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- Test amaçlı başlangıç v1.0.0 kaydı
INSERT INTO public.app_updates (version, title, changelog, download_url, is_mandatory, blocked_versions)
VALUES (
  '1.0.0',
  'Optima v1.0.0 İlk Sürüm',
  'Temel donanım analizi, sağlık kontrolü, yükseltme önerileri ve güncelleme altyapısı eklendi.',
  'https://github.com/optima-app/optima/releases/tag/v1.0.0',
  false,
  '{}'
)
ON CONFLICT (version) DO NOTHING;

-- 2. Anonim telemetri tablosu (anon yalnızca INSERT/UPSERT, SELECT kapalı)
CREATE TABLE IF NOT EXISTS public.telemetry (
  device_id TEXT PRIMARY KEY,
  os_version TEXT NOT NULL,
  cpu_name TEXT NOT NULL,
  gpu_name TEXT NOT NULL,
  ram_gb NUMERIC(6, 2) NOT NULL CHECK (ram_gb >= 0),
  app_version TEXT NOT NULL,
  monitor_name TEXT,
  monitor_resolution TEXT,
  monitor_refresh_hz INTEGER,
  monitor_size_inch NUMERIC(4, 1),
  monitor_panel TEXT,
  monitors JSONB NOT NULL DEFAULT '[]'::jsonb,
  ram_brand TEXT,
  ram_model TEXT,
  ram_ddr_type TEXT,
  ram_speed_mhz INTEGER,
  ram_sticks INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.telemetry ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.telemetry FROM anon, authenticated;
GRANT INSERT, UPDATE ON public.telemetry TO anon, authenticated;

DROP POLICY IF EXISTS "telemetry_anon_insert" ON public.telemetry;
CREATE POLICY "telemetry_anon_insert"
  ON public.telemetry
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (length(trim(device_id)) > 0);

DROP POLICY IF EXISTS "telemetry_anon_update" ON public.telemetry;
CREATE POLICY "telemetry_anon_update"
  ON public.telemetry
  FOR UPDATE
  TO anon, authenticated
  USING (false)
  WITH CHECK (length(trim(device_id)) > 0);

-- 3. Eksik donanım bildirimleri tablosu (doğrudan erişim kapalı)
CREATE TABLE IF NOT EXISTS public.missing_hardware (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  hw_type TEXT NOT NULL CHECK (hw_type IN ('cpu', 'gpu')),
  raw_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  report_count INTEGER NOT NULL DEFAULT 1 CHECK (report_count >= 1),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'added', 'ignored')),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT missing_hardware_unique_hw UNIQUE (hw_type, normalized_name)
);

ALTER TABLE public.missing_hardware ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.missing_hardware FROM anon, authenticated;

-- 4. Eksik donanım bildirme RPC fonksiyonu (SECURITY DEFINER)
CREATE OR REPLACE FUNCTION public.report_missing_hardware(
  p_hw_type TEXT,
  p_raw_name TEXT,
  p_normalized_name TEXT
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hw_type TEXT := lower(trim(p_hw_type));
  v_raw_name TEXT := trim(p_raw_name);
  v_normalized_name TEXT := lower(trim(p_normalized_name));
BEGIN
  IF v_hw_type NOT IN ('cpu', 'gpu') THEN
    RAISE EXCEPTION 'Gecersiz donanim turu: %. Yalnizca cpu veya gpu kabul edilir.', p_hw_type;
  END IF;

  IF v_raw_name = '' OR v_normalized_name = '' THEN
    RAISE EXCEPTION 'Donanim adi bos olamaz.';
  END IF;

  INSERT INTO public.missing_hardware (hw_type, raw_name, normalized_name)
  VALUES (v_hw_type, v_raw_name, v_normalized_name)
  ON CONFLICT (hw_type, normalized_name)
  DO UPDATE SET
    report_count = public.missing_hardware.report_count + 1,
    last_seen_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.report_missing_hardware(TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.report_missing_hardware(TEXT, TEXT, TEXT) TO anon, authenticated;

-- 5. Anonim telemetri UPSERT RPC fonksiyonu (SELECT kapalı kalırken güvenli UPSERT)
CREATE OR REPLACE FUNCTION public.submit_telemetry(
  p_device_id TEXT,
  p_os_version TEXT,
  p_cpu_name TEXT,
  p_gpu_name TEXT,
  p_ram_gb NUMERIC,
  p_app_version TEXT,
  p_monitor_name TEXT DEFAULT NULL,
  p_monitor_resolution TEXT DEFAULT NULL,
  p_monitor_refresh_hz INTEGER DEFAULT NULL,
  p_monitor_size_inch NUMERIC DEFAULT NULL,
  p_monitor_panel TEXT DEFAULT NULL,
  p_monitors JSONB DEFAULT '[]'::jsonb,
  p_ram_brand TEXT DEFAULT NULL,
  p_ram_model TEXT DEFAULT NULL,
  p_ram_ddr_type TEXT DEFAULT NULL,
  p_ram_speed_mhz INTEGER DEFAULT NULL,
  p_ram_sticks INTEGER DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_device_id TEXT := trim(p_device_id);
  v_monitors JSONB := CASE
    WHEN p_monitors IS NOT NULL AND jsonb_typeof(p_monitors) = 'array' THEN p_monitors
    ELSE '[]'::jsonb
  END;
BEGIN
  IF v_device_id = '' THEN
    RAISE EXCEPTION 'device_id bos olamaz.';
  END IF;

  INSERT INTO public.telemetry (
    device_id,
    os_version,
    cpu_name,
    gpu_name,
    ram_gb,
    app_version,
    monitor_name,
    monitor_resolution,
    monitor_refresh_hz,
    monitor_size_inch,
    monitor_panel,
    monitors,
    ram_brand,
    ram_model,
    ram_ddr_type,
    ram_speed_mhz,
    ram_sticks
  )
  VALUES (
    v_device_id,
    coalesce(nullif(trim(p_os_version), ''), 'Windows'),
    coalesce(nullif(trim(p_cpu_name), ''), 'Bilinmeyen CPU'),
    coalesce(nullif(trim(p_gpu_name), ''), 'Bilinmeyen GPU'),
    greatest(coalesce(p_ram_gb, 0), 0),
    coalesce(nullif(trim(p_app_version), ''), '1.0.0'),
    nullif(trim(coalesce(p_monitor_name, '')), ''),
    nullif(trim(coalesce(p_monitor_resolution, '')), ''),
    CASE WHEN p_monitor_refresh_hz IS NOT NULL AND p_monitor_refresh_hz > 0 THEN p_monitor_refresh_hz ELSE NULL END,
    CASE WHEN p_monitor_size_inch IS NOT NULL AND p_monitor_size_inch > 0 THEN p_monitor_size_inch ELSE NULL END,
    nullif(trim(coalesce(p_monitor_panel, '')), ''),
    v_monitors,
    nullif(trim(coalesce(p_ram_brand, '')), ''),
    nullif(trim(coalesce(p_ram_model, '')), ''),
    nullif(trim(coalesce(p_ram_ddr_type, '')), ''),
    CASE WHEN p_ram_speed_mhz IS NOT NULL AND p_ram_speed_mhz > 0 THEN p_ram_speed_mhz ELSE NULL END,
    CASE WHEN p_ram_sticks IS NOT NULL AND p_ram_sticks > 0 THEN p_ram_sticks ELSE NULL END
  )
  ON CONFLICT (device_id)
  DO UPDATE SET
    os_version = EXCLUDED.os_version,
    cpu_name = EXCLUDED.cpu_name,
    gpu_name = EXCLUDED.gpu_name,
    ram_gb = EXCLUDED.ram_gb,
    app_version = EXCLUDED.app_version,
    monitor_name = EXCLUDED.monitor_name,
    monitor_resolution = EXCLUDED.monitor_resolution,
    monitor_refresh_hz = EXCLUDED.monitor_refresh_hz,
    monitor_size_inch = EXCLUDED.monitor_size_inch,
    monitor_panel = EXCLUDED.monitor_panel,
    monitors = EXCLUDED.monitors,
    ram_brand = EXCLUDED.ram_brand,
    ram_model = EXCLUDED.ram_model,
    ram_ddr_type = EXCLUDED.ram_ddr_type,
    ram_speed_mhz = EXCLUDED.ram_speed_mhz,
    ram_sticks = EXCLUDED.ram_sticks;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_telemetry(TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, JSONB, TEXT, TEXT, TEXT, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_telemetry(TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT, JSONB, TEXT, TEXT, TEXT, INTEGER, INTEGER) TO anon, authenticated;

-- 6. Kullanıcı gizlilik iznini kapattığında yalnızca kendi kaydını silen RPC fonksiyonu
CREATE OR REPLACE FUNCTION public.delete_telemetry(p_device_id TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_device_id TEXT := trim(p_device_id);
BEGIN
  IF v_device_id = '' THEN
    RAISE EXCEPTION 'device_id bos olamaz.';
  END IF;

  DELETE FROM public.telemetry WHERE device_id = v_device_id;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_telemetry(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_telemetry(TEXT) TO anon, authenticated;

-- 7. Aynı sürüm altındaki ufak derleme/UI güncellemeleri (hotfix) tablosu (salt okunur)
CREATE TABLE IF NOT EXISTS public.app_hotfixes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version TEXT NOT NULL,
  build_hash TEXT,
  title_tr TEXT NOT NULL,
  title_en TEXT NOT NULL,
  notes_tr TEXT NOT NULL DEFAULT '',
  notes_en TEXT NOT NULL DEFAULT '',
  download_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_hotfixes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.app_hotfixes FROM anon, authenticated;
GRANT SELECT ON public.app_hotfixes TO anon, authenticated;

DROP POLICY IF EXISTS "app_hotfixes_public_select" ON public.app_hotfixes;
CREATE POLICY "app_hotfixes_public_select"
  ON public.app_hotfixes
  FOR SELECT
  TO anon, authenticated
  USING (true);

-- 8. Kullanıcı hata bildirimleri tablosu (is_solved: false = bekliyor, true = çözüldü)
CREATE TABLE IF NOT EXISTS public.bug_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 160),
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 5 AND 4000),
  app_version TEXT NOT NULL DEFAULT '1.0.0',
  os_version TEXT,
  is_solved BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.bug_reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bug_reports FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_bug_report(
  p_title TEXT,
  p_description TEXT,
  p_app_version TEXT DEFAULT '1.0.0',
  p_os_version TEXT DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_title TEXT := trim(coalesce(p_title, ''));
  v_description TEXT := trim(coalesce(p_description, ''));
  v_version TEXT := coalesce(nullif(trim(p_app_version), ''), '1.0.0');
BEGIN
  IF length(v_title) < 3 OR length(v_title) > 160 THEN
    RAISE EXCEPTION 'Baslik 3 ile 160 karakter arasinda olmalidir.';
  END IF;

  IF length(v_description) < 5 OR length(v_description) > 4000 THEN
    RAISE EXCEPTION 'Konu 5 ile 4000 karakter arasinda olmalidir.';
  END IF;

  INSERT INTO public.bug_reports (title, description, app_version, os_version, is_solved)
  VALUES (v_title, v_description, v_version, nullif(trim(coalesce(p_os_version, '')), ''), false);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_bug_report(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_bug_report(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- 9. Kullanıcı önerileri tablosu (is_solved: false = bekliyor, true = çözüldü)
CREATE TABLE IF NOT EXISTS public.suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 3 AND 160),
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 5 AND 4000),
  app_version TEXT NOT NULL DEFAULT '1.0.0',
  os_version TEXT,
  is_solved BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.suggestions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.suggestions FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_suggestion(
  p_title TEXT,
  p_description TEXT,
  p_app_version TEXT DEFAULT '1.0.0',
  p_os_version TEXT DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_title TEXT := trim(coalesce(p_title, ''));
  v_description TEXT := trim(coalesce(p_description, ''));
  v_version TEXT := coalesce(nullif(trim(p_app_version), ''), '1.0.0');
BEGIN
  IF length(v_title) < 3 OR length(v_title) > 160 THEN
    RAISE EXCEPTION 'Baslik 3 ile 160 karakter arasinda olmalidir.';
  END IF;

  IF length(v_description) < 5 OR length(v_description) > 4000 THEN
    RAISE EXCEPTION 'Konu 5 ile 4000 karakter arasinda olmalidir.';
  END IF;

  INSERT INTO public.suggestions (title, description, app_version, os_version, is_solved)
  VALUES (v_title, v_description, v_version, nullif(trim(coalesce(p_os_version, '')), ''), false);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_suggestion(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_suggestion(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
