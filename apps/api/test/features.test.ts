import { describe, it, expect, vi } from "vitest";
import { feed, entitled } from "../src/features.js";
describe("cloud features", () => {
  it("only unlocks an active paid current plan", () => {
    const sub = {
      status: "active",
      paid_count: 1,
      plan_id: "plan_a",
      current_end: Date.now() / 1000 + 3600,
    };
    expect(entitled(sub, "plan_a")).toBe(true);
    expect(entitled(sub, "plan_b")).toBe(false);
    for (const patch of [
      { paid_count: 0 },
      { current_end: 1 },
      { status: "created" },
      { status: "cancelled" },
    ])
      expect(entitled({ ...sub, ...patch }, "plan_a")).toBe(false);
  });
  it("shares delayed scores without exposing upstream metadata", async () => {
    const request = vi.fn(async () =>
      Response.json({
        status: "success",
        data: [
          {
            id: "a",
            name: "A vs B",
            status: "In progress",
            score: [{ inning: "A", r: 70, w: 2, o: 8 }],
            apikey: "private",
          },
        ],
      }),
    );
    const get = feed(request);
    const first = await get("test");
    expect(first.matches[0]?.score?.[0]?.r).toBe(70);
    expect(JSON.stringify(first)).not.toContain("private");
    await get("test");
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("does not spend repeated requests on a failed feed", async () => {
    const request = vi.fn(async () => Response.json({ status: "failure" }));
    const get = feed(request);
    await expect(get("test")).rejects.toThrow();
    await expect(get("test")).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
});
