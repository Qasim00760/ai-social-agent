import { existsSync } from "node:fs";
import request from "supertest";
import { afterAll, describe, expect, it, vi } from "vitest";
import { checkDesign } from "../server/agents/design.js";
import { checkCaptionRules, reviewCaptions } from "../server/agents/orchestrator.js";
import { createApp } from "../server/app.js";
import { createMemoryDb } from "../server/db.js";
import { linkedin, escapeLittleText, linkedinVersion } from "../server/publish/linkedin.js";
import { facebook, instagram } from "../server/publish/meta.js";
import { threads } from "../server/publish/threads.js";
import { oauthHeader, x } from "../server/publish/x.js";
import { closeBrowser, fillAssets, plainChars, renderSlide, sanitize } from "../server/render.js";

const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const notifier = { ready: false, reviewWaiting: vi.fn(async () => {}), live: vi.fn(async () => {}) };

describe("orchestrator: caption rules", () => {
  it("catches an X caption over 280 characters, counting links as 23", () => {
    const long = "a".repeat(270) + " https://example.com/a/very/long/link/that/is/longer/than/twenty/three";
    expect(checkCaptionRules({ x: long }, ["x"])[0].problem).toMatch(/allows 280/);
    expect(checkCaptionRules({ x: "a".repeat(250) + " https://example.com/very/long/path/here" }, ["x"])).toEqual([]);
  });

  it("flags sales language, emojis on LinkedIn, too many hashtags and copies", () => {
    const p = checkCaptionRules(
      {
        linkedin: "We are thrilled to announce our cutting-edge platform 🚀",
        instagram: "Hello #a #b #c #d #e #f #g #h #i",
        facebook: "Same text everywhere.",
        threads: "Same text everywhere.",
      },
      ["linkedin", "instagram", "facebook", "threads"],
    ).map((x) => x.problem);
    expect(p.join(" ")).toMatch(/Sales language on LinkedIn/);
    expect(p.join(" ")).toMatch(/Remove the emojis from the LinkedIn/);
    expect(p.join(" ")).toMatch(/at most 8 hashtags/);
    expect(p.join(" ")).toMatch(/Threads caption is a copy of the Facebook/);
  });

  it("still applies the code rules when the model check is unavailable", async () => {
    const generate = vi.fn(async () => {
      throw new Error("quota");
    });
    const r = await reviewCaptions({ captions: { x: "x".repeat(300) }, platforms: ["x"], idea: "i", notes: "", brand: { company: "C", voice: "v" } }, generate);
    expect(r.approved).toBe(false);
    expect(r.instruction).toMatch(/280/);
  });
});

