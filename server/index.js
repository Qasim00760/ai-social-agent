import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApp } from "./app.js";

const app = createApp();
const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");

// After `npm run build`, the same server also serves the dashboard.
if (existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(join(dist, "index.html")));
}

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => {
  console.log(`Social Agent server on http://localhost:${port}`);
  if (!process.env.GROQ_API_KEY && !process.env.GEMINI_API_KEY) console.warn("No AI key set. Copy .env.example to .env and add GROQ_API_KEY or GEMINI_API_KEY.");
});
