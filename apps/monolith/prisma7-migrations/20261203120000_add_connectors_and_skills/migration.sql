-- CreateTable
CREATE TABLE "user_connectors" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'mcp',
    "transport" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "static_headers" JSONB,
    "auth_mode" TEXT NOT NULL,
    "token_in" TEXT NOT NULL DEFAULT 'header',
    "token_name" TEXT NOT NULL DEFAULT 'Authorization',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "tool_allow_list" JSONB,
    "require_confirm" BOOLEAN NOT NULL DEFAULT false,
    "oauth_authorization_url" TEXT,
    "oauth_token_url" TEXT,
    "oauth_client_id" TEXT,
    "oauth_scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "oauth_resource" TEXT,
    "last_status" TEXT NOT NULL DEFAULT 'ready',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_connectors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "connector_credentials" (
    "connector_id" TEXT NOT NULL,
    "cipher" BYTEA NOT NULL,
    "iv" BYTEA NOT NULL,
    "tag" BYTEA NOT NULL,
    "refresh_cipher" BYTEA,
    "refresh_iv" BYTEA,
    "refresh_tag" BYTEA,
    "expires_at" TIMESTAMPTZ(3),
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connector_credentials_pkey" PRIMARY KEY ("connector_id")
);

-- CreateTable
CREATE TABLE "connector_tool_cache" (
    "connector_id" TEXT NOT NULL,
    "remote_name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "input_schema" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connector_tool_cache_pkey" PRIMARY KEY ("connector_id","remote_name")
);

-- CreateTable
CREATE TABLE "user_skills" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "allowed_tools" JSONB,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_skills_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_connectors_user_id_slug_key" ON "user_connectors"("user_id", "slug");

-- CreateIndex
CREATE INDEX "user_connectors_user_id_enabled_idx" ON "user_connectors"("user_id", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "user_skills_user_id_slug_key" ON "user_skills"("user_id", "slug");

-- CreateIndex
CREATE INDEX "user_skills_user_id_enabled_idx" ON "user_skills"("user_id", "enabled");

-- AddForeignKey
ALTER TABLE "user_connectors" ADD CONSTRAINT "user_connectors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connector_credentials" ADD CONSTRAINT "connector_credentials_connector_id_fkey" FOREIGN KEY ("connector_id") REFERENCES "user_connectors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "connector_tool_cache" ADD CONSTRAINT "connector_tool_cache_connector_id_fkey" FOREIGN KEY ("connector_id") REFERENCES "user_connectors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_skills" ADD CONSTRAINT "user_skills_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
