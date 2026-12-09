/**
 * LinkedIn Posts API (/rest/posts). Works with the self-serve "Share on LinkedIn" product (w_member_social)
 * for a personal profile, or with w_organization_social for a company page.
 * One image, several images (multi-image post) or a PDF document (how LinkedIn shows a carousel).
 */
import { apiError, PublishError } from "./util.js";

const API = "https://api.linkedin.com/rest";

/** LinkedIn wants a monthly version header; versions stay valid for about a year, so default to two months ago. */
export function linkedinVersion(env = process.env, now = new Date()) {
  if (env.LINKEDIN_VERSION) return env.LINKEDIN_VERSION;
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Accept the bare member id too ("ThDg..."), not only the full "urn:li:person:ThDg...". */
export const authorUrn = (env) => {
  const v = (env.LINKEDIN_AUTHOR_URN || "").trim();
  return v.startsWith("urn:") ? v : `urn:li:person:${v}`;
};

function headers(env) {
  return {
    Authorization: `Bearer ${env.LINKEDIN_ACCESS_TOKEN}`,
    "LinkedIn-Version": linkedinVersion(env),
    "X-Restli-Protocol-Version": "2.0.0",
    "Content-Type": "application/json",
  };
}

async function uploadAsset(kind, bytes, env, fetchImpl) {
  const init = await fetchImpl(`${API}/${kind}?action=initializeUpload`, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({ initializeUploadRequest: { owner: authorUrn(env) } }),
  });
  if (!init.ok) throw await apiError(init, `LinkedIn (${kind} upload)`);
  const { value } = await init.json();
  const put = await fetchImpl(value.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${env.LINKEDIN_ACCESS_TOKEN}` }, body: bytes });
  if (!put.ok) throw await apiError(put, "LinkedIn upload");
  return value.image ?? value.document;
}

export async function linkedin({ caption, images = [], pdf }, { env = process.env, fetchImpl = fetch } = {}) {
  let content;
  if (pdf) {
    const id = await uploadAsset("documents", pdf.bytes, env, fetchImpl);
    content = { media: { title: pdf.title || "Carousel", id } };
  } else if (images.length === 1) {
    content = { media: { id: await uploadAsset("images", images[0].bytes, env, fetchImpl) } };
  } else if (images.length > 1) {
    const ids = [];
    for (const img of images.slice(0, 20)) ids.push(await uploadAsset("images", img.bytes, env, fetchImpl));
    content = { multiImage: { images: ids.map((id) => ({ id, altText: "" })) } };
  }
  const res = await fetchImpl(`${API}/posts`, {
    method: "POST",
    headers: headers(env),
    body: JSON.stringify({
      author: authorUrn(env),
      commentary: escapeLittleText(caption),
      visibility: "PUBLIC",
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      ...(content && { content }),
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    }),
  });
  if (res.status !== 201 && !res.ok) throw await apiError(res, "LinkedIn");
  const id = res.headers.get("x-restli-id") || res.headers.get("x-linkedin-id");
  if (!id) throw new PublishError("LinkedIn accepted the post but returned no id.");
  return { id, url: `https://www.linkedin.com/feed/update/${id}/` };
}

/**
 * The commentary field uses LinkedIn's "little text" format: these characters must be escaped, and a
 * hashtag is written as {hashtag|\#|word} so it stays a clickable hashtag.
 */
export function escapeLittleText(t) {
  const esc = (s) => s.replace(/[\\|{}@[\]()<>#*_~]/g, (c) => `\\${c}`);
  return t
    .split(/(#[\p{L}\p{N}_]+)/u)
    .map((part) => (/^#[\p{L}\p{N}_]+$/u.test(part) ? `{hashtag|\\#|${esc(part.slice(1))}}` : esc(part)))
    .join("");
}
