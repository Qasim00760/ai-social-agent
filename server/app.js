import express from "express";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { createDefaultDb } from "./db.js";
import { ModelError } from "./llm/gemini.js";
import { createGroqVision } from "./llm/groq.js";
import { createDefaultGenerator } from "./llm/providers.js";
import { createNotifier } from "./notify.js";
import { createPipeline } from "./pipeline.js";
import { PLATFORM_IDS } from "./platforms.js";
import { connections } from "./publish/index.js";

const platformList = z.array(z.enum(PLATFORM_IDS)).min(1, "Pick at least one account.");
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #0E9AA7.");

const schemas = {
  create: z.discriminatedUnion("mode", [
    z.object({
      mode: z.literal("generate"),
      idea: z.string().trim().min(10, "Describe the idea in a sentence or two.").max(2000),
      notes: z.string().trim().max(4000).default(""),
      material: z.array(z.object({ url: z.string().min(1), name: z.string().max(200) })).max(6).default([]),
      platforms: platformList,
      format: z.enum(["single", "carousel"]).default("single"),
    }),
    z.object({
      mode: z.literal("upload"),
      platforms: platformList,
      uploads: z.object({
        kind: z.enum(["image", "carousel", "pdf"]),
        files: z.array(z.object({ url: z.string().min(1), name: z.string().max(200) })).max(20).default([]),
        pdf: z.object({ url: z.string().min(1), name: z.string().max(200) }).optional(),
        pages: z.array(z.object({ url: z.string().min(1), name: z.string().max(200) })).max(20).default([]),
        caption: z.string().max(3000).default(""),
      }),
    }),
  ]),
  note: z.object({ note: z.string().trim().max(1000).optional() }),
  approveText: z.object({ captions: z.record(z.string(), z.string().max(4000)).optional() }),
  design: z.object({ platform: z.enum(PLATFORM_IDS), note: z.string().trim().max(1000).optional() }),
  publish: z.object({ platform: z.enum(PLATFORM_IDS) }),
  brand: z
    .object({
      company: z.string().trim().min(1).max(80),
      primary_color: hex,
      secondary_colors: z.array(hex).max(5),
      logo_url: z.string().max(1000),
      voice: z.string().trim().min(10).max(2000),
      website: z.string().trim().max(200),
      handle: z.string().trim().max(80),
    })
    .partial(),
  settings: z.object({ auto_accept_text: z.boolean(), auto_accept_design: z.boolean(), notify_email: z.string().trim().max(200) }).partial(),
  sign: z.object({ name: z.string().min(1).max(200), folder: z.enum(["material", "uploads", "brand"]) }),
};

function sendError(res, err) {
  if (err instanceof ModelError) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(err.status || 500).json({ error: err.message || "Something went wrong on the server." });
}

/** The dashboard can publish to real accounts, so every API call needs the admin password. */
function requireAdmin(password) {
  return (req, res, next) => {
    if (!password) return next(); // local development without a password
    const given = Buffer.from(String(req.headers["x-admin-key"] ?? ""));
    const want = Buffer.from(password);
    if (given.length === want.length && timingSafeEqual(given, want)) return next();
    res.status(401).json({ error: "Wrong or missing password." });
  };
}

