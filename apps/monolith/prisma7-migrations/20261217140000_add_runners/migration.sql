-- Lucent runner devices + short-lived pairing codes (CI-style execution hosts).
CREATE TABLE "runner_devices" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "protocol_version" INTEGER NOT NULL DEFAULT 1,
    "capabilities" JSONB NOT NULL DEFAULT '[]',
    "approved_capabilities" JSONB NOT NULL DEFAULT '[]',
    "permission_tier" TEXT NOT NULL DEFAULT 'ask',
    "token_hash" TEXT NOT NULL,
    "last_seen_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "runner_devices_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "runner_pairing_codes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "runner_pairing_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "runner_devices_token_hash_key" ON "runner_devices"("token_hash");
CREATE INDEX "runner_devices_user_id_revoked_at_idx" ON "runner_devices"("user_id", "revoked_at");
CREATE UNIQUE INDEX "runner_pairing_codes_code_key" ON "runner_pairing_codes"("code");
CREATE INDEX "runner_pairing_codes_user_id_expires_at_idx" ON "runner_pairing_codes"("user_id", "expires_at");

ALTER TABLE "runner_devices" ADD CONSTRAINT "runner_devices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "runner_pairing_codes" ADD CONSTRAINT "runner_pairing_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
