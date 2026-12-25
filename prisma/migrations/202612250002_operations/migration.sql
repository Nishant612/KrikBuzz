CREATE TABLE "OperationalSample" (id text PRIMARY KEY, data jsonb NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now());
