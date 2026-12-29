-- CreateTable
CREATE TABLE "channel_bot_credentials" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "cipher" BYTEA,
    "iv" BYTEA,
    "tag" BYTEA,
    "config" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_bot_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_bot_credentials_enabled_channel_idx" ON "channel_bot_credentials"("enabled", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "channel_bot_credentials_user_id_channel_key" ON "channel_bot_credentials"("user_id", "channel");

-- AddForeignKey
ALTER TABLE "channel_bot_credentials" ADD CONSTRAINT "channel_bot_credentials_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
