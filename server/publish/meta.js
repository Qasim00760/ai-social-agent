/**
 * Facebook Page and Instagram professional account, both through the Meta Graph API with the Page
 * access token. Instagram downloads each image from its public link (Supabase storage), so images must be
 * JPEGs on a public URL.
 */
import { apiError, PublishError, sleep } from "./util.js";

const graph = (env) => `https://graph.facebook.com/${env.META_GRAPH_VERSION || "v23.0"}`;

async function post(url, params, fetchImpl, platform) {
  const res = await fetchImpl(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) });
  if (!res.ok) throw await apiError(res, platform);
  return res.json();
}

async function get(url, fetchImpl, platform) {
  const res = await fetchImpl(url);
  if (!res.ok) throw await apiError(res, platform);
  return res.json();
}

export async function facebook({ caption, images = [] }, { env = process.env, fetchImpl = fetch } = {}) {
  const base = `${graph(env)}/${env.META_PAGE_ID}`;
  const token = env.META_PAGE_TOKEN;
  let id;
  if (images.length === 1) {
    const r = await post(`${base}/photos`, { url: images[0].url, message: caption, access_token: token }, fetchImpl, "Facebook");
    id = r.post_id ?? r.id;
  } else if (images.length > 1) {
    // Several photos: upload each unpublished, then one feed post that attaches them all.
    const media = [];
    for (const img of images.slice(0, 10)) {
      const r = await post(`${base}/photos`, { url: img.url, published: false, access_token: token }, fetchImpl, "Facebook");
      media.push({ media_fbid: r.id });
    }
    id = (await post(`${base}/feed`, { message: caption, attached_media: media, access_token: token }, fetchImpl, "Facebook")).id;
  } else {
    id = (await post(`${base}/feed`, { message: caption, access_token: token }, fetchImpl, "Facebook")).id;
  }
  return { id, url: `https://www.facebook.com/${id}` };
}

/** Instagram processes a container before it can be published; wait until it reports FINISHED. */
async function waitReady(id, env, fetchImpl, { tries = 20, delay = 3000 } = {}) {
  for (let i = 0; i < tries; i++) {
    const r = await get(`${graph(env)}/${id}?fields=status_code&access_token=${env.META_PAGE_TOKEN}`, fetchImpl, "Instagram");
    if (r.status_code === "FINISHED" || r.status_code === undefined) return;
    if (r.status_code === "ERROR" || r.status_code === "EXPIRED") throw new PublishError(`Instagram could not process the image (${r.status_code}).`);
    await sleep(delay);
  }
  throw new PublishError("Instagram took too long to process the image. Try publishing again.");
}

export async function instagram({ caption, images = [] }, { env = process.env, fetchImpl = fetch, delay } = {}) {
  if (!images.length) throw new PublishError("Instagram needs at least one image.");
  const base = `${graph(env)}/${env.IG_USER_ID}`;
  const token = env.META_PAGE_TOKEN;
  let creation;
  if (images.length === 1) {
    creation = (await post(`${base}/media`, { image_url: images[0].url, caption, access_token: token }, fetchImpl, "Instagram")).id;
  } else {
    const children = [];
    for (const img of images.slice(0, 10)) {
      const c = (await post(`${base}/media`, { image_url: img.url, is_carousel_item: true, access_token: token }, fetchImpl, "Instagram")).id;
      await waitReady(c, env, fetchImpl, { delay });
      children.push(c);
    }
    creation = (await post(`${base}/media`, { media_type: "CAROUSEL", children: children.join(","), caption, access_token: token }, fetchImpl, "Instagram")).id;
  }
  await waitReady(creation, env, fetchImpl, { delay });
  const { id } = await post(`${base}/media_publish`, { creation_id: creation, access_token: token }, fetchImpl, "Instagram");
  const info = await get(`${graph(env)}/${id}?fields=permalink&access_token=${token}`, fetchImpl, "Instagram").catch(() => ({}));
  return { id, url: info.permalink ?? "https://www.instagram.com/" };
}
