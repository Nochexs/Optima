-- Optima başlangıç veritabanı şeması (GitHub açık kaynak yedeği)
-- Bu dosya Supabase üzerinde uygulanan init_optima_schema migration'ı ile birebir aynıdır.

-- 1. Uygulama güncellemeleri tablosu (herkese salt okunur)
CREATE TABLE IF NOT EXISTS public.app_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  changelog TEXT NOT NULL DEFAULT '',
  download_url TEXT NOT NULL,
  is_mandatory BOOLEAN NOT NULL DEFAULT false,
  blocked_versions TEXT[] NOT NULL DEFAULT '{}',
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
  p_app_version TEXT
)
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

  INSERT INTO public.telemetry (device_id, os_version, cpu_name, gpu_name, ram_gb, app_version)
  VALUES (
    v_device_id,
    coalesce(nullif(trim(p_os_version), ''), 'Windows'),
    coalesce(nullif(trim(p_cpu_name), ''), 'Bilinmeyen CPU'),
    coalesce(nullif(trim(p_gpu_name), ''), 'Bilinmeyen GPU'),
    greatest(coalesce(p_ram_gb, 0), 0),
    coalesce(nullif(trim(p_app_version), ''), '1.0.0')
  )
  ON CONFLICT (device_id)
  DO UPDATE SET
    os_version = EXCLUDED.os_version,
    cpu_name = EXCLUDED.cpu_name,
    gpu_name = EXCLUDED.gpu_name,
    ram_gb = EXCLUDED.ram_gb,
    app_version = EXCLUDED.app_version;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_telemetry(TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_telemetry(TEXT, TEXT, TEXT, TEXT, NUMERIC, TEXT) TO anon, authenticated;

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
