-- Preferred memoryMode / workspacePack for paired runners (synced on hello.ok).
ALTER TABLE "runner_devices" ADD COLUMN "memory_mode" TEXT NOT NULL DEFAULT 'both';
ALTER TABLE "runner_devices" ADD COLUMN "workspace_pack" TEXT NOT NULL DEFAULT 'openclaw';
