CREATE TABLE IF NOT EXISTS "Membership" (
 "userId" uuid PRIMARY KEY REFERENCES "User"(id),
 "subscriptionId" text UNIQUE,
 "planId" text NOT NULL,
 "createdAt" timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE "Membership" ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF to_regrole('anon') IS NOT NULL AND to_regrole('authenticated') IS NOT NULL THEN
 REVOKE ALL ON "Membership" FROM anon, authenticated, PUBLIC;
 END IF;
END $$;