describe("orchestrator: design checks", () => {
  const brand = { primary_color: "#0e9aa7", logo_url: "https://x/logo.png" };
  const good = { size: { w: 1080, h: 1350 }, outside: [], clipped: [], small: [], text: "Hello", logo: { w: 200, h: 80, inside: true }, teal: 0.2, minFont: 30, maxFont: 96, empty: { rows: 0.12, cols: 0.08 } };
  const design = { layout: "Quote card", background: "#ffffff" };

  it("passes a clean design", () => {
    expect(checkDesign({ design, renders: [good], platform: "instagram", format: "single", brand, history: [] })).toEqual([]);
  });

  it("explains each problem it measured", () => {
    const bad = { ...good, size: { w: 1080, h: 1080 }, outside: ["Big headline"], small: ["tiny (12px)"], logo: null, teal: 0.005 };
    const p = checkDesign({ design, renders: [bad], platform: "instagram", format: "single", brand, history: [{ layout: "quote  card", background: "#ffffff", platform: "instagram" }] }).join("\n");
    expect(p).toMatch(/must be exactly 1080x1350/);
    expect(p).toMatch(/spills outside/);
    expect(p).toMatch(/too small/);
    expect(p).toMatch(/logo is missing/);
    expect(p).toMatch(/barely visible/);
    expect(p).toMatch(/same as the previous post/);
    expect(p).toMatch(/background #ffffff repeats/);
  });

  it("sends back a small headline lost in empty space", () => {
    const sparse = { ...good, maxFont: 44, empty: { rows: 0.59, cols: 0.2 } };
    const p = checkDesign({ design, renders: [sparse], platform: "instagram", format: "single", brand, history: [] }).join("\n");
    expect(p).toMatch(/headline is only 44px/);
    expect(p).toMatch(/59% of the height is empty/);
  });
});

describe("rendering the agent's code", () => {
  it("swaps characters the fonts lack for plain ones", () => {
    expect(plainChars("demand\u2011forecast\u00a0model \u{1F35E}")).toBe("demand-forecast model ");
  });

  it("removes scripts, event handlers and outside links, and marks the logo", () => {
    const html = `<img src="{{LOGO}}"><div onclick="x()">Hi</div><script>alert(1)</script><a href="javascript:x">y</a><link href="https://evil">`;
    const clean = fillAssets(sanitize(html), { LOGO: "data:image/png;base64,AA" });
    expect(clean).toContain('<img data-logo src="data:image/png;base64,AA">');
    expect(clean).not.toMatch(/script|onclick|javascript:|<link/i);
  });

  const chrome = process.env.CHROME_PATH || "/usr/bin/google-chrome";
  it.skipIf(!existsSync(chrome))("renders HTML to an image and measures it", async () => {
    const logo = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"><rect width="100" height="40" fill="#0e9aa7"/></svg>').toString("base64");
    const r = await renderSlide({
      css: "#frame{background:#0e9aa7;padding:60px;font-family:'Space Grotesk'} h1{font-size:80px;color:#fff;margin:0} .tiny{font-size:10px} img{height:70px}",
      html: '<img src="{{LOGO}}"><h1>Shipped</h1><p class="tiny">small print</p><script>document.body.innerHTML=""</script>',
      w: 1080,
      h: 1350,
      assets: { LOGO: logo },
      primary: "#0e9aa7",
    });
    expect(r.size).toEqual({ w: 1080, h: 1350 });
    expect(r.text).toContain("Shipped"); // the script did not run
    expect(r.logo.h).toBe(70);
    expect(r.small[0]).toMatch(/small print/);
    expect(r.teal).toBeGreaterThan(0.5);
    expect(r.jpeg.subarray(0, 2).toString("hex")).toBe("ffd8");
  }, 60_000);
  afterAll(() => closeBrowser());
});

describe("publishing adapters", () => {
  it("LinkedIn: uploads the image, then creates the post with escaped text and hashtags", async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push([url, init]);
      if (url.includes("initializeUpload")) return json(200, { value: { uploadUrl: "https://upload", image: "urn:li:image:1" } });
      if (url === "https://upload") return new Response(null, { status: 201 });
      return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:9" } });
    });
    const env = { LINKEDIN_ACCESS_TOKEN: "t", LINKEDIN_AUTHOR_URN: "urn:li:person:1", LINKEDIN_VERSION: "202610" };
    const out = await linkedin({ caption: "Shipped (v2) #AI", images: [{ bytes: Buffer.from("jpg") }] }, { env, fetchImpl });
    expect(out.url).toBe("https://www.linkedin.com/feed/update/urn:li:share:9/");
    const body = JSON.parse(calls[2][1].body);
    expect(calls[2][1].headers["LinkedIn-Version"]).toBe("202610");
    expect(body.content.media.id).toBe("urn:li:image:1");
    expect(body.commentary).toBe("Shipped \\(v2\\) {hashtag|\\#|AI}");
  });

  it("LinkedIn: a carousel goes up as a PDF document", async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes("documents?action")) return json(200, { value: { uploadUrl: "https://upload", document: "urn:li:document:7" } });
      if (url === "https://upload") return new Response(null, { status: 201 });
      return new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:1" } });
    });
    await linkedin({ caption: "c", pdf: { bytes: Buffer.from("%PDF"), title: "Deck" } }, { env: { LINKEDIN_ACCESS_TOKEN: "t", LINKEDIN_AUTHOR_URN: "u" }, fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[2][1].body).content.media).toEqual({ title: "Deck", id: "urn:li:document:7" });
  });

  it("LinkedIn version defaults to two months back", () => {
    expect(linkedinVersion({}, new Date("2026-12-09"))).toBe("202610");
    expect(linkedinVersion({}, new Date("2026-01-15"))).toBe("202511");
    expect(escapeLittleText("@team #dev_ops")).toBe("\\@team {hashtag|\\#|dev\\_ops}");
  });

  it("X: signs with OAuth 1.0a, uploads media, posts with media ids", async () => {
    const env = { X_API_KEY: "ck", X_API_SECRET: "cs", X_ACCESS_TOKEN: "at", X_ACCESS_SECRET: "as" };
    const h = oauthHeader({ method: "POST", url: "https://api.x.com/2/tweets", env, nonce: "n", timestamp: 1 });
    expect(h).toMatch(/^OAuth oauth_consumer_key="ck", oauth_nonce="n", oauth_signature_method="HMAC-SHA1", oauth_timestamp="1", oauth_token="at", oauth_version="1.0", oauth_signature="[^"]+"$/);
    const fetchImpl = vi.fn(async (url) => (url.endsWith("/media/upload") ? json(200, { data: { id: "m1" } }) : json(201, { data: { id: "t1" } })));
    const out = await x({ caption: "hi", images: [{ bytes: Buffer.from("a") }, { bytes: Buffer.from("b") }] }, { env, fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[2][1].body)).toEqual({ text: "hi", media: { media_ids: ["m1", "m1"] } });
    expect(out.url).toBe("https://x.com/i/web/status/t1");
  });

  it("Instagram: builds a carousel from public image links and publishes it", async () => {
    const posts = [];
    const fetchImpl = vi.fn(async (url, init) => {
      if (init?.method === "POST") {
        posts.push([url, JSON.parse(init.body)]);
        return json(200, { id: url.endsWith("media_publish") ? "pub1" : `c${posts.length}` });
      }
      if (url.includes("fields=permalink")) return json(200, { permalink: "https://instagram.com/p/x" });
      return json(200, { status_code: "FINISHED" });
    });
    const env = { IG_USER_ID: "ig", META_PAGE_TOKEN: "tok" };
    const out = await instagram({ caption: "cap", images: [{ url: "https://a/1.jpg" }, { url: "https://a/2.jpg" }] }, { env, fetchImpl, delay: 1 });
    expect(posts[0][1]).toMatchObject({ image_url: "https://a/1.jpg", is_carousel_item: true });
    expect(posts[2][1]).toMatchObject({ media_type: "CAROUSEL", children: "c1,c2", caption: "cap" });
    expect(posts[3][0]).toMatch(/ig\/media_publish$/);
    expect(out).toEqual({ id: "pub1", url: "https://instagram.com/p/x" });
  });

  it("Facebook: several photos are attached to one feed post", async () => {
    let n = 0;
    const fetchImpl = vi.fn(async (url) => json(200, url.endsWith("/feed") ? { id: "page_post" } : { id: `ph${++n}` }));
    const out = await facebook({ caption: "c", images: [{ url: "u1" }, { url: "u2" }] }, { env: { META_PAGE_ID: "p", META_PAGE_TOKEN: "t" }, fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[2][1].body).attached_media).toEqual([{ media_fbid: "ph1" }, { media_fbid: "ph2" }]);
    expect(out.id).toBe("page_post");
  });

  it("Threads: image post is created, waits until ready, then published", async () => {
    const fetchImpl = vi.fn(async (url, init) => {
      if (init?.method === "POST") return json(200, { id: url.endsWith("threads_publish") ? "th1" : "cont1" });
      if (url.includes("permalink")) return json(200, { permalink: "https://threads.net/p/1" });
      return json(200, { status: "FINISHED" });
    });
    const out = await threads({ caption: "c", images: [{ url: "https://a/1.jpg" }] }, { env: { THREADS_USER_ID: "u", THREADS_ACCESS_TOKEN: "t" }, fetchImpl, delay: 1 });
    expect(Object.fromEntries(new URLSearchParams(fetchImpl.mock.calls[0][1].body))).toMatchObject({ media_type: "IMAGE", image_url: "https://a/1.jpg", text: "c" });
    expect(out.url).toBe("https://threads.net/p/1");
  });
});

