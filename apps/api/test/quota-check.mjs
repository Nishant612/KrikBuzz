import { createClient } from "redis";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { reserve, caps, quotaKeys } from "../dist/ai/provider.js";
const url = process.env.REDIS_URL;
assert.equal(new URL(url).hostname, "127.0.0.1");
const client = createClient({ url });
await client.connect();
const prefix = randomUUID();
const keys = (task) => quotaKeys(task).map((k) => prefix + k);
async function take(task) {
  return client.eval(reserve, {
    keys: keys(task),
    arguments: [
      String(task === "commentary" ? 4 : caps[task]),
      randomUUID(),
      task === "chat" ? "6" : "4",
      task === "commentary" ? "85" : "81",
    ],
  });
}
try {
  for (let i = 0; i < 80; i++) {
    if (i % 6 === 0) await client.del(keys("chat")[0]);
    assert.equal(await take("chat"), 1);
    if (i === 5) assert.equal(await take("chat"), 0);
  }
  assert.equal(await take("chat"), 0);
  assert.equal(await take("ask"), 1);
  assert.equal(await take("summary"), 0);
  await client.del(keys("chat")[0]);
  for (let i = 0; i < 4; i++) assert.equal(await take("commentary"), 1);
  await client.del(keys("chat")[0]);
  assert.equal(await take("commentary"), 0);
  assert.equal(await take("chat"), 0);
  console.log(
    "PASS 80 distinct moderation reservations across simulated minutes, six per minute, four reserved commentary calls and 85 total",
  );
} finally {
  await client.del(keys("chat"));
  client.destroy();
}
