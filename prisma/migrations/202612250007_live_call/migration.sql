-- Both simulator writers already save the complete ball in outcome.
CREATE FUNCTION public.kb_live_call() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.commentary := NEW.outcome->>'commentary';
  NEW."commentarySource" := NEW.outcome->>'commentarySource';
  RETURN NEW;
END;
$$;
CREATE TRIGGER kb_live_call BEFORE INSERT ON public."Ball"
FOR EACH ROW WHEN (NEW.commentary IS NULL AND NEW.outcome->>'commentary' IS NOT NULL)
EXECUTE FUNCTION public.kb_live_call();
