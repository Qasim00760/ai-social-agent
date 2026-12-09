/**
 * Threads API (graph.threads.net). Threads uses its own user access token (threads_basic and
 * threads_content_publish permissions), separate from the Facebook Page token.
 */
import { apiError, PublishError, sleep } from "./util.js";

const API = "https://graph.threads.net/v1.0";

async function call(url, params, fetchImpl) {
  const res = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params) });
  if (!res.ok) throw await apiError(res, "Threads");
  return res.json();
}

async function waitReady(id, env, fetchImpl, delay = 3000) {
  for (let i = 0; i < 20; i++) {
    const res = await fetchImpl(`${API}/${id}?fields=status,error_message&access_token=${env.THREADS_ACCESS_TOKEN}`);
    if (!res.ok) throw await apiError(res, "Threads");
    const r = await res.json();
    if (r.status === "FINISHED" || r.status === undefined) return;
    if (r.status === "ERROR" || r.status === "EXPIRED") throw new PublishError(`Threads could not process the media: ${r.error_message ?? r.status}.`);
    await sleep(delay);
  }
  throw new PublishError("Threads took too long to process the image. Try publishing again.");
}

export async function threads({ caption, images = [] }, { env = process.env, fetchImpl = fetch, delay } = {}) {
  const base = `${API}/${env.THREADS_USER_ID}`;
  const token = env.THREADS_ACCESS_TOKEN;
  let creation;
  if (!images.length) creation = (await call(`${base}/threads`, { media_type: "TEXT", text: caption, access_token: token }, fetchImpl)).id;
  else if (images.length === 1) creation = (await call(`${base}/threads`, { media_type: "IMAGE", image_url: images[0].url, text: caption, access_token: token }, fetchImpl)).id;
  else {
    const children = [];
    for (const img of images.slice(0, 20)) {
      children.push((await call(`${base}/threads`, { media_type: "IMAGE", image_url: img.url, is_carousel_item: "true", access_token: token }, fetchImpl)).id);
    }
    for (const c of children) await waitReady(c, env, fetchImpl, delay);
    creation = (await call(`${base}/threads`, { media_type: "CAROUSEL", children: children.join(","), text: caption, access_token: token }, fetchImpl)).id;
  }
  await waitReady(creation, env, fetchImpl, delay);
  const { id } = await call(`${base}/threads_publish`, { creation_id: creation, access_token: token }, fetchImpl);
  const res = await fetchImpl(`${API}/${id}?fields=permalink&access_token=${token}`).catch(() => null);
  const info = res?.ok ? await res.json() : {};
  return { id, url: info.permalink ?? "https://www.threads.net/" };
}
