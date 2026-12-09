/**
 * Design Agent: writes HTML/CSS for one platform (one image, or a carousel of matching slides), using the
 * brand kit and the record of past designs so it does not repeat the same look.
 *
 * Also here: the orchestrator's design checks, which run on the rendered result.
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { PLATFORMS } from "../platforms.js";
import { FONTS, fontFloor, headlineFloor } from "../render.js";

const PROMPT = new URL("../../prompts/design_agent.txt", import.meta.url);

export const designSchema = z.object({
  layout: z.string().min(2).max(40),
  background: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  fonts: z.string().max(80),
  css: z.string().min(20).max(20000),
  slides: z.array(z.string().min(10).max(20000)).min(1).max(7),
});

export const canvasFor = (platform, format) => {
  const p = PLATFORMS[platform];
  return format === "carousel" ? p.slide : p.size;
};

/** How many slides this platform gets. X shows at most 4 images; single posts have one. */
export const slideCount = (platform, format) => (format === "carousel" ? (platform === "x" ? 4 : 5) : 1);

export function designRequest({ platform, format, caption, brand, history, materialCount, instruction, previous }) {
  const { w, h } = canvasFor(platform, format);
  const n = slideCount(platform, format);
  const minFont = fontFloor(w, h);
  const recent = history.length
    ? history.map((d, i) => `${i + 1}. ${d.platform}: layout "${d.layout}", background ${d.background}, accent ${d.accent}, fonts ${d.fonts}`).join("\n")
    : "none yet";
  const lines = [
    `Platform: ${PLATFORMS[platform].label}. Canvas: ${w} x ${h} px. ${n === 1 ? "One image." : `A carousel of ${n} slides.`}`,
    `Minimum font size: ${minFont}px. The headline must be at least ${headlineFloor(w, h)}px.`,
    `Company: ${brand.company}${brand.handle ? ` (${brand.handle})` : ""}${brand.website ? `, ${brand.website}` : ""}`,
    `Brand teal (must be clearly present): ${brand.primary_color}`,
    `Secondary colours: ${(brand.secondary_colors ?? []).join(", ")}`,
    brand.logo_url ? "Logo: use <img src=\"{{LOGO}}\">." : "There is no logo yet: write the company name as a small wordmark.",
    materialCount ? `User photos you may use: ${Array.from({ length: materialCount }, (_, i) => `{{IMAGE_${i + 1}}}`).join(", ")}.` : "No user photos.",
    `Fonts available: ${Object.keys(FONTS).join(", ")}.`,
    "",
    "Most recent designs (newest first). Do not repeat the newest layout or background:",
    recent,
    "",
    "Approved caption for this platform:",
    "<caption>",
    caption,
    "</caption>",
  ];
  if (previous && instruction) {
    lines.push(
      "",
      "Your previous design for this post needs changes.",
      "<previous_css>",
      previous.css,
      "</previous_css>",
      "<previous_slides>",
      previous.slides.join("\n<!-- next slide -->\n"),
      "</previous_slides>",
      "<what_to_change>",
      instruction,
      "</what_to_change>",
      "Fix exactly this and keep the rest of the design.",
    );
  }
  lines.push("", `Return JSON matching the schema, with exactly ${n} item${n === 1 ? "" : "s"} in "slides".`);
  return lines.join("\n");
}

export async function writeDesign(args, generate) {
  const system = await readFile(PROMPT, "utf8");
  const out = await generate({
    system,
    prompt: designRequest(args),
    schema: z.toJSONSchema(designSchema),
    temperature: args.instruction ? 0.4 : 0.95, // new designs vary; corrections stay close to the draft
    thinkingLevel: "LOW",
  });
  const parsed = designSchema.safeParse(out);
  if (!parsed.success) throw new Error("The design agent returned incomplete code.");
  const n = slideCount(args.platform, args.format);
  const d = parsed.data;
  // A carousel short of slides is padded by repeating the closing slide rather than failing outright.
  const slides = d.slides.slice(0, n);
  while (slides.length < n) slides.push(slides.at(-1));
  return { ...d, background: d.background.toLowerCase(), accent: d.accent.toLowerCase(), slides };
}

