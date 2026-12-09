/**
 * Storage for the brand kit, settings, posts, design history and media files.
 *
 * Production uses Supabase (Postgres tables + a public "media" bucket, because Instagram and Threads fetch
 * images from a public link). Without Supabase keys the same interface runs in memory, which is what the
 * tests use and what lets the app start locally before Supabase is set up.
 */
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

export const DEFAULT_BRAND = {
  company: "Your Software House",
  primary_color: "#0E9AA7", // the teal blue every post must carry
  secondary_colors: ["#0B2E3F", "#F4B942", "#F2F5F7"],
  logo_url: "",
  voice:
    "We are a small, hands-on software house. We talk like engineers who enjoy their work: clear, honest and a little proud of what the team shipped. We share real stories and lessons, never hype.",
  website: "",
  handle: "",
};

export const DEFAULT_SETTINGS = { auto_accept_text: false, auto_accept_design: false, notify_email: "" };

const BUCKET = "media";

export function createMemoryDb({ publicBase = "/api/media" } = {}) {
  let brand = { ...DEFAULT_BRAND };
  let settings = { ...DEFAULT_SETTINGS };
  const posts = new Map();
  const history = [];
  const files = new Map();
  return {
    kind: "memory",
    async getBrand() { return brand; },
    async saveBrand(patch) { brand = { ...brand, ...patch }; return brand; },
    async getSettings() { return settings; },
    async saveSettings(patch) { settings = { ...settings, ...patch }; return settings; },
    async createPost(p) {
      const post = { id: randomUUID(), created_at: new Date().toISOString(), log: [], captions: {}, designs: {}, results: {}, ...p };
      posts.set(post.id, post);
      return post;
    },
    async getPost(id) { return posts.get(id) ?? null; },
    async updatePost(id, patch) {
      const post = { ...posts.get(id), ...patch, updated_at: new Date().toISOString() };
      posts.set(id, post);
      return post;
    },
    async listPosts(limit = 50) {
      return [...posts.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
    },
    async addDesign(row) { history.push({ ...row, created_at: new Date().toISOString() }); },
    async recentDesigns(limit = 8) { return history.slice(-limit).reverse(); },
    async upload(path, bytes, contentType) {
      files.set(path, { bytes: Buffer.from(bytes), contentType });
      return `${publicBase}/${path}`;
    },
    async signUpload(path) { return { path, signedUrl: `${publicBase}/${path}`, token: "", publicUrl: `${publicBase}/${path}`, memory: true }; },
    publicUrl(path) { return `${publicBase}/${path}`; },
    file(path) { return files.get(path) ?? null; },
  };
}

export function createSupabaseDb({ url, key }) {
  const sb = createClient(url, key, { auth: { persistSession: false } });
  const one = async (q) => {
    const { data, error } = await q;
    if (error) throw new Error(`Database error: ${error.message}`);
    return data;
  };
  return {
    kind: "supabase",
    async getBrand() {
      const row = await one(sb.from("brand_kit").select("*").eq("id", 1).maybeSingle());
      return { ...DEFAULT_BRAND, ...(row ?? {}) };
    },
    async saveBrand(patch) {
      return one(sb.from("brand_kit").upsert({ id: 1, ...patch, updated_at: new Date().toISOString() }).select().single());
    },
    async getSettings() {
      const row = await one(sb.from("settings").select("*").eq("id", 1).maybeSingle());
      return { ...DEFAULT_SETTINGS, ...(row ?? {}) };
    },
    async saveSettings(patch) {
      return one(sb.from("settings").upsert({ id: 1, ...patch }).select().single());
    },
    async createPost(p) {
      return one(sb.from("posts").insert({ log: [], captions: {}, designs: {}, results: {}, ...p }).select().single());
    },
    async getPost(id) {
      return one(sb.from("posts").select("*").eq("id", id).maybeSingle());
    },
    async updatePost(id, patch) {
      return one(sb.from("posts").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select().single());
    },
    async listPosts(limit = 50) {
      return one(sb.from("posts").select("*").order("created_at", { ascending: false }).limit(limit));
    },
    async addDesign(row) {
      await one(sb.from("design_history").insert(row));
    },
    async recentDesigns(limit = 8) {
      return one(sb.from("design_history").select("*").order("created_at", { ascending: false }).limit(limit));
    },
    async upload(path, bytes, contentType) {
      const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
      if (error) throw new Error(`Upload failed: ${error.message}`);
      return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    },
    /** A one-time link the browser uses to upload a big file straight to storage (Vercel limits request bodies to 4.5 MB). */
    async signUpload(path) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error) throw new Error(`Could not prepare the upload: ${error.message}`);
      return { path, signedUrl: data.signedUrl, token: data.token, publicUrl: sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl };
    },
    publicUrl(path) {
      return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
    },
    file() {
      return null;
    },
  };
}

export function createDefaultDb(env = process.env) {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) return createSupabaseDb({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_ROLE_KEY });
  console.warn("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set: using in-memory storage (data is lost on restart).");
  return createMemoryDb();
}

/** Add one line to a post's activity log, which the dashboard shows as the agents' timeline. */
export async function logEvent(db, post, agent, message, extra = {}) {
  const log = [...(post.log ?? []), { at: new Date().toISOString(), agent, message, ...extra }];
  return db.updatePost(post.id, { log });
}
