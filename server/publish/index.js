/**
 * Publishing Agent: sends a finished post to one platform with that platform's own API.
 * Keys and tokens come only from environment variables (the hosting settings or a local .env file).
 *
 * Every adapter takes the same shape:
 *   { caption, images: [{ url, bytes }], pdf?: { url, bytes, title } }
 * and returns { id, url }.
 */
import { linkedin } from "./linkedin.js";
import { x } from "./x.js";
import { facebook, instagram } from "./meta.js";
import { threads } from "./threads.js";

export const ADAPTERS = { linkedin, x, facebook, instagram, threads };

/** Which env vars each platform needs. The dashboard shows a platform as connected only when all are set. */
export const REQUIRED_ENV = {
  linkedin: ["LINKEDIN_ACCESS_TOKEN", "LINKEDIN_AUTHOR_URN"],
  x: ["X_API_KEY", "X_API_SECRET", "X_ACCESS_TOKEN", "X_ACCESS_SECRET"],
  facebook: ["META_PAGE_ID", "META_PAGE_TOKEN"],
  instagram: ["IG_USER_ID", "META_PAGE_TOKEN"],
  threads: ["THREADS_USER_ID", "THREADS_ACCESS_TOKEN"],
};

export function connections(env = process.env) {
  return Object.fromEntries(Object.entries(REQUIRED_ENV).map(([p, keys]) => [p, { connected: keys.every((k) => env[k]), missing: keys.filter((k) => !env[k]) }]));
}

export { apiError, PublishError, sleep } from "./util.js";
