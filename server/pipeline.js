/**
 * The workflow from the brief, step by step:
 *   idea -> Text Agent -> Orchestrator check (retry) -> text review or auto-accept
 *        -> Design Agent per chosen platform -> render -> Orchestrator check (retry) -> design review or auto-accept
 *        -> Publishing Agent (only the chosen accounts) -> notification
 * Uploaded posts skip straight to publishing.
 *
 * Every step writes to the post's activity log, so the dashboard shows what each agent did and why.
 */
import { PDFDocument } from "pdf-lib";
import { logEvent } from "./db.js";
import { canvasFor, checkDesign, visionPrompt, writeDesign } from "./agents/design.js";
import { noteToInstruction, reviewCaptions } from "./agents/orchestrator.js";
import { writeCaptions } from "./agents/text.js";
import { PLATFORMS } from "./platforms.js";
import { ADAPTERS, connections } from "./publish/index.js";
import { renderSlide } from "./render.js";

export const MAX_TRIES = 3; // first attempt + two corrections from the orchestrator

export function createPipeline({ db, generate, vision, notifier, render = renderSlide, adapters = ADAPTERS, env = process.env, fetchImpl = fetch }) {
  const log = (post, agent, message, extra) => logEvent(db, post, agent, message, extra);

  async function notifyReview(post, stage) {
    const settings = await db.getSettings();
    await notifier.reviewWaiting(post, stage, settings.notify_email).catch((e) => console.warn("Email failed", e.message));
  }

  // ---------- text ----------
  async function runText(id, { note } = {}) {
    let post = await db.getPost(id);
    const brand = await db.getBrand();
    const settings = await db.getSettings();
    let instruction = "";
    let scope = post.platforms;
    let previous = null;
    if (note) {
      const r = await noteToInstruction({ note, stage: "text", platforms: post.platforms, current: post.captions }, generate);
      instruction = r.instruction;
      scope = r.platforms;
      previous = pick(post.captions, scope);
      post = await log(post, "orchestrator", `Turned your note into an instruction for the Text Agent: ${instruction}`);
    }
    post = await db.updatePost(id, { status: "writing" });

    let captions = null;
    let review = null;
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      const draft = await writeCaptions({ idea: post.idea, notes: post.notes, platforms: scope, brand, instruction, previous }, generate);
      captions = { ...post.captions, ...draft };
      post = await log(post, "text", attempt === 1 && !note ? `Wrote captions for ${names(scope)}.` : `Rewrote captions for ${names(scope)} (try ${attempt}).`);
      review = await reviewCaptions({ captions, platforms: post.platforms, idea: post.idea, notes: post.notes, brand }, generate);
      if (review.approved) {
        post = await log(post, "orchestrator", "Checked the captions: on brand, a real story, right length for each platform.");
        break;
      }
      post = await log(post, "orchestrator", `Sent the captions back: ${review.instruction}`, { problems: review.problems });
      instruction = review.instruction;
      previous = pick(captions, scope);
    }

    const auto = settings.auto_accept_text && review.approved;
    post = await db.updatePost(id, {
      captions,
      text_check: review,
      status: auto ? "text_approved" : "text_review",
    });
    if (auto) post = await log(post, "orchestrator", "Text accepted automatically (auto-accept is on and the check passed).");
    else {
      if (!review.approved) post = await log(post, "orchestrator", "Still not right after three tries, so it goes to you with the problems listed.");
      await notifyReview(post, "text");
    }
    return post;
  }

  async function approveText(id, captions) {
    let post = await db.getPost(id);
    const edited = captions ? pick(captions, post.platforms) : post.captions;
    post = await db.updatePost(id, { captions: edited, status: "text_approved" });
    return log(post, "user", "Approved the captions.");
  }

  // ---------- design ----------
  async function dataUri(url) {
    if (!url) return "";
    if (url.startsWith("data:")) return url;
    const local = url.startsWith("/api/media/") ? db.file?.(url.slice("/api/media/".length)) : null;
    if (local) return `data:${local.contentType};base64,${local.bytes.toString("base64")}`;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status}).`);
    const type = res.headers.get("content-type") || "image/png";
    return `data:${type};base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}`;
  }

  async function runDesign(id, platform, { note } = {}) {
    let post = await db.getPost(id);
    if (!post.platforms.includes(platform)) throw badRequest(`${PLATFORMS[platform]?.label ?? platform} was not chosen for this post.`);
    const brand = await db.getBrand();
    // Designs from earlier posts: this post must not repeat the look of the one before it.
    const history = (await db.recentDesigns(12)).filter((d) => d.post_id !== id).slice(0, 6);
    const material = (post.material ?? []).slice(0, 3);
    const assets = { LOGO: await dataUri(brand.logo_url) };
    for (const [i, m] of material.entries()) assets[`IMAGE_${i + 1}`] = await dataUri(m.url);
    const { w, h } = canvasFor(platform, post.format);

    let instruction = "";
    let previous = null;
    if (note && post.designs?.[platform]?.code) {
      const r = await noteToInstruction({ note, stage: "design", platforms: [platform], current: { layout: post.designs[platform].layout } }, generate);
      instruction = r.instruction;
      previous = post.designs[platform].code;
      post = await log(post, "orchestrator", `Turned your note into an instruction for the Design Agent (${PLATFORMS[platform].label}): ${instruction}`);
    }
    post = await db.updatePost(id, { status: "designing" });

    let design;
    let renders;
    let problems = [];
    let attempt = 0;
    for (attempt = 1; attempt <= MAX_TRIES; attempt++) {
      design = await writeDesign(
        { platform, format: post.format, caption: post.captions[platform], brand, history, materialCount: material.length, instruction, previous },
        generate,
      );
      renders = [];
      for (const html of design.slides) renders.push(await render({ css: design.css, html, w, h, assets, primary: brand.primary_color }));
      post = await log(post, "design", `Coded a "${design.layout}" ${design.slides.length > 1 ? `carousel of ${design.slides.length} slides` : "design"} for ${PLATFORMS[platform].label} (${w}x${h}${attempt > 1 ? `, try ${attempt}` : ""}).`);
      problems = checkDesign({ design, renders, platform, format: post.format, brand, history });
      if (!problems.length && vision) {
        try {
          const v = await vision({ prompt: visionPrompt(platform, brand.company, post.captions?.[platform] ?? ""), imageBase64: renders[0].jpeg.toString("base64") });
          if (v.approved === false && Array.isArray(v.problems) && v.problems.length) problems = v.problems.map(String).slice(0, 3);
        } catch (err) {
          console.warn("Vision check skipped", err.message);
        }
      }
      if (!problems.length) {
        post = await log(post, "orchestrator", `Checked the ${PLATFORMS[platform].label} design: right size, text fits, big headline, no empty areas, ${brand.logo_url ? "logo and " : ""}teal present, new layout.`);
        break;
      }
      post = await log(post, "orchestrator", `Sent the ${PLATFORMS[platform].label} design back: ${problems.join(" ")}`, { problems });
      instruction = problems.map((p) => `- ${p}`).join("\n");
      previous = { css: design.css, slides: design.slides };
    }

    // Save the images (and, for a LinkedIn carousel, the PDF document LinkedIn shows as a carousel).
    const stamp = Date.now();
    const images = [];
    for (const [i, r] of renders.entries()) images.push(await db.upload(`posts/${id}/${platform}-${stamp}-${i + 1}.jpg`, r.jpeg, "image/jpeg"));
    let pdf = "";
    if (platform === "linkedin" && post.format === "carousel") {
      const doc = await PDFDocument.create();
      for (const r of renders) {
        const img = await doc.embedJpg(r.jpeg);
        doc.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
      }
      pdf = await db.upload(`posts/${id}/${platform}-${stamp}.pdf`, Buffer.from(await doc.save()), "application/pdf");
    }
    await db.addDesign({ post_id: id, platform, layout: design.layout, background: design.background, accent: design.accent, fonts: design.fonts });

    post = await db.getPost(id);
    const designs = {
      ...post.designs,
      [platform]: {
        images,
        pdf,
        layout: design.layout,
        background: design.background,
        accent: design.accent,
        fonts: design.fonts,
        size: { w, h },
        code: { css: design.css, slides: design.slides },
        approved: !problems.length,
        problems,
        tries: Math.min(attempt, MAX_TRIES),
      },
    };
    return db.updatePost(id, { designs });
  }

  /** After every chosen platform has a design: auto-accept or ask the user. */
  async function finishDesigns(id) {
    let post = await db.getPost(id);
    const settings = await db.getSettings();
    const missing = post.platforms.filter((p) => !post.designs?.[p]);
    if (missing.length) throw badRequest(`No design yet for ${names(missing)}.`, 409);
    const allPassed = post.platforms.every((p) => post.designs[p].approved);
    if (settings.auto_accept_design && allPassed) {
      post = await db.updatePost(id, { status: "ready" });
      return log(post, "orchestrator", "Designs accepted automatically (auto-accept is on and every check passed).");
    }
    post = await db.updatePost(id, { status: "design_review" });
    await notifyReview(post, "design");
    return post;
  }

  async function approveDesign(id) {
    let post = await db.getPost(id);
    post = await db.updatePost(id, { status: "ready" });
    return log(post, "user", "Approved the designs.");
  }

  // ---------- publishing ----------
  async function bytesOf(url) {
    const local = url.startsWith("/api/media/") ? db.file?.(url.slice("/api/media/".length)) : null;
    if (local) return local.bytes;
    const res = await fetchImpl(url);
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status}).`);
    return Buffer.from(await res.arrayBuffer());
  }

  /** What one platform receives, for a generated or an uploaded post. */
  async function contentFor(post, platform) {
    if (post.mode === "upload") {
      const up = post.uploads ?? {};
      const caption = up.captions?.[platform] ?? up.caption ?? "";
      if (platform === "linkedin" && up.pdf) return { caption, pdf: { url: up.pdf.url, bytes: await bytesOf(up.pdf.url), title: up.pdf.name } };
      const files = up.pdf ? up.pages ?? [] : up.files ?? [];
      const max = PLATFORMS[platform].maxImages ?? 20;
      const images = [];
      for (const f of files.slice(0, max)) images.push({ url: f.url, bytes: await bytesOf(f.url) });
      return { caption, images };
    }
    const d = post.designs[platform];
    const caption = post.captions[platform];
    if (d.pdf) return { caption, pdf: { url: d.pdf, bytes: await bytesOf(d.pdf), title: post.idea.slice(0, 80) } };
    const max = PLATFORMS[platform].maxImages ?? 20;
    const images = [];
    for (const url of d.images.slice(0, max)) images.push({ url, bytes: await bytesOf(url) });
    return { caption, images };
  }

  async function publishTo(id, platform) {
    let post = await db.getPost(id);
    if (!post.platforms.includes(platform)) throw badRequest(`${PLATFORMS[platform].label} was not chosen for this post, so nothing is sent there.`);
    if (post.mode === "generate" && !["ready", "publishing", "partly_published", "failed"].includes(post.status)) {
      throw badRequest("Approve the captions and designs first.", 409);
    }
    if (!connections(env)[platform].connected) {
      const r = { ok: false, error: `${PLATFORMS[platform].label} is not connected. Missing: ${connections(env)[platform].missing.join(", ")}.` };
      post = await db.updatePost(id, { status: "publishing", results: { ...post.results, [platform]: r } });
      return log(post, "publish", r.error);
    }
    post = await db.updatePost(id, { status: "publishing" });
    let result;
    try {
      const out = await adapters[platform](await contentFor(post, platform), { env, fetchImpl });
      result = { ok: true, ...out, at: new Date().toISOString() };
    } catch (err) {
      const unreachable = err instanceof TypeError && /fetch failed/i.test(err.message);
      result = { ok: false, error: unreachable ? `Could not reach ${PLATFORMS[platform].label}. Check the internet connection and try again.` : err.message };
    }
    post = await db.getPost(id);
    post = await db.updatePost(id, { results: { ...post.results, [platform]: result } });
    return log(post, "publish", result.ok ? `Published to ${PLATFORMS[platform].label}: ${result.url}` : `Could not publish to ${PLATFORMS[platform].label}: ${result.error}`);
  }

  async function finishPublishing(id) {
    let post = await db.getPost(id);
    const results = post.platforms.map((p) => post.results?.[p]).filter(Boolean);
    const ok = results.filter((r) => r.ok).length;
    const status = ok === post.platforms.length ? "published" : ok ? "partly_published" : "failed";
    post = await db.updatePost(id, { status });
    const settings = await db.getSettings();
    await notifier.live(post, settings.notify_email).catch((e) => console.warn("Email failed", e.message));
    return log(post, "notify", ok ? `Sent the "it's live" email (${ok} of ${post.platforms.length} accounts).` : "Sent an email saying the post could not be published.");
  }

  return { runText, approveText, runDesign, finishDesigns, approveDesign, publishTo, finishPublishing };
}

const pick = (obj, keys) => Object.fromEntries(keys.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));
const names = (ids) => ids.map((p) => PLATFORMS[p].label).join(", ");

const badRequest = (message, status = 400) => Object.assign(new Error(message), { status });
