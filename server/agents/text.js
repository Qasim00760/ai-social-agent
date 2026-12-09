/**
 * Text Agent: writes one caption per chosen platform in the brand's voice.
 * It never decides whether its own work is good enough; the orchestrator does that.
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { PLATFORMS } from "../platforms.js";

const PROMPTS = new URL("../../prompts/", import.meta.url);
const prompt = (name) => readFile(new URL(name, PROMPTS), "utf8");

export function captionSchema(platforms) {
  return z.object({
    captions: z
      .array(z.object({ platform: z.enum(platforms), text: z.string().min(1).max(4000) }))
      .min(platforms.length)
      .max(platforms.length),
  });
}

/** The per-platform brief the writer gets. */
export function platformBrief(platforms) {
  return platforms
    .map((id) => {
      const p = PLATFORMS[id];
      return `- ${id} (${p.label}): ${p.tone}. Aim for ${p.target[0]} to ${p.target[1]} characters, never more than ${p.max}. ${p.hashtags[0]} to ${p.hashtags[1]} hashtags.`;
    })
    .join("\n");
}

/** Typographic characters models like to use, swapped for plain ones so posts look typed by a person. */
export const plain = (t) =>
  t
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s*[–—]\s*/g, ", ")
    .replace(/…/g, "...")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .trim();

/**
 * Write captions. `instruction` is the orchestrator's correction or the user's change request turned into
 * an instruction; `previous` is the draft being corrected.
 */
export async function writeCaptions({ idea, notes, platforms, brand, instruction, previous }, generate) {
  const system = await prompt("text_agent.txt");
  const parts = [
    `Company: ${brand.company}`,
    `Brand voice: ${brand.voice}`,
    brand.website ? `Website: ${brand.website}` : "",
    "",
    "<idea>",
    idea,
    "</idea>",
    notes ? `<notes>\n${notes}\n</notes>` : "",
    "",
    "Write one caption for each of these platforms:",
    platformBrief(platforms),
  ];
  if (previous && instruction) {
    parts.push(
      "",
      "This is a correction of an earlier draft.",
      "<previous_draft>",
      JSON.stringify(previous, null, 1),
      "</previous_draft>",
      "<what_to_change>",
      instruction,
      "</what_to_change>",
      "Change what is asked and keep what already works.",
    );
  }
  parts.push("", "Return JSON matching the schema.");
  const schema = captionSchema(platforms);
  const out = await generate({ system, prompt: parts.filter((x) => x !== "").join("\n"), schema: z.toJSONSchema(schema), temperature: 0.8, thinkingLevel: "MINIMAL" });
  const parsed = schema.safeParse(out);
  if (!parsed.success) throw new Error("The text agent returned an incomplete answer.");
  const captions = {};
  for (const c of parsed.data.captions) captions[c.platform] = plain(c.text);
  for (const p of platforms) if (!captions[p]) throw new Error(`The text agent left out ${PLATFORMS[p].label}.`);
  return captions;
}
