-- The application computes the next state with the pure TypeScript engine.
-- Hold the same prediction cutoff lock as the local writer and reject stale plans.
CREATE FUNCTION public.kb_commit_delivery(p jsonb) RETURNS text
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
DECLARE
  b jsonb := p->'ball';
  g jsonb := p->'game';
  bat jsonb := p->'bat';
  bowl jsonb := p->'bowl';
  s bigint := (b->>'seq')::bigint;
  cy int := (b->>'cycle')::int;
  inn int := (b->>'innings')::int;
  ov int := (b->>'over')::int;
  key_data jsonb := jsonb_build_object('matchId','demo','cycle',cy,'innings',inn,'over',ov);
  prefix text := concat('demo:',cy,':',inn,':',ov,':');
  m record;
  cmd record;
  first_ball boolean;
  final_ball boolean := (b->>'endInnings')::boolean;
  next_inn int := inn;
  next_over int := ov + 1;
  total int;
  actual text;
  leaders jsonb;
  cancelled record;
BEGIN
  SELECT "lastSeq","nextTick" INTO m FROM "Match" WHERE id='demo' FOR NO KEY UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN 'busy'; END IF;
  IF m."lastSeq" <> s - 1 THEN RETURN 'stale'; END IF;
  SELECT r.id,u.role INTO cmd FROM "SimulationRequest" r JOIN "User" u ON u.id=r."adminId"
    WHERE r."matchId"='demo' AND r."processedAt" IS NULL ORDER BY r."createdAt",r.id LIMIT 1 FOR UPDATE OF r;
  IF FOUND THEN UPDATE "SimulationRequest" SET "processedAt"=now() WHERE id=cmd.id; END IF;
  IF m."nextTick">now() AND cmd.role IS DISTINCT FROM 'ADMIN' THEN RETURN 'early'; END IF;
  IF (p->>'start')::boolean THEN
    INSERT INTO "MatchCycle" ("matchId",number,"homeId","awayId")
    VALUES ('demo',cy,(p->>'home')::int,(p->>'away')::int);
  END IF;
  INSERT INTO "Innings" ("matchId",cycle,number,runs,wickets,"legalBalls")
    VALUES ('demo',cy,inn,(b->>'score')::int,(b->>'wickets')::int,(b->>'legalBalls')::int)
    ON CONFLICT ("matchId",cycle,number) DO UPDATE SET runs=excluded.runs,wickets=excluded.wickets,"legalBalls"=excluded."legalBalls";
  IF final_ball AND inn=1 THEN
    INSERT INTO "Innings" ("matchId",cycle,number) VALUES ('demo',cy,2);
  END IF;
  INSERT INTO "Over" ("matchId",cycle,innings,number,"lockedAt") VALUES ('demo',cy,inn,ov,clock_timestamp())
    ON CONFLICT ("matchId",cycle,innings,number) DO UPDATE SET "lockedAt"=clock_timestamp() WHERE "Over"."lockedAt" IS NULL;
  first_ball := FOUND;
  IF first_ball THEN
    INSERT INTO "OutboxEvent"(id,payload) VALUES(prefix||'prediction_locked',key_data||jsonb_build_object('type','prediction_locked'));
  END IF;
  INSERT INTO "Ball" ("matchId",seq,cycle,innings,"over",runs,legal,outcome)
    VALUES ('demo',s,cy,inn,ov,(b->>'runs')::int,(b->>'legal')::boolean,b);
  INSERT INTO "BattingStats" ("matchId",cycle,innings,"playerId",runs,balls,fours,sixes)
    VALUES ('demo',cy,inn,(b#>>'{batter,id}')::int,(bat->>'runs')::int,(bat->>'balls')::int,(bat->>'fours')::int,(bat->>'sixes')::int)
    ON CONFLICT ("matchId",cycle,innings,"playerId") DO UPDATE SET runs=excluded.runs,balls=excluded.balls,fours=excluded.fours,sixes=excluded.sixes;
  INSERT INTO "BowlingStats" ("matchId",cycle,innings,"playerId",runs,balls,wickets)
    VALUES ('demo',cy,inn,(b#>>'{bowler,id}')::int,(bowl->>'runs')::int,(bowl->>'balls')::int,(bowl->>'wickets')::int)
    ON CONFLICT ("matchId",cycle,innings,"playerId") DO UPDATE SET runs=excluded.runs,balls=excluded.balls,wickets=excluded.wickets;
  IF final_ball OR (b->>'endOver')::boolean THEN
    SELECT sum(runs) INTO total FROM "Ball" WHERE "matchId"='demo' AND cycle=cy AND innings=inn AND "over"=ov;
    UPDATE "Over" SET "settledAt"=now(),"finalRuns"=total WHERE "matchId"='demo' AND cycle=cy AND innings=inn AND number=ov AND "settledAt" IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invalid over settlement'; END IF;
    actual := CASE WHEN total<=5 THEN '0-5' WHEN total<=10 THEN '6-10' ELSE '11+' END;
    WITH scored AS (
      UPDATE "Prediction" SET points=(p->'scores'->actual->>bucket)::int
      WHERE "matchId"='demo' AND cycle=cy AND innings=inn AND "over"=ov AND points IS NULL RETURNING "userId",points)
    INSERT INTO "Standing" ("matchId",cycle,"userId",points,correct,attempts)
      SELECT 'demo',cy,"userId",points,(points=10)::int,1 FROM scored ORDER BY "userId"
      ON CONFLICT ("matchId",cycle,"userId") DO UPDATE SET points="Standing".points+excluded.points,
        correct="Standing".correct+excluded.correct,attempts="Standing".attempts+1;
    IF FOUND THEN
      SELECT jsonb_agg(t ORDER BY t.rank) INTO leaders FROM (
        SELECT st."userId",u.name,st.points AS "totalPoints",st.correct AS "correctPredictions",st.attempts,
          round(100.0*st.correct/st.attempts,2)::float AS accuracy,row_number() OVER w AS rank
        FROM "Standing" st JOIN "User" u ON u.id=st."userId" WHERE st."matchId"='demo' AND st.cycle=cy
        WINDOW w AS (ORDER BY st.points DESC,st.correct DESC,st.attempts,st."userId") ORDER BY rank LIMIT 10) t;
      INSERT INTO "OutboxEvent"(id,payload) VALUES(prefix||'leaderboard_update',
        key_data||jsonb_build_object('type','leaderboard_update','runs',total,'bucket',actual,'top',leaders));
    END IF;
  END IF;
  IF final_ball THEN
    FOR cancelled IN UPDATE "Over" SET "voidedAt"=now() WHERE "matchId"='demo' AND cycle=cy AND innings=inn
      AND "lockedAt" IS NULL AND "voidedAt" IS NULL RETURNING number LOOP
      INSERT INTO "OutboxEvent"(id,payload) VALUES(concat('demo:',cy,':',inn,':',cancelled.number,':prediction_locked'),
        key_data||jsonb_build_object('type','prediction_locked','over',cancelled.number,'voided',true));
    END LOOP;
    next_inn := 2; next_over := 1;
    INSERT INTO "OutboxEvent"(id,payload) VALUES(concat('demo:',s,':innings_complete'),
      jsonb_build_object('type','innings_complete','matchId','demo','cycle',cy,'innings',inn,'ballSeq',s));
  END IF;
  IF (final_ball AND inn=1) OR (NOT final_ball AND first_ball AND ov<20) THEN
    INSERT INTO "Over" ("matchId",cycle,innings,number) VALUES ('demo',cy,next_inn,next_over) ON CONFLICT DO NOTHING;
    IF FOUND THEN
      INSERT INTO "OutboxEvent"(id,payload) VALUES(concat('demo:',cy,':',next_inn,':',next_over,':prediction_open'),
        key_data||jsonb_build_object('type','prediction_open','innings',next_inn,'over',next_over));
    END IF;
  END IF;
  IF g->>'result' IS NOT NULL THEN
    UPDATE "MatchCycle" SET result=g->>'result',"finishedAt"=now() WHERE "matchId"='demo' AND number=cy;
  END IF;
  UPDATE "Match" SET state=g,"lastSeq"=s,"nextTick"=now()+(p->>'interval')::int*interval '1 millisecond' WHERE id='demo';
  IF p->'reset' IS NOT NULL THEN
    INSERT INTO "OutboxEvent"(id,payload) VALUES(concat('demo:',s,':match_reset'),p->'reset');
  END IF;
  INSERT INTO "OutboxEvent"(id,payload) VALUES(concat('demo:',s,':ball'),b);
  RETURN 'committed';
END $$;
REVOKE EXECUTE ON FUNCTION public.kb_commit_delivery(jsonb) FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF to_regrole(r) IS NOT NULL THEN EXECUTE format('REVOKE EXECUTE ON FUNCTION public.kb_commit_delivery(jsonb) FROM %I',r); END IF;
  END LOOP;
END $$;
