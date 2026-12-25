import pg from "pg";
const password = process.env.RUNTIME_PASS;
if (!/^[a-f0-9]{64}$/.test(password ?? ""))
  throw Error("Generate a 32-byte hex runtime password");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query("BEGIN");
  const existing = await client.query(
    "SELECT 1 FROM pg_roles WHERE rolname='krikbuzz_app'",
  );
  if (!existing.rowCount) await client.query("CREATE ROLE krikbuzz_app LOGIN");
  await client.query(
    "ALTER ROLE krikbuzz_app NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '" +
      password +
      "'",
  );
  await client.query("GRANT USAGE ON SCHEMA public TO krikbuzz_app");
  await client.query(
    "GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO krikbuzz_app",
  );
  await client.query(
    'REVOKE ALL ON TABLE "_prisma_migrations" FROM krikbuzz_app',
  );
  await client.query(
    "GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO krikbuzz_app",
  );
  await client.query("COMMIT");
  console.log("Runtime grants applied");
} catch {
  throw Error("Could not provision runtime role");
} finally {
  await client.end();
}
