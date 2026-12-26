-- 健康事件模块改短名 events：表、列、枚举、索引与外键一起改。
-- 只动名字，列语义与级联行为不变。幂等：旧名不在或新名已在则跳过。

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HealthEventStatus')
     AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EventStatus') THEN
    ALTER TYPE "HealthEventStatus" RENAME TO "EventStatus";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HealthEventOutcome')
     AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EventOutcome') THEN
    ALTER TYPE "HealthEventOutcome" RENAME TO "EventOutcome";
  END IF;
  IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'HealthEventKind')
     AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'EventKind') THEN
    ALTER TYPE "HealthEventKind" RENAME TO "EventKind";
  END IF;
END $$;

DO $$
DECLARE
  renaming CONSTANT text[][] := ARRAY[
    ['health_events', 'events'],
    ['health_event_check_ins', 'event_check_ins'],
    ['health_event_medicines', 'event_medicines']
  ];
  pair text[];
BEGIN
  FOREACH pair SLICE 1 IN ARRAY renaming LOOP
    IF to_regclass(format('public.%I', pair[1])) IS NOT NULL
       AND to_regclass(format('public.%I', pair[2])) IS NULL THEN
      EXECUTE format('ALTER TABLE public.%I RENAME TO %I', pair[1], pair[2]);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'records' AND column_name = 'health_event_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'records' AND column_name = 'event_id'
  ) THEN
    ALTER TABLE public.records RENAME COLUMN health_event_id TO event_id;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'dose_logs' AND column_name = 'health_event_id'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'dose_logs' AND column_name = 'event_id'
  ) THEN
    ALTER TABLE public.dose_logs RENAME COLUMN health_event_id TO event_id;
  END IF;
END $$;

DO $$
DECLARE
  renaming CONSTANT text[][] := ARRAY[
    ['health_events_pkey', 'events_pkey'],
    ['health_events_user_id_status_started_at_idx', 'events_user_id_status_started_at_idx'],
    ['health_events_user_id_deleted_at_idx', 'events_user_id_deleted_at_idx'],
    ['health_events_one_active_per_user_idx', 'events_one_active_per_user_idx'],
    ['health_event_check_ins_pkey', 'event_check_ins_pkey'],
    ['health_event_check_ins_event_id_date_key', 'event_check_ins_event_id_date_key'],
    ['health_event_medicines_pkey', 'event_medicines_pkey'],
    ['health_event_medicines_event_id_current_medicine_id_key', 'event_medicines_event_id_current_medicine_id_key'],
    ['records_user_id_health_event_id_idx', 'records_user_id_event_id_idx'],
    ['dose_logs_user_id_health_event_id_idx', 'dose_logs_user_id_event_id_idx']
  ];
  pair text[];
BEGIN
  FOREACH pair SLICE 1 IN ARRAY renaming LOOP
    IF EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'i' AND c.relname = pair[1]
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'i' AND c.relname = pair[2]
    ) THEN
      EXECUTE format('ALTER INDEX public.%I RENAME TO %I', pair[1], pair[2]);
    END IF;
  END LOOP;
END $$;

DO $$
DECLARE
  renaming CONSTANT text[][] := ARRAY[
    ['events', 'health_events_user_id_fkey', 'events_user_id_fkey'],
    ['events', 'health_events_reason_record_id_fkey', 'events_reason_record_id_fkey'],
    ['event_check_ins', 'health_event_check_ins_event_id_fkey', 'event_check_ins_event_id_fkey'],
    ['event_medicines', 'health_event_medicines_event_id_fkey', 'event_medicines_event_id_fkey'],
    ['event_medicines', 'health_event_medicines_current_medicine_id_fkey', 'event_medicines_current_medicine_id_fkey'],
    ['records', 'records_health_event_id_fkey', 'records_event_id_fkey'],
    ['dose_logs', 'dose_logs_health_event_id_fkey', 'dose_logs_event_id_fkey']
  ];
  pair text[];
BEGIN
  FOREACH pair SLICE 1 IN ARRAY renaming LOOP
    IF to_regclass(format('public.%I', pair[1])) IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conname = pair[2]
       )
       AND NOT EXISTS (
         SELECT 1 FROM pg_constraint
         WHERE conname = pair[3]
       ) THEN
      EXECUTE format(
        'ALTER TABLE public.%I RENAME CONSTRAINT %I TO %I',
        pair[1],
        pair[2],
        pair[3]
      );
    END IF;
  END LOOP;
END $$;
