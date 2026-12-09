/** Shared helpers for the platform adapters. */
export class PublishError extends Error {}

/** Read an API error body into one readable line. */
export async function apiError(res, platform) {
  const text = await res.text().catch(() => "");
  let msg = text.slice(0, 300);
  try {
    const j = JSON.parse(text);
    msg = j.error?.message || j.error?.error_user_msg || j.message || j.detail || j.title || j.errors?.[0]?.message || msg;
    // LinkedIn puts the real reason in errorDetails: which field, and what is wrong with it.
    const details = (j.errorDetails?.inputErrors ?? [])
      .map((e) => [e.input?.inputPath?.fieldPath, e.description || e.code].filter(Boolean).join(": "))
      .filter(Boolean);
    if (details.length) msg = `${msg} ${details.slice(0, 3).join("; ")}`;
  } catch {}
  return new PublishError(`${platform} refused the post (${res.status}): ${msg}`);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
