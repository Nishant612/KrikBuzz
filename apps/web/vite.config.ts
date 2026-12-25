import { defineConfig, loadEnv } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
const target = "http://127.0.0.1:" + (process.env.KB_PROXY_PORT || 4000);
const proxy = { "/api": target, "/ws": { target, ws: true } };
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  for (const [key, protocols] of [
    ["VITE_API_URL", ["http:", "https:"]],
    ["VITE_WS_URL", ["ws:", "wss:"]],
  ] as const) {
    const value = env[key];
    if (!value) continue;
    const url = new URL(value);
    if (
      !protocols.some((p) => url.protocol === p) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (key === "VITE_API_URL" && url.pathname !== "/")
    )
      throw Error("Invalid " + key);
  }
  return {
    plugins: [
      react(),
      tailwind(),
      VitePWA({
        registerType: "autoUpdate",
        injectRegister: "script",
        manifest: {
          name: "Krikbuzz Live",
          short_name: "Krikbuzz",
          start_url: "/",
          scope: "/",
          display: "standalone",
          theme_color: "#090f18",
          background_color: "#090f18",
          icons: [
            { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
            {
              src: "/icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any maskable",
            },
          ],
        },
        workbox: {
          importScripts: ["/alerts.js"],
          globPatterns: ["**/*.{js,css,html,woff,woff2,png,webmanifest}"],
          navigateFallback: "/index.html",
          navigateFallbackAllowlist: [
            /^\/(?:scorecard|insights|predict|chat|ask)?(?:\?.*)?$/,
          ],
          clientsClaim: true,
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    server: { proxy, strictPort: true },
    preview: { proxy },
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: "motion",
                test: /[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/,
              },
              {
                name: "react-core",
                test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              },
            ],
          },
        },
      },
    },
  };
});
