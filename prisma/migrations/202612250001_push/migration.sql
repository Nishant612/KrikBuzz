ALTER TABLE "PushSubscription" ADD COLUMN "afterSeq" bigint NOT NULL DEFAULT 0 CHECK ("afterSeq">=0);
CREATE TABLE "PushJob" (
 endpoint text NOT NULL REFERENCES "PushSubscription"(endpoint) ON DELETE CASCADE,
 "matchId" text NOT NULL,
 seq bigint NOT NULL,
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 "nextTry" timestamptz NOT NULL DEFAULT now(),
 "finishedAt" timestamptz,
 PRIMARY KEY(endpoint,"matchId",seq),
 FOREIGN KEY ("matchId",seq) REFERENCES "Ball"("matchId",seq)
);
CREATE INDEX "PushJob_nextTry_idx" ON "PushJob"("nextTry");
CREATE INDEX "Ball_recent_wickets" ON "Ball"("createdAt") WHERE outcome->>'wicket'='true';
