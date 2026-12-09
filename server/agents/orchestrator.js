/**
 * Orchestrator: sits above the text and design agents. It never writes or designs. It checks their work
 * (rules that code can measure, plus a model's judgement for voice and story) and, when something is off,
 * sends one clear instruction back to the agent responsible. It also turns a user's short review note into
 * a proper instruction.
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { captionLength, PLATFORMS } from "../platforms.js";

const SYSTEM = new URL("../../prompts/orchestrator.txt", import.meta.url);

export const HYPE = [
  "revolutionize", "revolutionise", "game-changer", "game changer", "unlock", "elevate", "leverage", "cutting-edge",
  "cutting edge", "seamless", "synergy", "next-level", "next level", "fast-paced world", "thrilled to announce",
  "excited to announce", "world-class", "best-in-class", "supercharge",
];
const EMOJI = /\p{Extended_Pictographic}/gu;

/** Rules any caption must pass, checked by code. Returns a list of problems per platform. */
export function checkCaptionRules(captions, platforms) {
  const problems = [];
  for (const id of platforms) {
    const text = captions[id] ?? "";
    const p = PLATFORMS[id];
    if (!text.trim()) {
      problems.push({ platform: id, problem: `The ${p.label} caption is missing.` });
      continue;
    }
    const len = captionLength(id, text);
    if (len > p.max) problems.push({ platform: id, problem: `${p.label} allows ${p.max} characters; this caption has ${len}. Cut it below ${p.max}.` });
    else if (len > p.target[1] * 1.6) problems.push({ platform: id, problem: `The ${p.label} caption is too long for the platform (${len} characters). Aim for ${p.target[0]} to ${p.target[1]}.` });
    const tags = text.match(/#[\p{L}\p{N}_]+/gu) ?? [];
    if (tags.length > p.hashtags[1]) problems.push({ platform: id, problem: `${p.label} should have at most ${p.hashtags[1]} hashtags; it has ${tags.length}.` });
    const emojis = text.match(EMOJI) ?? [];
    if (id === "linkedin" && emojis.length) problems.push({ platform: id, problem: "Remove the emojis from the LinkedIn caption." });
    else if (emojis.length > 2) problems.push({ platform: id, problem: `Use at most two emojis on ${p.label}; it has ${emojis.length}.` });
    const lower = text.toLowerCase();
    const hype = HYPE.filter((w) => lower.includes(w));
    if (hype.length) problems.push({ platform: id, problem: `Sales language on ${p.label}: "${hype.join('", "')}". Say it plainly, like a person telling a story.` });
    if (/\*\*|^#{1,3} /m.test(text)) problems.push({ platform: id, problem: `Remove the markdown formatting from the ${p.label} caption.` });
  }
  // The same text pasted everywhere defeats the point of per-platform versions.
  const seen = new Map();
  for (const id of platforms) {
    const key = (captions[id] ?? "").trim().toLowerCase();
    if (key && seen.has(key)) problems.push({ platform: id, problem: `The ${PLATFORMS[id].label} caption is a copy of the ${PLATFORMS[seen.get(key)].label} one. Write a version that fits ${PLATFORMS[id].label}.` });
    seen.set(key, id);
  }
  return problems;
}

const reviewSchema = z.object({
  approved: z.boolean(),
  problems: z.array(z.object({ platform: z.string(), problem: z.string() })),
  instruction: z.string(),
});

/**
 * Full check of the captions: code rules first, then the model's judgement on voice, story and facts.
 * Returns { approved, problems, instruction }. The instruction goes back to the text agent.
 */
export async function reviewCaptions({ captions, platforms, idea, notes, brand }, generate) {
  const ruleProblems = checkCaptionRules(captions, platforms);
  let judged = { approved: true, problems: [], instruction: "" };
  try {
    const system = await readFile(SYSTEM, "utf8");
    const prompt = [
      `Company: ${brand.company}. Brand voice: ${brand.voice}`,
      `<idea>\n${idea}\n</idea>`,
      notes ? `<notes>\n${notes}\n</notes>` : "",
      "Captions from the Text Agent:",
      ...platforms.map((id) => `<${id}>\n${captions[id]}\n</${id}>`),
      "",
      "Check brand voice, story (not an advert) and facts (nothing that is not in the idea or notes).",
      "Approve unless there is a real problem. If not approved, list each problem with its platform id and write one",
      "instruction for the Text Agent that says exactly what to change. Return JSON matching the schema.",
    ].join("\n");
    const out = await generate({ system, prompt, schema: z.toJSONSchema(reviewSchema), temperature: 0.1, thinkingLevel: "LOW" });
    const parsed = reviewSchema.safeParse(out);
    if (parsed.success) judged = parsed.data;
  } catch (err) {
    // The model check is a second opinion: if it is unavailable the code rules still decide.
    console.warn("Orchestrator text review unavailable", err.message);
  }
  const problems = [...ruleProblems, ...(judged.approved ? [] : judged.problems)];
  if (!problems.length) return { approved: true, problems: [], instruction: "" };
  const instruction = [
    ...ruleProblems.map((p) => `- ${p.problem}`),
    judged.approved ? "" : judged.instruction,
  ]
    .filter(Boolean)
    .join("\n");
  return { approved: false, problems, instruction };
}

const noteSchema = z.object({ instruction: z.string(), platforms: z.array(z.string()) });

/**
 * Turn the user's short review note ("make it shorter", "warmer tone on Instagram") into a precise
 * instruction for the agent, naming which platforms it applies to.
 */
export async function noteToInstruction({ note, stage, platforms, current }, generate) {
  try {
    const system = await readFile(SYSTEM, "utf8");
    const prompt = [
      `The user reviewed the ${stage === "text" ? "captions" : "designs"} and asked for a change.`,
      `<user_note>\n${note}\n</user_note>`,
      `Platforms in this post: ${platforms.join(", ")}.`,
      stage === "text" ? `Current captions:\n${JSON.stringify(current, null, 1)}` : `Current designs:\n${JSON.stringify(current, null, 1)}`,
      "",
      `Write one clear instruction for the ${stage === "text" ? "Text" : "Design"} Agent that says exactly what to change and what to keep.`,
      "List the platform ids the change applies to (all of them if the note does not say). Return JSON matching the schema.",
    ].join("\n");
    const out = await generate({ system, prompt, schema: z.toJSONSchema(noteSchema), temperature: 0.1, thinkingLevel: "MINIMAL" });
    const parsed = noteSchema.safeParse(out);
    if (parsed.success) {
      const scoped = parsed.data.platforms.filter((p) => platforms.includes(p));
      return { instruction: parsed.data.instruction, platforms: scoped.length ? scoped : platforms };
    }
  } catch (err) {
    console.warn("Orchestrator could not rewrite the note", err.message);
  }
  return { instruction: `The user asked: ${note}`, platforms };
}
