ALTER TABLE "Ball" ADD COLUMN "commentarySource" TEXT CHECK ("commentarySource" IN ('ai','fallback'));
ALTER TABLE "InningsSummary" ADD COLUMN source TEXT NOT NULL DEFAULT 'fallback' CHECK(source IN ('ai','fallback'));
CREATE INDEX pending_commentary ON "Ball" ("matchId",seq) WHERE commentary IS NULL;
CREATE INDEX pending_summaries ON "OutboxEvent" ("createdAt") WHERE "publishedAt" IS NULL AND payload->>'type'='innings_complete';