export function createApp({
  env = process.env,
  db = createDefaultDb(env),
  generate = createDefaultGenerator(env),
  vision = env.GROQ_API_KEY ? createGroqVision({ apiKey: env.GROQ_API_KEY }) : null,
  notifier = createNotifier(env),
  pipeline,
} = {}) {
  pipeline ??= createPipeline({ db, generate, vision, notifier, env });
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: "200kb" })); // files go straight to storage, never through this server

  // Media saved in memory when Supabase is not set up (local development only).
  app.get("/api/media/*path", (req, res) => {
    const f = db.file?.(req.params.path.join("/"));
    if (!f) return res.status(404).end();
    res.type(f.contentType).send(f.bytes);
  });

  app.get("/api/health", (_req, res) => res.json({ ok: true, auth: Boolean(env.ADMIN_PASSWORD) }));

  app.use("/api", requireAdmin(env.ADMIN_PASSWORD));

  const route = (schema, handler) => async (req, res) => {
    const parsed = schema ? schema.safeParse(req.body ?? {}) : { success: true, data: {} };
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return res.status(400).json({ error: first.message, field: first.path.join(".") });
    }
    try {
      res.json(await handler(parsed.data, req));
    } catch (err) {
      sendError(res, err);
    }
  };
  const found = async (id) => {
    const post = await db.getPost(id);
    if (!post) throw Object.assign(new Error("Post not found."), { status: 404 });
    return post;
  };

  app.get("/api/status", route(null, async () => ({
    storage: db.kind,
    models: { groq: Boolean(env.GROQ_API_KEY), gemini: Boolean(env.GEMINI_API_KEY) },
    email: notifier.ready,
    platforms: connections(env),
  })));

  app.get("/api/brand", route(null, () => db.getBrand()));
  app.put("/api/brand", route(schemas.brand, (b) => db.saveBrand(b)));
  app.get("/api/settings", route(null, () => db.getSettings()));
  app.put("/api/settings", route(schemas.settings, (s) => db.saveSettings(s)));

  /** A one-time upload link: the browser sends the file straight to storage. */
  app.post("/api/uploads/sign", route(schemas.sign, ({ name, folder }) => {
    const safe = name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").slice(-80);
    return db.signUpload(`${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`);
  }));
  // Local memory storage receives the file here instead of Supabase.
  app.put("/api/media/*path", express.raw({ type: "*/*", limit: "25mb" }), async (req, res) => {
    if (db.kind !== "memory") return res.status(404).end();
    res.json({ url: await db.upload(req.params.path.join("/"), req.body, req.headers["content-type"] || "application/octet-stream") });
  });

  app.get("/api/posts", route(null, () => db.listPosts(50)));
  app.get("/api/posts/:id", route(null, (_b, req) => found(req.params.id)));
  app.post("/api/posts", route(schemas.create, async (body) => {
    if (body.mode === "upload") {
      const u = body.uploads;
      if (u.kind === "pdf" ? !u.pdf : !u.files.length) throw Object.assign(new Error("Add the file to upload."), { status: 400 });
      return db.createPost({ mode: "upload", platforms: body.platforms, uploads: u, status: "ready", idea: "", notes: "", format: u.kind === "image" ? "single" : "carousel" });
    }
    return db.createPost({ ...body, status: "new" });
  }));

  app.post("/api/posts/:id/text", route(schemas.note, async ({ note }, req) => {
    await found(req.params.id);
    return pipeline.runText(req.params.id, { note });
  }));
  app.post("/api/posts/:id/text/approve", route(schemas.approveText, async ({ captions }, req) => {
    await found(req.params.id);
    return pipeline.approveText(req.params.id, captions);
  }));
  app.post("/api/posts/:id/design", route(schemas.design, async ({ platform, note }, req) => {
    const post = await found(req.params.id);
    if (!["text_approved", "designing", "design_review", "ready"].includes(post.status)) throw Object.assign(new Error("Approve the captions first."), { status: 409 });
    return pipeline.runDesign(req.params.id, platform, { note });
  }));
  app.post("/api/posts/:id/design/finish", route(null, async (_b, req) => {
    await found(req.params.id);
    return pipeline.finishDesigns(req.params.id);
  }));
  app.post("/api/posts/:id/design/approve", route(null, async (_b, req) => {
    await found(req.params.id);
    return pipeline.approveDesign(req.params.id);
  }));
  app.post("/api/posts/:id/publish", route(schemas.publish, async ({ platform }, req) => {
    await found(req.params.id);
    return pipeline.publishTo(req.params.id, platform);
  }));
  app.post("/api/posts/:id/publish/finish", route(null, async (_b, req) => {
    await found(req.params.id);
    return pipeline.finishPublishing(req.params.id);
  }));

  app.use((err, _req, res, _next) => {
    if (err.type === "entity.too.large") return res.status(413).json({ error: "The request is too large." });
    if (err.type === "entity.parse.failed") return res.status(400).json({ error: "The request body is not valid JSON." });
    console.error(err);
    res.status(500).json({ error: "Something went wrong on the server." });
  });
  return app;
}
