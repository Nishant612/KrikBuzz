BEGIN;
ALTER TABLE "Over" ADD COLUMN "voidedAt" TIMESTAMPTZ,
 ADD COLUMN "finalRuns" INTEGER CHECK ("finalRuns" >= 0),
 ADD CHECK ("voidedAt" IS NULL OR ("lockedAt" IS NULL AND "settledAt" IS NULL)),
 ADD CHECK (("settledAt" IS NULL) = ("finalRuns" IS NULL));
CREATE UNIQUE INDEX one_open_window ON "Over" ("matchId")
 WHERE "lockedAt" IS NULL AND "voidedAt" IS NULL;
CREATE TABLE "Standing" (
 "matchId" TEXT NOT NULL, cycle INTEGER NOT NULL, "userId" UUID NOT NULL REFERENCES "User"(id),
 points INTEGER NOT NULL CHECK(points>=0), correct INTEGER NOT NULL, attempts INTEGER NOT NULL,
 CHECK(correct BETWEEN 0 AND attempts AND attempts>0),
 PRIMARY KEY ("matchId",cycle,"userId"),
 FOREIGN KEY ("matchId",cycle) REFERENCES "MatchCycle"("matchId",number)
);
CREATE INDEX standing_rank ON "Standing" ("matchId",cycle,points DESC,correct DESC,attempts,"userId");
-- Close historical completed overs and reconstruct the window for an existing live demo.
UPDATE "Over" o SET "settledAt"=now(),"finalRuns"=s.runs FROM
(SELECT "matchId",cycle,innings,"over",sum(runs)::int runs FROM "Ball"
 GROUP BY "matchId",cycle,innings,"over"
 HAVING bool_or((outcome->>'endOver')::boolean OR (outcome->>'endInnings')::boolean)) s
WHERE (o."matchId",o.cycle,o.innings,o.number)=(s."matchId",s.cycle,s.innings,s."over");
WITH current_innings AS (
 SELECT DISTINCT ON (i."matchId") i.* FROM "Innings" i JOIN "MatchCycle" c
 ON (i."matchId",i.cycle)=(c."matchId",c.number) WHERE c."finishedAt" IS NULL
 ORDER BY i."matchId",i.number DESC
), upcoming AS (
 SELECT i."matchId",i.cycle,i.number,coalesce(max(o.number),0)+1 next FROM current_innings i
 LEFT JOIN "Over" o ON (o."matchId",o.cycle,o.innings)=(i."matchId",i.cycle,i.number)
 GROUP BY i."matchId",i.cycle,i.number)
INSERT INTO "Over" ("matchId",cycle,innings,number) SELECT * FROM upcoming WHERE next<=20;
COMMIT;