const norm = (s) => s.toLowerCase().replace(/[^a-z]+/g, " ").trim();

/**
 * Orchestrator checks a rendered design can be measured on. `renders` holds one entry per slide.
 * Returns a list of problems in plain words, which become the instruction for the design agent.
 */
export function checkDesign({ design, renders, platform, format, brand, history }) {
  const problems = [];
  const { w, h } = canvasFor(platform, format);
  renders.forEach((r, i) => {
    const where = renders.length > 1 ? `Slide ${i + 1}: ` : "";
    if (r.size.w !== w || r.size.h !== h) problems.push(`${where}the frame is ${r.size.w}x${r.size.h}, it must be exactly ${w}x${h}.`);
    if (r.outside.length) problems.push(`${where}text spills outside the canvas: "${r.outside.join('", "')}". Keep all text inside with padding.`);
    if (r.clipped.length) problems.push(`${where}text is cut off: "${r.clipped.join('", "')}". Give it more room or shorten it.`);
    if (r.small.length) problems.push(`${where}text is too small to read on a phone: ${r.small.join(", ")}. Use at least ${r.minFont}px.`);
    if (!r.text) problems.push(`${where}the slide has no text.`);
    const head = headlineFloor(w, h);
    if (r.text && r.maxFont < head) problems.push(`${where}the headline is only ${r.maxFont}px, too small for a feed. Make it at least ${head}px and bold.`);
    const gap = Math.max(r.empty?.rows ?? 0, r.empty?.cols ?? 0);
    if (gap > 0.3) problems.push(`${where}about ${Math.round(gap * 100)}% of the ${r.empty.rows >= r.empty.cols ? "height" : "width"} is empty space. Fill it: a bigger headline, the key number very large, or a bold shape, so the design looks complete.`);
    if (brand.logo_url) {
      if (!r.logo) problems.push(`${where}the logo is missing. Add <img src="{{LOGO}}">.`);
      else if (!r.logo.inside) problems.push(`${where}the logo is partly outside the canvas.`);
      else if (r.logo.h < h * 0.04) problems.push(`${where}the logo is too small (${Math.round(r.logo.h)}px high). Make it at least ${Math.round(h * 0.05)}px high.`);
    }
  });
  const teal = Math.max(...renders.map((r) => r.teal));
  if (teal < 0.02) problems.push(`The brand teal ${brand.primary_color} is barely visible (${(teal * 100).toFixed(1)}% of the image). Paint a background, a large block or a big shape in solid ${brand.primary_color}: full strength, no opacity, no blend mode, not mixed into a gradient with another colour.`);
  const last = history[0];
  if (last && norm(last.layout) === norm(design.layout)) problems.push(`The layout "${design.layout}" is the same as the previous post. Choose a different layout.`);
  if (last && last.background === design.background && last.platform === platform) problems.push(`The background ${design.background} repeats the previous ${PLATFORMS[platform].label} post. Use a different background.`);
  return problems;
}

/** Prompt for the vision check: what code cannot measure. */
export const visionPrompt = (platform, company, caption = "") =>
  `You review a social media image for ${company}, to be posted on ${PLATFORMS[platform].label}. ` +
  "Judge only real problems: text hard to read (low contrast, overlapping other text or shapes), a layout that looks broken, " +
  "unfinished or unprofessional (large empty areas, a small headline lost on a big canvas, boxes or missing characters in text), " +
  "content that does not fit the canvas, or a claim on the image that the caption does not make. Ignore taste. " +
  (caption ? `The caption: """${caption.slice(0, 1200)}""" ` : "") +
  "Answer JSON: " +
  '{"approved": true|false, "problems": ["short plain sentence", ...]}';
