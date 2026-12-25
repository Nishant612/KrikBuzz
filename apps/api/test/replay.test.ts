import { it, expect, vi } from "vitest";
import { WebSocket } from "ws";
import { replay } from "../src/websocket/replay.js";
import { sequenceAction } from "@krikbuzz/shared";

function fake() {
  const send = vi.fn(),
    close = vi.fn();
  const socket = {
    readyState: WebSocket.OPEN,
    bufferedAmount: 0,
    send,
    close,
  } as unknown as WebSocket;
  return { socket, send, close };
}
const range = (after: number, to: number) =>
  Array.from({ length: Math.min(128, to - after) }, (_, i) => ({
    seq: after + i + 1,
    frames: [String(after + i + 1)],
  }));
it("buffers during head read and page fetch, merges late and duplicate signals", async () => {
  const { socket, send } = fake();
  const peer = replay(socket, 2, {
    head: async () => 200,
    page: async (a, b) => {
      if (a === 2) {
        peer.notify(512);
        peer.notify(255);
        peer.notify(512);
      }
      return range(a, b);
    },
  });
  const opening = peer.start();
  peer.notify(201);
  await opening;
  expect(peer.cursor).toBe(512);
  expect(send.mock.calls.map(([v]) => Number(v))).toEqual(
    Array.from({ length: 510 }, (_, i) => i + 3),
  );
  peer.notify(518);
  await vi.waitFor(() => expect(peer.cursor).toBe(518));
  expect(send).toHaveBeenCalledTimes(516);
});
it("never skips a missing delivery", async () => {
  const { socket, send, close } = fake();
  await replay(socket, 1, {
    head: async () => 3,
    page: async () => range(2, 3),
  }).start();
  expect(send).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledWith(1013, expect.any(String));
});
it("requests retry when PostgreSQL is unavailable", async () => {
  const { socket, close } = fake();
  await replay(socket, 0, {
    head: async () => {
      throw Error();
    },
    page: async () => [],
  }).start();
  expect(close).toHaveBeenCalledWith(1013, expect.any(String));
});
it("bounds slow clients independently", async () => {
  vi.useFakeTimers();
  try {
    const { socket, send, close } = fake();
    Object.defineProperty(socket, "bufferedAmount", { value: 300000 });
    const pending = replay(socket, 0, {
      head: async () => 2,
      page: async (a, b) => range(a, b),
    }).start();
    await vi.advanceTimersByTimeAsync(2200);
    await pending;
    expect(send).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(1013, expect.any(String));
  } finally {
    vi.useRealTimers();
  }
});
it("deduplicates and detects gaps on the client", () => {
  expect([8, 9, 10, 11].map((seq) => sequenceAction(9, seq))).toEqual([
    "duplicate",
    "duplicate",
    "apply",
    "gap",
  ]);
});
