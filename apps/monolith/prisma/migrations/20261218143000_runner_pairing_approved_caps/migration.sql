-- Optional approve set selected in Luminous when issuing a pairing code.
ALTER TABLE "runner_pairing_codes"
ADD COLUMN "approved_capabilities" JSONB;