describe("API and workflow", () => {
  const app = (opts = {}) => createApp({ env: {}, db: createMemoryDb(), generate: vi.fn(), vision: null, notifier, ...opts });

  it("locks every API call behind the admin password when one is set", async () => {
    const a = app({ env: { ADMIN_PASSWORD: "secret" } });
    expect((await request(a).get("/api/posts")).status).toBe(401);
    expect((await request(a).get("/api/posts").set("x-admin-key", "secret")).status).toBe(200);
    expect((await request(a).get("/api/health")).body.auth).toBe(true);
  });

  it("refuses a post with no accounts chosen", async () => {
    const res = await request(app()).post("/api/posts").send({ mode: "generate", idea: "We shipped a new booking app", platforms: [] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/at least one account/);
  });

  it("publishes an uploaded post only to the account chosen, PDF to LinkedIn as a document", async () => {
    const db = createMemoryDb();
    const pdfUrl = await db.upload("uploads/deck.pdf", Buffer.from("%PDF"), "application/pdf");
    const adapters = { linkedin: vi.fn(async () => ({ id: "1", url: "https://li/1" })), instagram: vi.fn(), x: vi.fn(), facebook: vi.fn(), threads: vi.fn() };
    const env = { LINKEDIN_ACCESS_TOKEN: "t", LINKEDIN_AUTHOR_URN: "u", META_PAGE_TOKEN: "t", IG_USER_ID: "i" };
    const { createPipeline } = await import("../server/pipeline.js");
    const pipeline = createPipeline({ db, generate: vi.fn(), vision: null, notifier, adapters, env });
    const a = createApp({ env, db, generate: vi.fn(), notifier, pipeline });
    const created = await request(a)
      .post("/api/posts")
      .send({ mode: "upload", platforms: ["linkedin"], uploads: { kind: "pdf", pdf: { url: pdfUrl, name: "deck.pdf" }, caption: "Our deck" } });
    expect(created.body.status).toBe("ready");
    const res = await request(a).post(`/api/posts/${created.body.id}/publish`).send({ platform: "instagram" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/was not chosen/);
    await request(a).post(`/api/posts/${created.body.id}/publish`).send({ platform: "linkedin" });
    const done = await request(a).post(`/api/posts/${created.body.id}/publish/finish`).send({});
    expect(adapters.linkedin).toHaveBeenCalledTimes(1);
    expect(adapters.linkedin.mock.calls[0][0]).toMatchObject({ caption: "Our deck", pdf: { title: "deck.pdf" } });
    expect(adapters.instagram).not.toHaveBeenCalled();
    expect(done.body.status).toBe("published");
    expect(notifier.live).toHaveBeenCalled();
  });

  it("text step: retries with the orchestrator's instruction, then waits for review", async () => {
    let n = 0;
    const generate = vi.fn(async ({ schema, prompt }) => {
      const props = Object.keys(schema.properties);
      if (props.includes("captions")) {
        n++;
        return { captions: [{ platform: "x", text: n === 1 ? "We are thrilled to announce a game-changer." : "We shipped a clinic booking app. Booking now takes a minute." }] };
      }
      return { approved: true, problems: [], instruction: "" };
    });
    const db = createMemoryDb();
    const a = createApp({ env: {}, db, generate, vision: null, notifier });
    const post = (await request(a).post("/api/posts").send({ mode: "generate", idea: "We shipped a clinic booking app", platforms: ["x"] })).body;
    const res = await request(a).post(`/api/posts/${post.id}/text`).send({});
    expect(res.body.status).toBe("text_review");
    expect(res.body.captions.x).toMatch(/takes a minute/);
    expect(res.body.log.map((l) => l.agent)).toEqual(["text", "orchestrator", "text", "orchestrator"]);
    expect(res.body.log[1].message).toMatch(/Sales language/);
    const secondCall = generate.mock.calls.filter(([r]) => Object.keys(r.schema.properties).includes("captions"))[1][0];
    expect(secondCall.prompt).toMatch(/what_to_change/);
    expect(notifier.reviewWaiting).toHaveBeenCalled();
  });
});
