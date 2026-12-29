-- Proactive assistant + server DND for tickets Gate policy.
ALTER TABLE "notification_preferences"
ADD COLUMN "is_proactive_assistant_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "is_dnd_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "dnd_start_minutes" INTEGER,
ADD COLUMN "dnd_end_minutes" INTEGER;
