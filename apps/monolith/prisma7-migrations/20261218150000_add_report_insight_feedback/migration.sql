-- Report dashboard insight feedback.
--
-- Findings/patterns are computed per request and have no persisted card row,
-- so feedback keys on the stable target id (userId + target_type + target_id)
-- instead of reusing suggestion feedback (which is tied to suggestion cards and
-- drives suggestion scoring/suppression).

-- CreateEnum
CREATE TYPE "ReportInsightTargetType" AS ENUM ('finding', 'pattern');

-- CreateEnum
CREATE TYPE "ReportInsightFeedbackValue" AS ENUM ('useful', 'not_applicable');

-- CreateTable
CREATE TABLE "user_report_insight_feedbacks" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "target_type" "ReportInsightTargetType" NOT NULL,
    "target_id" TEXT NOT NULL,
    "feedback" "ReportInsightFeedbackValue" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "user_report_insight_feedbacks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_report_insight_feedbacks_user_id_idx" ON "user_report_insight_feedbacks"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_report_insight_feedbacks_user_id_target_type_target_id_key" ON "user_report_insight_feedbacks"("user_id", "target_type", "target_id");

-- AddForeignKey
ALTER TABLE "user_report_insight_feedbacks" ADD CONSTRAINT "user_report_insight_feedbacks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
