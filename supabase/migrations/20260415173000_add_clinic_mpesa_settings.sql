CREATE TABLE public.clinic_mpesa_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL UNIQUE,
  consumer_key TEXT NOT NULL,
  consumer_secret TEXT NOT NULL,
  shortcode TEXT NOT NULL,
  passkey TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.clinic_mpesa_settings ENABLE ROW LEVEL SECURITY;

CREATE TRIGGER update_clinic_mpesa_settings_updated_at
BEFORE UPDATE ON public.clinic_mpesa_settings
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.upsert_clinic_mpesa_settings(
  p_consumer_key TEXT,
  p_consumer_secret TEXT,
  p_shortcode TEXT,
  p_passkey TEXT
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF coalesce(btrim(p_consumer_key), '') = ''
    OR coalesce(btrim(p_consumer_secret), '') = ''
    OR coalesce(btrim(p_shortcode), '') = ''
    OR coalesce(btrim(p_passkey), '') = '' THEN
    RAISE EXCEPTION 'All M-Pesa settings are required';
  END IF;

  INSERT INTO public.clinic_mpesa_settings (
    user_id,
    consumer_key,
    consumer_secret,
    shortcode,
    passkey
  )
  VALUES (
    v_user_id,
    btrim(p_consumer_key),
    btrim(p_consumer_secret),
    btrim(p_shortcode),
    btrim(p_passkey)
  )
  ON CONFLICT (user_id) DO UPDATE
  SET
    consumer_key = EXCLUDED.consumer_key,
    consumer_secret = EXCLUDED.consumer_secret,
    shortcode = EXCLUDED.shortcode,
    passkey = EXCLUDED.passkey,
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.get_clinic_mpesa_settings_status()
RETURNS TABLE (
  configured BOOLEAN,
  shortcode TEXT,
  updated_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    clinic_mpesa_settings.user_id IS NOT NULL AS configured,
    clinic_mpesa_settings.shortcode,
    clinic_mpesa_settings.updated_at
  FROM (
    SELECT auth.uid() AS user_id
  ) viewer
  LEFT JOIN public.clinic_mpesa_settings
    ON clinic_mpesa_settings.user_id = viewer.user_id
$$;

GRANT EXECUTE ON FUNCTION public.upsert_clinic_mpesa_settings(TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_clinic_mpesa_settings_status() TO authenticated;
