-- Trail storage: one compact JSONB point array per activity record.
-- Kept out of records.payload so list/fact reads stay small and the trail can
-- be replaced or deleted independently; cascades on record/user hard delete.

-- CreateTable
CREATE TABLE "trails" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "record_id" TEXT NOT NULL,
    "points" JSONB NOT NULL,
    "point_count" INTEGER NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "trails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trails_record_id_key" ON "trails"("record_id");

-- CreateIndex
CREATE INDEX "trails_user_id_idx" ON "trails"("user_id");

-- AddForeignKey
ALTER TABLE "trails" ADD CONSTRAINT "trails_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trails" ADD CONSTRAINT "trails_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
