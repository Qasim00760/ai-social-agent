/**
 * Turns the design agent's HTML/CSS into image files with a headless Chrome (Puppeteer), and measures the
 * result for the orchestrator: does any text spill out of the frame or get cut off, is the text big enough,
 * is the logo there, how much of the image is the brand's teal.
 *
 * The code comes from a language model, so it is treated as untrusted: scripts and event handlers are
 * removed, a Content-Security-Policy blocks scripts, and every network request is refused. Images (logo,
 * user photos) and fonts are passed in as data URIs.
 */
import { readFile, readdir } from "node:fs/promises";
import { PNG } from "pngjs";

const FONT_DIR = new URL("../fonts/", import.meta.url);

export const FONTS = {
  "Plus Jakarta Sans": "plus-jakarta-sans",
  "Space Grotesk": "space-grotesk",
  "DM Serif Display": "dm-serif-display",
  Fraunces: "fraunces",
  Manrope: "manrope",
  Inter: "inter",
};

let fontCss = null;
async function fontFaces() {
  if (fontCss) return fontCss;
  const files = await readdir(FONT_DIR);
  const rules = [];
  for (const [family, slug] of Object.entries(FONTS)) {
    for (const f of files.filter((x) => x.startsWith(`${slug}-latin-`))) {
      const weight = f.match(/-(\d{3})-normal/)[1];
      const data = (await readFile(new URL(f, FONT_DIR))).toString("base64");
      rules.push(`@font-face{font-family:'${family}';font-weight:${weight};font-style:normal;src:url(data:font/woff2;base64,${data}) format('woff2');}`);
    }
  }
  fontCss = rules.join("\n");
  return fontCss;
}

/** Remove anything that could run code or reach the network. */
export function sanitize(html) {
  return html
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<script[^>]*>/gi, "")
    .replace(/<(iframe|object|embed|link|meta|base|form)[\s\S]*?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/@import[^;]+;/gi, "");
}

/** Characters the bundled fonts lack (they render as a box) become plain ones; emoji are dropped. */
export function plainChars(text) {
  return text
    .replace(/[\u2010\u2011\u2012\u2043\u2212]/g, "-")
    .replace(/[\u00a0\u2007\u202f\u2009\u200a]/g, " ")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, "");
}

