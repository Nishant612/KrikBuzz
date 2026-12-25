import { it, expect } from "vitest";
import { buckets, bucketFor, pointsFor } from "../src/predictions/scoring.js";
import { prediction } from "@krikbuzz/shared";
it("includes both boundaries in each run bucket", () => {
  expect([0, 5, 6, 10, 11, 42].map(bucketFor)).toEqual([
    "0-5",
    "0-5",
    "6-10",
    "6-10",
    "11+",
    "11+",
  ]);
  for (const runs of [-1, 0.1, NaN]) expect(() => bucketFor(runs)).toThrow();
});
it("scores all nine bucket combinations symmetrically", () => {
  expect(
    buckets.map((choice) => buckets.map((actual) => pointsFor(choice, actual))),
  ).toEqual([
    [10, 3, 0],
    [3, 10, 3],
    [0, 3, 10],
  ]);
});
it("keeps mandatory fields and rejects invalid or privileged overrides", () => {
  const input = { innings: 1, over: 5, bucket: "6-10" };
  expect(prediction.parse(input)).toEqual(input);
  for (const field of [
    { over: 0 },
    { over: 21 },
    { innings: 3 },
    { bucket: "6+" },
    { points: 10 },
    { userId: "other" },
    { cycle: 0 },
  ])
    expect(prediction.safeParse({ ...input, ...field }).success).toBe(false);
});
