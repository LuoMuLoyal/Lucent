-- Admin notification batches and per-recipient push delivery ledger.
CREATE TABLE "admin_notification_batches" (
    "id" TEXT NOT NULL,
    "actor_user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "action" TEXT,
    "action_payload" JSONB,
    "recipient_count" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_notification_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "admin_push_deliveries" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "notification_id" TEXT,
    "status" TEXT NOT NULL,
    "error_message" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "last_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_push_deliveries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_notification_batches_created_at_idx" ON "admin_notification_batches"("created_at");
CREATE INDEX "admin_push_deliveries_status_last_attempt_at_idx" ON "admin_push_deliveries"("status", "last_attempt_at");
CREATE UNIQUE INDEX "admin_push_deliveries_batch_id_user_id_key" ON "admin_push_deliveries"("batch_id", "user_id");

ALTER TABLE "admin_push_deliveries" ADD CONSTRAINT "admin_push_deliveries_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "admin_notification_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "admin_push_deliveries" ADD CONSTRAINT "admin_push_deliveries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
