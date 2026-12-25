-- Krikbuzz uses the backend only. Keep Supabase Data API roles out.
DO $$
DECLARE
  target text;
BEGIN
  IF to_regrole('anon') IS NOT NULL AND to_regrole('authenticated') IS NOT NULL THEN
    FOREACH target IN ARRAY ARRAY['_prisma_migrations', 'User', 'SimulationRequest', 'Match', 'Team', 'Player', 'MatchCycle', 'Innings', 'Over', 'Ball', 'BattingStats', 'BowlingStats', 'Prediction', 'ChatMessage', 'InningsSummary', 'OutboxEvent', 'PushSubscription', 'Standing', 'PushJob', 'OperationalSample'] LOOP
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target);
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated, PUBLIC', target);
    END LOOP;
  END IF;
END $$;
