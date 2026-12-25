// One free web service. Both modules already handle SIGTERM.
process.env.KB_HOSTED = "true";
process.env.TRUST_EDGE = "true";
process.env.CORS_ORIGIN ??= process.env.RENDER_EXTERNAL_URL;
await import("./server.js");
await import("./worker.js");
export {};
