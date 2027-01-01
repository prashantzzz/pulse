-- ============================================================
-- Migration: Security hardening (DDOS/abuse limits + RPC auth)
--
-- Fixes:
--   1. save_workout() was SECURITY DEFINER and callable via the
--      public/anon Postgres role (functions default to EXECUTE for
--      PUBLIC). It also trusted payload.user_id when auth.uid() was
--      null, allowing unauthenticated writes to arbitrary accounts.
--      Now: authentication is mandatory, payload.user_id is ignored,
--      payload size/count limits are enforced, and EXECUTE is revoked
--      from PUBLIC/anon.
--   2. New display-name trigger truncates overlong OAuth metadata so
--      signup cannot fail on the profiles length constraint.
--   3. Additional NOT VALID CHECK constraints bound text, arrays and
--      numeric fields on user-writable tables. NOT VALID preserves
--      existing rows while enforcing limits on all new writes.
--   4. Tighten avatar bucket limits/types (2 MB, jpeg/png/webp).
--   5. Restrict exercise catalog reads to authenticated users and scope
--      challenge participant reads to the participant or challenge creator.
--
-- Apply this migration in Supabase (SQL Editor or `supabase db push`)
-- before relying on it in production.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Hardened save_workout RPC
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_workout(payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_workout_id UUID;
  v_input_workout_id UUID;
  v_ex_row RECORD;
  v_exercise_id UUID;
  v_total_sets INT := 0;
BEGIN
  -- Never trust a client-supplied user_id: require a real auth session.
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;

  IF payload IS NULL OR jsonb_typeof(payload) <> 'object' THEN
    RAISE EXCEPTION 'Invalid workout payload';
  END IF;

  -- Bound request cost from arbitrary direct RPC calls.
  IF octet_length(payload::text) > 524288 THEN
    RAISE EXCEPTION 'Workout payload too large';
  END IF;

  IF char_length(COALESCE(payload->>'title', 'Workout')) > 200 THEN
    RAISE EXCEPTION 'Workout title too long';
  END IF;
  IF char_length(COALESCE(payload->>'description', '')) > 1000 THEN
    RAISE EXCEPTION 'Workout description too long';
  END IF;
  IF payload ? 'notes' AND char_length(COALESCE(payload->>'notes', '')) > 2000 THEN
    RAISE EXCEPTION 'Workout notes too long';
  END IF;

  IF payload ? 'exercises' THEN
    IF jsonb_typeof(payload->'exercises') <> 'array' THEN
      RAISE EXCEPTION 'Invalid exercises payload';
    END IF;
    IF jsonb_array_length(payload->'exercises') > 150 THEN
      RAISE EXCEPTION 'Too many exercises in workout';
    END IF;
  END IF;

  -- Validate supplied workout id; otherwise generate a fresh one.
  IF payload ? 'id' AND (payload->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_input_workout_id := (payload->>'id')::UUID;
  ELSE
    v_input_workout_id := gen_random_uuid();
  END IF;

  -- Never touch another account's workout. If a supplied UUID is owned by
  -- someone else, save this workout under a fresh id for the caller instead.
  IF EXISTS (
    SELECT 1 FROM public.workouts
    WHERE id = v_input_workout_id
      AND user_id <> v_user_id
  ) THEN
    v_input_workout_id := gen_random_uuid();
  END IF;

  -- 1. Upsert Workout Session (user_id always from auth.uid()).
  INSERT INTO public.workouts (
    id,
    user_id,
    title,
    description,
    started_at,
    completed_at,
    notes,
    source,
    created_at,
    updated_at
  ) VALUES (
    v_input_workout_id,
    v_user_id,
    COALESCE(payload->>'title', 'Workout'),
    payload->>'description',
    COALESCE((payload->>'started_at')::TIMESTAMPTZ, (payload->>'startTime')::TIMESTAMPTZ, now()),
    COALESCE((payload->>'completed_at')::TIMESTAMPTZ, (payload->>'endTime')::TIMESTAMPTZ, now()),
    payload->>'notes',
    COALESCE(payload->>'source', 'user'),
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    started_at = EXCLUDED.started_at,
    completed_at = EXCLUDED.completed_at,
    notes = EXCLUDED.notes,
    source = EXCLUDED.source,
    updated_at = now()
  RETURNING id INTO v_workout_id;

  -- 2. Clear existing exercises (cascade deletes sets) to ensure idempotent save
  DELETE FROM public.workout_exercises WHERE workout_id = v_workout_id;

  -- 3. Insert Exercises & Sets
  IF payload ? 'exercises' AND jsonb_typeof(payload->'exercises') = 'array' THEN
    FOR v_ex_row IN
      SELECT
        COALESCE(e->>'exercise_id', e->>'exerciseId') AS exercise_id,
        (ordinality - 1)::INT AS order_index,
        e->>'notes' AS notes,
        e->'sets' AS sets
      FROM jsonb_array_elements(payload->'exercises') WITH ORDINALITY AS e
    LOOP
      IF char_length(COALESCE(v_ex_row.notes, '')) > 1000 THEN
        RAISE EXCEPTION 'Exercise notes too long';
      END IF;

      IF v_ex_row.exercise_id IS NOT NULL THEN
        IF char_length(v_ex_row.exercise_id) > 100 THEN
          RAISE EXCEPTION 'Invalid exercise id';
        END IF;

        -- Insert workout_exercise
        INSERT INTO public.workout_exercises (
          id,
          workout_id,
          exercise_id,
          order_index,
          notes,
          created_at
        ) VALUES (
          gen_random_uuid(),
          v_workout_id,
          v_ex_row.exercise_id,
          v_ex_row.order_index,
          v_ex_row.notes,
          now()
        )
        RETURNING id INTO v_exercise_id;

        -- Insert sets for this exercise
        IF v_ex_row.sets IS NOT NULL AND jsonb_typeof(v_ex_row.sets) = 'array' THEN
          IF jsonb_array_length(v_ex_row.sets) > 500 THEN
            RAISE EXCEPTION 'Too many sets for exercise';
          END IF;
          v_total_sets := v_total_sets + jsonb_array_length(v_ex_row.sets);
          IF v_total_sets > 5000 THEN
            RAISE EXCEPTION 'Too many total sets in workout';
          END IF;
          IF EXISTS (
            SELECT 1 FROM jsonb_array_elements(v_ex_row.sets) s
            WHERE char_length(COALESCE(s->>'notes', '')) > 1000
          ) THEN
            RAISE EXCEPTION 'Set notes too long';
          END IF;

          INSERT INTO public.workout_sets (
            id,
            workout_exercise_id,
            set_index,
            set_type,
            weight_kg,
            reps,
            distance_km,
            duration_seconds,
            rpe,
            completed,
            completed_at,
            notes,
            created_at
          )
          SELECT
            gen_random_uuid(),
            v_exercise_id,
            COALESCE((s->>'set_index')::INT, (s->>'setIndex')::INT, ordinality::INT),
            CASE
              WHEN LOWER(COALESCE(s->>'set_type', s->>'setType', '')) IN ('warmup', 'working', 'failure', 'drop', 'cooldown', 'cardio')
                THEN LOWER(COALESCE(s->>'set_type', s->>'setType'))::public.set_type
              ELSE 'working'::public.set_type
            END,
            (COALESCE(s->>'weight_kg', s->>'weightKg'))::NUMERIC,
            (s->>'reps')::INT,
            (COALESCE(s->>'distance_km', s->>'distanceKm'))::NUMERIC,
            (COALESCE(s->>'duration_seconds', s->>'durationSec'))::INT,
            (s->>'rpe')::NUMERIC,
            COALESCE((s->>'completed')::BOOLEAN, true),
            (COALESCE(s->>'completed_at', s->>'completedAt'))::TIMESTAMPTZ,
            s->>'notes',
            now()
          FROM jsonb_array_elements(v_ex_row.sets) WITH ORDINALITY AS s;
        END IF;
      END IF;
    END LOOP;
  END IF;

  RETURN jsonb_build_object('success', true, 'workout_id', v_workout_id);
END;
$$;

-- Functions default to EXECUTE for PUBLIC in PostgreSQL; explicitly lock this
-- SECURITY DEFINER function down to authenticated/service roles only.
REVOKE ALL ON FUNCTION public.save_workout(JSONB) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_workout(JSONB) FROM anon;
GRANT EXECUTE ON FUNCTION public.save_workout(JSONB) TO authenticated, service_role;

-- ------------------------------------------------------------
-- 2. Signup trigger: never fail on oversized OAuth display names
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog, auth
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    NULLIF(
      LEFT(
        COALESCE(
          NEW.raw_user_meta_data->>'display_name',
          NEW.raw_user_meta_data->>'full_name',
          ''
        ),
        50
      ),
      ''
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------
-- 3. Server-side input constraints (NOT VALID = safe rollout)
-- ------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_avatar_url_length') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_avatar_url_length
      CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 2048) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_goal_count') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_goal_count
      CHECK (goal IS NULL OR cardinality(goal) <= 20) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_style_count') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_style_count
      CHECK (preferred_training_style IS NULL OR cardinality(preferred_training_style) <= 20) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_equipment_count') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_equipment_count
      CHECK (equipment IS NULL OR cardinality(equipment) <= 30) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_height_range') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_height_range
      CHECK (height_cm IS NULL OR (height_cm >= 50 AND height_cm <= 260)) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_profiles_weight_range') THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT chk_profiles_weight_range
      CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 500)) NOT VALID;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_name_length') THEN
    ALTER TABLE public.workout_plans
      ADD CONSTRAINT chk_plan_name_length
      CHECK (char_length(btrim(name)) >= 1 AND char_length(name) <= 200) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_description_length') THEN
    ALTER TABLE public.workout_plans
      ADD CONSTRAINT chk_plan_description_length
      CHECK (description IS NULL OR char_length(description) <= 1000) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_emoji_length') THEN
    ALTER TABLE public.workout_plans
      ADD CONSTRAINT chk_plan_emoji_length
      CHECK (emoji IS NULL OR char_length(emoji) <= 16) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_muscles_count') THEN
    ALTER TABLE public.workout_plans
      ADD CONSTRAINT chk_plan_muscles_count
      CHECK (muscles IS NULL OR cardinality(muscles) <= 20) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_sort_order_range') THEN
    ALTER TABLE public.workout_plans
      ADD CONSTRAINT chk_plan_sort_order_range
      CHECK (sort_order >= 0 AND sort_order <= 100000) NOT VALID;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_exercise_sets_range') THEN
    ALTER TABLE public.workout_plan_exercises
      ADD CONSTRAINT chk_plan_exercise_sets_range
      CHECK (target_sets >= 1 AND target_sets <= 100) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_exercise_reps_length') THEN
    ALTER TABLE public.workout_plan_exercises
      ADD CONSTRAINT chk_plan_exercise_reps_length
      CHECK (target_reps IS NULL OR char_length(target_reps) <= 50) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_exercise_weight_range') THEN
    ALTER TABLE public.workout_plan_exercises
      ADD CONSTRAINT chk_plan_exercise_weight_range
      CHECK (target_weight IS NULL OR (target_weight >= 0 AND target_weight <= 2000)) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_exercise_rest_range') THEN
    ALTER TABLE public.workout_plan_exercises
      ADD CONSTRAINT chk_plan_exercise_rest_range
      CHECK (rest_seconds IS NULL OR (rest_seconds >= 0 AND rest_seconds <= 7200)) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_exercise_notes_length') THEN
    ALTER TABLE public.workout_plan_exercises
      ADD CONSTRAINT chk_plan_exercise_notes_length
      CHECK (notes IS NULL OR char_length(notes) <= 1000) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_plan_exercise_order_range') THEN
    ALTER TABLE public.workout_plan_exercises
      ADD CONSTRAINT chk_plan_exercise_order_range
      CHECK (order_index >= 0 AND order_index <= 1000) NOT VALID;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_set_notes_length') THEN
    ALTER TABLE public.workout_sets
      ADD CONSTRAINT chk_set_notes_length
      CHECK (notes IS NULL OR char_length(notes) <= 1000) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_measurement_notes_length') THEN
    ALTER TABLE public.body_measurements
      ADD CONSTRAINT chk_measurement_notes_length
      CHECK (notes IS NULL OR char_length(notes) <= 1000) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_goal_title_length') THEN
    ALTER TABLE public.user_goals
      ADD CONSTRAINT chk_goal_title_length
      CHECK (char_length(title) >= 1 AND char_length(title) <= 200) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_goal_unit_length') THEN
    ALTER TABLE public.user_goals
      ADD CONSTRAINT chk_goal_unit_length
      CHECK (unit IS NULL OR char_length(unit) <= 20) NOT VALID;
  END IF;
END $$;

-- ------------------------------------------------------------
-- 4. Avatar storage bucket limits
-- ------------------------------------------------------------
UPDATE storage.buckets
SET file_size_limit = 2097152, -- 2 MB
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
WHERE id = 'avatars';

-- ------------------------------------------------------------
-- 5. Narrow read exposure
-- ------------------------------------------------------------
-- The app bundles its exercise catalog; restrict catalog reads to signed-in users.
DROP POLICY IF EXISTS "exercises_select_all" ON public.exercises;
DROP POLICY IF EXISTS "exercises_select_authenticated" ON public.exercises;
CREATE POLICY "exercises_select_authenticated"
  ON public.exercises FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "exercise_aliases_select_all" ON public.exercise_aliases;
DROP POLICY IF EXISTS "exercise_aliases_select_authenticated" ON public.exercise_aliases;
CREATE POLICY "exercise_aliases_select_authenticated"
  ON public.exercise_aliases FOR SELECT
  TO authenticated
  USING (true);

-- Participants can see their own rows; challenge creators can see participants
-- in challenges they created. Other authenticated users can no longer enumerate
-- every challenge participant.
DROP POLICY IF EXISTS "challenge_participants_select_all" ON public.challenge_participants;
DROP POLICY IF EXISTS "challenge_participants_select_authenticated" ON public.challenge_participants;
DROP POLICY IF EXISTS "challenge_participants_select_scoped" ON public.challenge_participants;
CREATE POLICY "challenge_participants_select_scoped"
  ON public.challenge_participants FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.challenges c
      WHERE c.id = challenge_participants.challenge_id
        AND c.creator_id = auth.uid()
    )
  );
