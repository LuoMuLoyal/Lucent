-- CreateTable
CREATE TABLE "channel_bindings" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "platform_user_id" TEXT NOT NULL,
    "platform_conversation_id" TEXT,
    "conversation_id" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_bindings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "channel_pairing_codes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT '',
    "code" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_pairing_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "channel_bindings_user_id_channel_idx" ON "channel_bindings"("user_id", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "channel_bindings_channel_platform_user_id_key" ON "channel_bindings"("channel", "platform_user_id");

-- CreateIndex
CREATE INDEX "channel_pairing_codes_user_id_expires_at_idx" ON "channel_pairing_codes"("user_id", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "channel_pairing_codes_code_key" ON "channel_pairing_codes"("code");

-- AddForeignKey
ALTER TABLE "channel_bindings" ADD CONSTRAINT "channel_bindings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_pairing_codes" ADD CONSTRAINT "channel_pairing_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
