/**
 * X (Twitter) API v2: upload images to /2/media/upload, then create the post with /2/tweets.
 * Signed with OAuth 1.0a user context (the app's API key and secret plus the account's access token
 * and secret, all from the X developer console). X charges per post on its pay-per-use plan.
 */
import { createHmac, randomBytes } from "node:crypto";
import { apiError } from "./util.js";

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** OAuth 1.0a Authorization header. Form or multipart body fields are not part of the signature for JSON/multipart requests. */
export function oauthHeader({ method, url, env, nonce = randomBytes(16).toString("hex"), timestamp = Math.floor(Date.now() / 1000) }) {
  const oauth = {
    oauth_consumer_key: env.X_API_KEY,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: String(timestamp),
    oauth_token: env.X_ACCESS_TOKEN,
    oauth_version: "1.0",
  };
  const u = new URL(url);
  const params = { ...oauth, ...Object.fromEntries(u.searchParams) };
  const paramString = Object.keys(params)
    .sort()
    .map((k) => `${enc(k)}=${enc(params[k])}`)
    .join("&");
  const base = [method.toUpperCase(), enc(`${u.origin}${u.pathname}`), enc(paramString)].join("&");
  const key = `${enc(env.X_API_SECRET)}&${enc(env.X_ACCESS_SECRET)}`;
  const signature = createHmac("sha1", key).update(base).digest("base64");
  return "OAuth " + Object.entries({ ...oauth, oauth_signature: signature }).map(([k, v]) => `${enc(k)}="${enc(v)}"`).join(", ");
}

const API = "https://api.x.com/2";

export async function x({ caption, images = [] }, { env = process.env, fetchImpl = fetch } = {}) {
  const mediaIds = [];
  for (const img of images.slice(0, 4)) {
    const url = `${API}/media/upload`;
    const form = new FormData();
    form.append("media", new Blob([img.bytes], { type: "image/jpeg" }), "post.jpg");
    form.append("media_category", "tweet_image");
    const res = await fetchImpl(url, { method: "POST", headers: { Authorization: oauthHeader({ method: "POST", url, env }) }, body: form });
    if (!res.ok) throw await apiError(res, "X media upload");
    const data = await res.json();
    mediaIds.push(data.data?.id ?? data.media_id_string);
  }
  const url = `${API}/tweets`;
  const res = await fetchImpl(url, {
    method: "POST",
    headers: { Authorization: oauthHeader({ method: "POST", url, env }), "Content-Type": "application/json" },
    body: JSON.stringify({ text: caption, ...(mediaIds.length && { media: { media_ids: mediaIds } }) }),
  });
  if (!res.ok) throw await apiError(res, "X");
  const { data } = await res.json();
  return { id: data.id, url: `https://x.com/i/web/status/${data.id}` };
}
