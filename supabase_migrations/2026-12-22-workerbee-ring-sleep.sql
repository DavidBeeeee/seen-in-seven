-- WBR-555. Let David's ring history keep sleep stretches beside his other readings.
-- Additive only: the existing kinds keep working and nothing is rewritten.
-- A sleep row is one stretch of one stage: taken_at = its start, value = its end
-- (epoch seconds), dia = the ring's stage code (1 deep, 2 light, 3 awake, 4 rem).
-- Guarded: safe to run more than once.
do $$
begin
  alter table public.workerbee_ring_readings drop constraint if exists workerbee_ring_readings_kind_check;
  alter table public.workerbee_ring_readings add constraint workerbee_ring_readings_kind_check
    check (kind in ('hr', 'spo2', 'hrv', 'stress', 'bp', 'steps', 'sleep'));
end;
$$;
