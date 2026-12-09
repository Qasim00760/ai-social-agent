import { ModelError } from "./gemini.js";

export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
const URL = "https://api.groq.com/openai/v1/chat/completions";

/** Groq strict mode wants the schema as zod writes it, minus the $schema line. */
function strictSchema(schema) {
  const { $schema, ...rest } = schema;
  return rest;
}

/**
 * Send one prompt to Groq (OpenAI compatible API) and return parsed JSON.
 * Used as the backup when Gemini is out of quota or overloaded.
 */
export function createGroqGenerator({
  apiKey = process.env.GROQ_API_KEY,
  model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL,
  fetchImpl = fetch,
} = {}) {
  async function generate({ system, prompt, schema, temperature }) {
    if (!apiKey) throw new ModelError("The server has no GROQ_API_KEY.", 500);
    let res;
    try {
      res = await fetchImpl(URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          temperature,
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ],
          response_format: { type: "json_schema", json_schema: { name: "result", strict: true, schema: strictSchema(schema) } },
          ...(model.startsWith("openai/gpt-oss") && { reasoning_effort: "low" }),
        }),
        signal: AbortSignal.timeout(120_000),
      });
    } catch {
      throw new ModelError("Could not reach Groq. Try again in a moment.", 503);
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 200);
      console.error("Groq call failed", { status: res.status, detail });
      if (res.status === 401 || res.status === 403) throw new ModelError("Groq rejected the API key. Check GROQ_API_KEY.", 502);
      if (res.status === 429) throw new ModelError("The Groq free tier limit was reached. Wait a minute and try again.", 429);
      throw new ModelError(`Groq is not available right now (${res.status}).`, res.status >= 500 ? 503 : 502);
    }
    const data = await res.json();
    const raw = data?.choices?.[0]?.message?.content;
    if (!raw) throw new ModelError("Groq returned an empty answer. Try again.");
    try {
      return JSON.parse(raw);
    } catch {
      throw new ModelError("Groq returned malformed JSON. Try again.");
    }
  }
  generate.modelName = () => `groq/${model}`;
  return generate;
}

export const DEFAULT_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";

/**
 * Look at a rendered post image and answer in JSON. The orchestrator uses this for the parts of a design
 * that code cannot measure: is the text easy to read, does it look professional, does it fit the platform.
 */
export function createGroqVision({
  apiKey = process.env.GROQ_API_KEY,
  model = process.env.GROQ_VISION_MODEL || DEFAULT_VISION_MODEL,
  fetchImpl = fetch,
} = {}) {
  async function look({ prompt, imageBase64, mime = "image/jpeg" }) {
    if (!apiKey) throw new ModelError("The server has no GROQ_API_KEY.", 500);
    const res = await fetchImpl(URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: `data:${mime};base64,${imageBase64}` } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null);
    if (!res?.ok) throw new ModelError(`Groq vision is not available right now (${res?.status ?? "no answer"}).`, 503);
    const data = await res.json();
    try {
      return JSON.parse(data?.choices?.[0]?.message?.content ?? "");
    } catch {
      throw new ModelError("Groq vision returned malformed JSON.");
    }
  }
  look.modelName = () => `groq/${model}`;
  return look;
}
