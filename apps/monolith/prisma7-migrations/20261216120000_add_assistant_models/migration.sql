-- CreateTable
CREATE TABLE "assistant_model_providers" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "template_key" TEXT,
    "template_version" TEXT,
    "display_name" TEXT NOT NULL,
    "protocol" TEXT,
    "base_url" TEXT,
    "config" JSONB,
    "credential_header_names" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "config_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_model_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_model_connections" (
    "id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "auth_method" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "model_allow_list" JSONB,
    "cloud_config" JSONB,
    "identity_summary" TEXT,
    "credential_version" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3),
    "last_verified_at" TIMESTAMPTZ(3),
    "disconnected_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_model_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_models" (
    "id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "wire_model_id" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "protocol" TEXT NOT NULL,
    "capabilities" JSONB NOT NULL,
    "thinking" JSONB NOT NULL,
    "context_window" INTEGER,
    "max_output_tokens" INTEGER,
    "template_model_id" TEXT,
    "catalog_version" TEXT,
    "template_version" TEXT,
    "config_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assistant_model_selections" (
    "user_id" TEXT NOT NULL,
    "model_id" TEXT,
    "reasoning_effort" TEXT,
    "config_version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_model_selections_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "assistant_model_credentials" (
    "connection_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "cipher" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "tag" BYTEA NOT NULL,
    "kind" TEXT NOT NULL,
    "token_type" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "expires_at" TIMESTAMPTZ(3),
    "refreshed_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "lease_token" TEXT,
    "lease_expires_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_model_credentials_pkey" PRIMARY KEY ("connection_id")
);

-- CreateTable
CREATE TABLE "assistant_model_oauth_states" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "provider_id" TEXT NOT NULL,
    "connection_id" TEXT NOT NULL,
    "flow_type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "state_hash" TEXT,
    "redirect_uri" TEXT,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "authorization_url" TEXT,
    "verification_uri" TEXT,
    "user_code" TEXT,
    "interval_seconds" INTEGER,
    "secret_cipher" BYTEA,
    "secret_iv" BYTEA,
    "secret_tag" BYTEA,
    "error_code" TEXT,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assistant_model_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "assistant_model_providers_user_id_created_at_idx" ON "assistant_model_providers"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "assistant_model_providers_user_id_template_key_idx" ON "assistant_model_providers"("user_id", "template_key");

-- CreateIndex
CREATE INDEX "assistant_model_connections_user_id_created_at_idx" ON "assistant_model_connections"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "assistant_model_connections_user_id_provider_id_idx" ON "assistant_model_connections"("user_id", "provider_id");

-- CreateIndex
CREATE INDEX "assistant_models_user_id_created_at_idx" ON "assistant_models"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "assistant_models_user_id_provider_id_idx" ON "assistant_models"("user_id", "provider_id");

-- CreateIndex
CREATE INDEX "assistant_model_credentials_user_id_idx" ON "assistant_model_credentials"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "assistant_model_oauth_states_state_hash_key" ON "assistant_model_oauth_states"("state_hash");

-- CreateIndex
CREATE INDEX "assistant_model_oauth_states_user_id_connection_id_created_at_idx" ON "assistant_model_oauth_states"("user_id", "connection_id", "created_at");

-- CreateIndex
CREATE INDEX "assistant_model_oauth_states_expires_at_idx" ON "assistant_model_oauth_states"("expires_at");

-- AddForeignKey
ALTER TABLE "assistant_model_providers" ADD CONSTRAINT "assistant_model_providers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_connections" ADD CONSTRAINT "assistant_model_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_connections" ADD CONSTRAINT "assistant_model_connections_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "assistant_model_providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_models" ADD CONSTRAINT "assistant_models_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_models" ADD CONSTRAINT "assistant_models_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "assistant_model_providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_selections" ADD CONSTRAINT "assistant_model_selections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_selections" ADD CONSTRAINT "assistant_model_selections_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "assistant_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_credentials" ADD CONSTRAINT "assistant_model_credentials_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_credentials" ADD CONSTRAINT "assistant_model_credentials_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "assistant_model_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_oauth_states" ADD CONSTRAINT "assistant_model_oauth_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_oauth_states" ADD CONSTRAINT "assistant_model_oauth_states_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "assistant_model_providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assistant_model_oauth_states" ADD CONSTRAINT "assistant_model_oauth_states_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "assistant_model_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;
