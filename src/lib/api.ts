export type PlatformId = "linkedin" | "x" | "instagram" | "facebook" | "threads";

export const PLATFORMS: { id: PlatformId; label: string; mark: string; size: string; slide: string }[] = [
  { id: "linkedin", label: "LinkedIn", mark: "in", size: "1200 x 1200", slide: "1080 x 1350, posted as a PDF" },
  { id: "instagram", label: "Instagram", mark: "IG", size: "1080 x 1350", slide: "1080 x 1350" },
  { id: "facebook", label: "Facebook", mark: "f", size: "1200 x 630", slide: "1080 x 1080" },
  { id: "x", label: "X", mark: "X", size: "1600 x 900", slide: "1600 x 900, first 4 slides" },
  { id: "threads", label: "Threads", mark: "Th", size: "1080 x 1440", slide: "1080 x 1440" },
];
export const label = (id: string) => PLATFORMS.find((p) => p.id === id)?.label ?? id;

export type LogEntry = { at: string; agent: string; message: string; problems?: unknown[] };
export type Design = {
  images: string[];
  pdf: string;
  layout: string;
  background: string;
  accent: string;
  fonts: string;
  size: { w: number; h: number };
  approved: boolean;
  problems: string[];
  tries: number;
};
export type Result = { ok: boolean; url?: string; error?: string; at?: string };
export type FileRef = { url: string; name: string };
export type Post = {
  id: string;
  created_at: string;
  mode: "generate" | "upload";
  idea: string;
  notes: string;
  material: FileRef[];
  platforms: PlatformId[];
  format: "single" | "carousel";
  status: string;
  captions: Record<string, string>;
  text_check?: { approved: boolean; problems: { platform: string; problem: string }[]; instruction: string };
  designs: Record<string, Design>;
  uploads?: { kind: "image" | "carousel" | "pdf"; files: FileRef[]; pdf?: FileRef; pages: FileRef[]; caption: string };
  results: Record<string, Result>;
  log: LogEntry[];
};
export type Brand = {
  company: string;
  primary_color: string;
  secondary_colors: string[];
  logo_url: string;
  voice: string;
  website: string;
  handle: string;
};
export type Settings = { auto_accept_text: boolean; auto_accept_design: boolean; notify_email: string };
export type Status = {
  storage: "memory" | "supabase";
  models: { groq: boolean; gemini: boolean };
  email: boolean;
  platforms: Record<PlatformId, { connected: boolean; missing: string[] }>;
};

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const KEY = "social-agent-key";
export const getKey = () => localStorage.getItem(KEY) ?? "";
export const setKey = (k: string) => localStorage.setItem(KEY, k);

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", "x-admin-key": getKey() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data as T;
  if (res.status === 504) throw new ApiError("The server took too long to answer. Try again.", 504);
  throw new ApiError(data?.error || `Request failed (${res.status}).`, res.status);
}

export const api = {
  health: () => call<{ ok: boolean; auth: boolean }>("GET", "/api/health"),
  status: () => call<Status>("GET", "/api/status"),
  brand: () => call<Brand>("GET", "/api/brand"),
  saveBrand: (b: Partial<Brand>) => call<Brand>("PUT", "/api/brand", b),
  settings: () => call<Settings>("GET", "/api/settings"),
  saveSettings: (s: Partial<Settings>) => call<Settings>("PUT", "/api/settings", s),
  posts: () => call<Post[]>("GET", "/api/posts"),
  post: (id: string) => call<Post>("GET", `/api/posts/${id}`),
  create: (body: unknown) => call<Post>("POST", "/api/posts", body),
  writeText: (id: string, note?: string) => call<Post>("POST", `/api/posts/${id}/text`, { note }),
  approveText: (id: string, captions: Record<string, string>) => call<Post>("POST", `/api/posts/${id}/text/approve`, { captions }),
  design: (id: string, platform: PlatformId, note?: string) => call<Post>("POST", `/api/posts/${id}/design`, { platform, note }),
  finishDesign: (id: string) => call<Post>("POST", `/api/posts/${id}/design/finish`, {}),
  approveDesign: (id: string) => call<Post>("POST", `/api/posts/${id}/design/approve`, {}),
  publish: (id: string, platform: PlatformId) => call<Post>("POST", `/api/posts/${id}/publish`, { platform }),
  finishPublish: (id: string) => call<Post>("POST", `/api/posts/${id}/publish/finish`, {}),
  sign: (name: string, folder: "material" | "uploads" | "brand") =>
    call<{ path: string; signedUrl: string; token: string; publicUrl: string; memory?: boolean }>("POST", "/api/uploads/sign", { name, folder }),
};

/** Send a file straight to storage with a one-time link, so big files never pass through the server. */
export async function uploadFile(file: Blob, name: string, folder: "material" | "uploads" | "brand"): Promise<FileRef> {
  const s = await api.sign(name, folder);
  const res = await fetch(s.signedUrl, {
    method: "PUT",
    headers: { "Content-Type": file.type || "application/octet-stream", ...(s.memory ? { "x-admin-key": getKey() } : {}) },
    body: file,
  });
  if (!res.ok) throw new ApiError(`Upload failed (${res.status}).`, res.status);
  return { url: s.publicUrl, name };
}

export const STATUS_TEXT: Record<string, string> = {
  new: "Starting",
  writing: "Writing captions",
  text_review: "Captions need review",
  text_approved: "Captions approved",
  designing: "Designing",
  design_review: "Designs need review",
  ready: "Ready to publish",
  publishing: "Publishing",
  published: "Live",
  partly_published: "Partly live",
  failed: "Not published",
};
