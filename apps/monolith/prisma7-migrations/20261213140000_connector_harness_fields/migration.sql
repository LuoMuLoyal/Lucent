-- Harness-aligned connector diagnostics and tool governance (remote MCP only).
ALTER TABLE "user_connectors" ADD COLUMN "last_error" TEXT;
ALTER TABLE "user_connectors" ADD COLUMN "last_probed_at" TIMESTAMPTZ(3);
ALTER TABLE "user_connectors" ADD COLUMN "timeout_ms" INTEGER;
ALTER TABLE "user_connectors" ADD COLUMN "tool_deny_list" JSONB;
