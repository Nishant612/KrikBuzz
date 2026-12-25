ALTER TABLE "Match" ADD COLUMN state JSONB, ADD COLUMN "nextTick" TIMESTAMPTZ;
ALTER TABLE "MatchCycle" ADD COLUMN result TEXT CHECK(result IN ('home','away','tie'));
ALTER TABLE "Player" ADD COLUMN slot INTEGER CHECK(slot BETWEEN 0 AND 10), ADD UNIQUE ("teamId",slot);
INSERT INTO "Team"(name) VALUES ('Harbour Hawks'),('Valley Comets');
INSERT INTO "Player"(name,"teamId",slot)
SELECT player, id, pos-1 FROM "Team", unnest(ARRAY['Arin Mehta','Dev Kale','Kabir Rai','Neil Das','Rehan Ali','Yash Batra','Ravi Sen','Jay Rao','Taran Bose','Om Dey','Rishi Lal']) WITH ORDINALITY AS roster(player,pos) WHERE name='Harbour Hawks';
INSERT INTO "Player"(name,"teamId",slot)
SELECT player, id, pos-1 FROM "Team", unnest(ARRAY['Veer Raina','Adil Mir','Anay Kapoor','Ayan Gill','Ishaan Paul','Noor Malik','Sam Roy','Nikhil Shah','Arjun Deo','Rohan Patil','Manav Jain']) WITH ORDINALITY AS roster(player,pos) WHERE name='Valley Comets';
