-- CreateTable
CREATE TABLE "user_file_attachments" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "object_key" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_file_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_file_attachments_object_key_key" ON "user_file_attachments"("object_key");

-- CreateIndex
CREATE INDEX "user_file_attachments_user_id_created_at_idx" ON "user_file_attachments"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "user_file_attachments" ADD CONSTRAINT "user_file_attachments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
