ALTER TABLE "OutboxEvent" ADD COLUMN "leaseUntil" TIMESTAMPTZ, ADD COLUMN "leaseId" UUID;
CREATE INDEX pending_delivery_events ON "OutboxEvent" ("createdAt",id)
WHERE "publishedAt" IS NULL AND payload->>'type' IN ('ball','match_reset');
