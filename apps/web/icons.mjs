import { fileURLToPath } from "node:url";
import sharp from "sharp";
const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 64 64"><rect width="64" height="64" fill="#101d2d"/><path fill="#60efb1" transform="translate(12 12)" d="M9 4h10l-4 15L29 4h11L23 22l10 14H21l-8-12-3 12H0Z"/></svg>',
);
for (const size of [192, 512])
  await sharp(svg)
    .resize(size)
    .png()
    .toFile(
      fileURLToPath(new URL("./public/icon-" + size + ".png", import.meta.url)),
    );
