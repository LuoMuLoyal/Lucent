-- Cycle events: period, symptoms, intimacy and fertile markers (user-private).

-- CreateEnum
CREATE TYPE "CycleType" AS ENUM ('period', 'symptoms', 'intimacy', 'fertile');

-- CreateTable
CREATE TABLE "cycle_events" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "type" "CycleType" NOT NULL,
    "flow" TEXT,
    "symptoms" JSONB,
    "predicted" BOOLEAN NOT NULL DEFAULT false,
    "uncertain" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cycle_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cycle_events_user_id_date_idx" ON "cycle_events"("user_id", "date");

-- AddForeignKey
ALTER TABLE "cycle_events" ADD CONSTRAINT "cycle_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