/** Put the real logo and photos where the agent wrote {{LOGO}} and {{IMAGE_1}} ... */
export function fillAssets(html, assets) {
  return html
    .replace(/<img(?![^>]*data-logo)([^>]*?)src\s*=\s*(["'])\{\{\s*LOGO\s*\}\}\2/gi, "<img data-logo$1src=$2{{LOGO}}$2") // mark the logo so it can be found
    .replace(/\{\{\s*(LOGO|IMAGE_\d+)\s*\}\}/g, (_, key) => assets[key] ?? "");
}

export function pageHtml({ css, body, w, h, fonts }) {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'">
<style>${fonts}
html,body{margin:0;padding:0;background:#fff;}
*{box-sizing:border-box;}
#frame{position:relative;width:${w}px;height:${h}px;overflow:hidden;}
${css}</style></head><body><div id="frame">${body}</div></body></html>`;
}

/** Smallest readable text, and the smallest headline that still reads as a headline in a feed. */
export const fontFloor = (w, h) => Math.max(18, Math.round(Math.min(w, h) * 0.022));
export const headlineFloor = (w, h) => Math.round(Math.min(w, h) * 0.065);

let browserPromise = null;
async function launch() {
  const { default: puppeteer } = await import("puppeteer-core");
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const { default: chromium } = await import("@sparticuz/chromium");
    // @sparticuz/chromium ships chrome-headless-shell built for serverless Linux.
    return puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: "shell" });
  }
  const executablePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";
  return puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
}
export async function getBrowser() {
  browserPromise ??= launch().catch((err) => {
    browserPromise = null;
    throw new Error(`Could not start the renderer: ${err.message}`);
  });
  const b = await browserPromise;
  if (!b.connected) {
    browserPromise = null;
    return getBrowser();
  }
  return b;
}

/** Measurements taken inside the page after layout. Runs in the browser. */
function measure(minFont) {
  const frame = document.getElementById("frame");
  const fr = frame.getBoundingClientRect();
  const outside = [];
  const clipped = [];
  const small = [];
  let logo = null;
  let maxFont = 0;
  const boxes = []; // things a viewer sees as content: text, images, shapes smaller than half the canvas
  const area = fr.width * fr.height;
  for (const el of frame.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (ownText) {
      const sample = el.textContent.trim().slice(0, 40);
      if (r.left < fr.left - 2 || r.top < fr.top - 2 || r.right > fr.right + 2 || r.bottom > fr.bottom + 2) outside.push(sample);
      if (parseFloat(style.fontSize) < minFont) small.push(`${sample} (${Math.round(parseFloat(style.fontSize))}px)`);
      maxFont = Math.max(maxFont, parseFloat(style.fontSize));
      const range = document.createRange();
      range.selectNodeContents(el);
      for (const t of range.getClientRects()) if (t.width && t.height) boxes.push(t);
    } else if (el.tagName === "IMG" || el.tagName === "svg" || el.tagName === "SVG") {
      boxes.push(r);
    } else if (r.width * r.height < area * 0.5 && (style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.backgroundImage !== "none" || parseFloat(style.borderTopWidth) >= 2)) {
      boxes.push(r);
    }
    if ((style.overflow === "hidden" || style.overflowY === "hidden") && el.textContent.trim() && el.scrollHeight > el.clientHeight + 4) {
      clipped.push(el.textContent.trim().slice(0, 40));
    }
    if (el.tagName === "IMG" && el.getAttribute("data-logo") !== null) {
      logo = { w: r.width, h: r.height, inside: r.left >= fr.left - 1 && r.right <= fr.right + 1 && r.top >= fr.top - 1 && r.bottom <= fr.bottom + 1 };
    }
  }
  // Largest horizontal and vertical stretch of the canvas with no content in it.
  const emptiest = (lo, hi, start, end) => {
    const spans = boxes.map((b) => [Math.max(lo(b), start), Math.min(hi(b), end)]).filter(([a, z]) => z > a).sort((a, b) => a[0] - b[0]);
    let gap = 0;
    let at = start;
    for (const [a, z] of spans) {
      gap = Math.max(gap, a - at);
      at = Math.max(at, z);
    }
    return Math.max(gap, end - at);
  };
  const emptyRows = boxes.length ? emptiest((b) => b.top, (b) => b.bottom, fr.top, fr.bottom) / fr.height : 1;
  const emptyCols = boxes.length ? emptiest((b) => b.left, (b) => b.right, fr.left, fr.right) / fr.width : 1;
  return {
    size: { w: Math.round(fr.width), h: Math.round(fr.height) },
    maxFont: Math.round(maxFont),
    empty: { rows: Math.round(emptyRows * 100) / 100, cols: Math.round(emptyCols * 100) / 100 },
    outside: [...new Set(outside)].slice(0, 5),
    clipped: [...new Set(clipped)].slice(0, 5),
    small: [...new Set(small)].slice(0, 5),
    logo,
    text: frame.innerText.replace(/\s+/g, " ").trim(),
  };
}

/** Share of pixels close to the brand colour (a quick RGB distance test on a downscaled screenshot). */
export function colorShare(pngBuffer, hex) {
  const png = PNG.sync.read(pngBuffer);
  const t = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let hit = 0;
  let total = 0;
  for (let y = 0; y < png.height; y += 4) {
    for (let x = 0; x < png.width; x += 4) {
      const i = (png.width * y + x) * 4;
      const d = Math.hypot(png.data[i] - t[0], png.data[i + 1] - t[1], png.data[i + 2] - t[2]);
      total++;
      if (d < 70) hit++;
    }
  }
  return hit / total;
}

/**
 * Render one slide. Returns the JPEG for publishing, a PNG for checks, and the measurements.
 */
export async function renderSlide({ css, html, w, h, assets, primary }) {
  const fonts = await fontFaces();
  const body = fillAssets(sanitize(plainChars(html)), assets);
  const page = await (await getBrowser()).newPage();
  try {
    await page.setRequestInterception(true);
    page.on("request", (req) => (req.url().startsWith("data:") || req.url() === "about:blank" ? req.continue() : req.abort()));
    await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
    await page.setContent(pageHtml({ css: sanitize(css), body, w, h, fonts }), { waitUntil: "load", timeout: 20_000 });
    await page.evaluate(() => document.fonts.ready);
    const minFont = fontFloor(w, h);
    const m = await page.evaluate(measure, minFont);
    const clip = { x: 0, y: 0, width: w, height: h };
    const jpeg = Buffer.from(await page.screenshot({ type: "jpeg", quality: 92, clip }));
    const png = Buffer.from(await page.screenshot({ type: "png", clip }));
    return { jpeg, png, ...m, minFont, teal: colorShare(png, primary) };
  } finally {
    await page.close().catch(() => {});
  }
}

export async function closeBrowser() {
  if (!browserPromise) return;
  const b = await browserPromise.catch(() => null);
  browserPromise = null;
  await b?.close().catch(() => {});
}
