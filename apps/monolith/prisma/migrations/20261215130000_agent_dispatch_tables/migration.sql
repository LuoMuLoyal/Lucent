-- CreateTable
CREATE TABLE "agent_threads" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "meta" JSONB,
    "expired_eval_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agent_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_triggers" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "source_event_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "disposition" TEXT NOT NULL DEFAULT 'pending',
    "filter_reason" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_triggers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_evals" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "trigger_ids" TEXT[],
    "primary_trigger_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "candidate_delivered_at" TIMESTAMPTZ(3),
    "deadline_at" TIMESTAMPTZ(3),
    "decision" TEXT,
    "decision_reason" JSONB,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agent_evals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tickets" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "eval_id" TEXT NOT NULL,
    "origin_trigger_id" TEXT NOT NULL,
    "mandate_via" TEXT NOT NULL,
    "mandate_meta" JSONB,
    "stage" TEXT NOT NULL DEFAULT 'open',
    "worker_session_id" TEXT,
    "ended_at" TIMESTAMPTZ(3),
    "ended_outcome" TEXT,
    "ended_reason" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agent_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_assignments" (
    "id" TEXT NOT NULL,
    "ticket_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "started_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),
    "latest_report_kind" TEXT,
    "latest_report" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agent_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_subscriptions" (
    "ticket_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'followup',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_subscriptions_pkey" PRIMARY KEY ("ticket_id","thread_id")
);

-- CreateIndex
CREATE INDEX "agent_threads_user_id_idx" ON "agent_threads"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "agent_threads_user_id_key_key" ON "agent_threads"("user_id", "key");

-- CreateIndex
CREATE INDEX "agent_triggers_thread_id_disposition_idx" ON "agent_triggers"("thread_id", "disposition");

-- CreateIndex
CREATE INDEX "agent_triggers_user_id_received_at_idx" ON "agent_triggers"("user_id", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "agent_triggers_user_id_source_source_event_id_key" ON "agent_triggers"("user_id", "source", "source_event_id");

-- CreateIndex
CREATE INDEX "agent_evals_thread_id_status_idx" ON "agent_evals"("thread_id", "status");

-- CreateIndex
CREATE INDEX "agent_evals_user_id_status_idx" ON "agent_evals"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agent_tickets_eval_id_key" ON "agent_tickets"("eval_id");

-- CreateIndex
CREATE INDEX "agent_tickets_user_id_stage_idx" ON "agent_tickets"("user_id", "stage");

-- CreateIndex
CREATE INDEX "agent_assignments_ticket_id_status_idx" ON "agent_assignments"("ticket_id", "status");

-- CreateIndex
CREATE INDEX "agent_subscriptions_thread_id_idx" ON "agent_subscriptions"("thread_id");

-- AddForeignKey
ALTER TABLE "agent_threads" ADD CONSTRAINT "agent_threads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_triggers" ADD CONSTRAINT "agent_triggers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_triggers" ADD CONSTRAINT "agent_triggers_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "agent_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_evals" ADD CONSTRAINT "agent_evals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_evals" ADD CONSTRAINT "agent_evals_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "agent_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_tickets" ADD CONSTRAINT "agent_tickets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_tickets" ADD CONSTRAINT "agent_tickets_eval_id_fkey" FOREIGN KEY ("eval_id") REFERENCES "agent_evals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_assignments" ADD CONSTRAINT "agent_assignments_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "agent_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_subscriptions" ADD CONSTRAINT "agent_subscriptions_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "agent_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_subscriptions" ADD CONSTRAINT "agent_subscriptions_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "agent_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
