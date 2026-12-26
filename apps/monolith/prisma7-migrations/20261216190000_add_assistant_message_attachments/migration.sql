-- AlterTable
ALTER TABLE "assistant_messages" ADD COLUMN "attachment_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];
