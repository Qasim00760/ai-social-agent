import { useCallback, useEffect, useRef, useState } from "react";
import { api, label, type Brand, type PlatformId, type Post } from "../lib/api";
import { FeedPreview } from "../components/Preview";
import { Timeline } from "../components/Timeline";
import { Icon, Mark, StatusPill } from "../components/ui";

const LIMITS: Record<PlatformId, number> = { linkedin: 3000, x: 280, instagram: 2200, facebook: 5000, threads: 500 };
const STAGES = ["Captions", "Designs", "Publish"];
const stageOf = (s: string) => (["new", "writing", "text_review"].includes(s) ? 0 : ["text_approved", "designing", "design_review"].includes(s) ? 1 : 2);

export function PostView({ id, brand, onBack }: { id: string; brand: Brand; onBack: () => void }) {
  const [post, setPost] = useState<Post | null>(null);
  const [working, setWorking] = useState("");
  const [error, setError] = useState("");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [noteFor, setNoteFor] = useState<string>("");
  const running = useRef(false);

  const refresh = useCallback(async () => setPost(await api.post(id)), [id]);

  // While an agent works, poll so its steps appear in the activity list as they happen.
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => api.post(id).then(setPost).catch(() => {}), 2500);
    return () => clearInterval(t);
  }, [working, id]);

  /** Drive the workflow forward from whatever state the post is in. */
  const advance = useCallback(
    async (p: Post, opts: { publish?: boolean } = {}) => {
      if (running.current) return;
      running.current = true;
      setError("");
      try {
        let cur = p;
        if (cur.mode === "generate" && cur.status === "new") {
          setWorking("Text Agent is writing a caption for each platform");
          cur = await api.writeText(cur.id);
          setPost(cur);
        }
        if (cur.mode === "generate" && (cur.status === "text_approved" || (cur.status === "designing" && opts.publish === undefined))) {
          for (const platform of cur.platforms) {
            if (cur.designs?.[platform] && cur.status !== "text_approved") continue;
            setWorking(`Design Agent is coding the ${label(platform)} layout`);
            cur = await api.design(cur.id, platform);
            setPost(cur);
          }
          setWorking("Orchestrator is reviewing the designs");
          cur = await api.finishDesign(cur.id);
          setPost(cur);
        }
        if (cur.status === "ready" && (opts.publish || cur.mode === "generate")) {
          cur = await publishAll(cur);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Something went wrong.");
        await refresh().catch(() => {});
      } finally {
        setWorking("");
        running.current = false;
      }
    },
    [refresh],
  );

  async function publishAll(p: Post, only?: PlatformId[]) {
    let cur = p;
    for (const platform of only ?? cur.platforms) {
      setWorking(`Publishing Agent is posting to ${label(platform)}`);
      cur = await api.publish(cur.id, platform);
      setPost(cur);
    }
    setWorking("Sending the notification");
    cur = await api.finishPublish(cur.id);
    setPost(cur);
    return cur;
  }

  useEffect(() => {
    let live = true;
    api
      .post(id)
      .then((p) => {
        if (!live) return;
        setPost(p);
        if (p.mode === "generate" && ["new", "text_approved"].includes(p.status)) advance(p);
      })
      .catch((e) => setError(e.message));
    return () => {
      live = false;
    };
  }, [id, advance]);

  async function act(fn: () => Promise<Post>, message: string, then?: (p: Post) => void) {
    if (running.current) return;
    running.current = true;
    setError("");
    setWorking(message);
    try {
      const p = await fn();
      setPost(p);
      running.current = false;
      setWorking("");
      then?.(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      running.current = false;
      setWorking("");
    }
  }

  if (!post) return <div className="page">{error ? <p className="error">{error}</p> : <p className="muted">Loading...</p>}</div>;

  const stage = stageOf(post.status);
  const captions = { ...post.captions, ...edits };
  const failed = post.platforms.filter((p) => post.results?.[p] && !post.results[p].ok);

  return (
    <div className="page post-page">
      <header className="page-head row">
        <button className="btn ghost" onClick={onBack}>
          <Icon name="left" size={16} /> All posts
        </button>
        <StatusPill status={post.status} />
      </header>
      <h1 className="post-title">{post.idea || post.uploads?.caption || "Uploaded post"}</h1>
      <div className="post-meta">
        {post.platforms.map((p) => (
          <span key={p} className="meta-chip">
            <Mark id={p} size="sm" /> {label(p)}
          </span>
        ))}
        <span className="muted small">{post.mode === "upload" ? "Uploaded post" : post.format === "carousel" ? "Carousel" : "Single image"}</span>
      </div>

      {post.mode === "generate" && (
        <ol className="stepper" aria-label="Progress">
          {STAGES.map((s, i) => (
            <li key={s} className={i < stage || post.status === "published" ? "done" : i === stage ? "current" : ""}>
              <span className="step-num">{i < stage || post.status === "published" ? <Icon name="check" size={14} /> : i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      )}

      <div className="work-grid">
        <main className="work-main">
          {error && <p className="error">{error}</p>}

          {/* ---- captions review ---- */}
          {post.status === "text_review" && (
            <section className="panel">
              <div className="panel-head">
                <h2>Review the captions</h2>
                <p className="muted small">Edit anything directly, or tell the orchestrator what to change and the Text Agent rewrites it.</p>
              </div>
              {post.text_check && !post.text_check.approved && (
                <div className="flag">
                  <b>The orchestrator still sees problems after three tries:</b>
                  <ul>
                    {post.text_check.problems.map((p, i) => (
                      <li key={i}>
                        {label(p.platform)}: {p.problem}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {post.platforms.map((p) => {
                const len = p === "x" ? captions[p].replace(/https?:\/\/\S+/g, "x".repeat(23)).length : [...(captions[p] ?? "")].length;
                return (
                  <div key={p} className="caption-edit">
                    <div className="caption-head">
                      <span className="meta-chip">
                        <Mark id={p} size="sm" /> {label(p)}
                      </span>
                      <span className={`count ${len > LIMITS[p] ? "over" : ""}`}>
                        {len} / {LIMITS[p]}
                      </span>
                    </div>
                    <textarea className="input" rows={Math.min(14, Math.max(4, Math.ceil((captions[p] ?? "").length / 70)))} value={captions[p] ?? ""} onChange={(e) => setEdits((x) => ({ ...x, [p]: e.target.value }))} />
                  </div>
                );
              })}
              <NoteBox
                value={note}
                onChange={setNote}
                busy={Boolean(working)}
                placeholder="For example: shorter on X, warmer tone on Instagram, mention it took 6 weeks"
                onSend={() => act(() => api.writeText(post.id, note), "Orchestrator is turning your note into an instruction", (p) => { setNote(""); setEdits({}); if (p.status === "text_approved") advance(p); })}
              />
              <div className="actions">
                <button
                  className="btn primary"
                  disabled={Boolean(working) || post.platforms.some((p) => !(captions[p] ?? "").trim())}
                  onClick={() => act(() => api.approveText(post.id, captions), "Saving", (p) => { setEdits({}); advance(p); })}
                >
                  Approve captions
                </button>
              </div>
            </section>
          )}

          {/* ---- designs review ---- */}
          {post.status === "design_review" && (
            <section className="panel">
              <div className="panel-head">
                <h2>Review the designs</h2>
                <p className="muted small">Each platform has its own layout and size. Ask for a change on one platform, or approve them all to publish.</p>
              </div>
              <div className="preview-grid">
                {post.platforms.map((p) => {
                  const d = post.designs[p];
                  return (
                    <div key={p} className="preview-cell">
                      <FeedPreview platform={p} brand={brand} caption={post.captions[p]} images={d?.images ?? []} pdf={d?.pdf} />
                      {d && (
                        <div className="design-meta">
                          <span>
                            {d.layout} · {d.size.w}x{d.size.h}
                            {d.tries > 1 ? ` · ${d.tries} tries` : ""}
                          </span>
                          <span className="swatches">
                            <i style={{ background: d.background }} />
                            <i style={{ background: d.accent }} />
                          </span>
                        </div>
                      )}
                      {d && !d.approved && (
                        <div className="flag small">
                          <b>Orchestrator:</b> {d.problems.join(" ")}
                        </div>
                      )}
                      {noteFor === p ? (
                        <NoteBox
                          value={note}
                          onChange={setNote}
                          busy={Boolean(working)}
                          placeholder={`What should change on ${label(p)}?`}
                          onSend={() =>
                            act(
                              async () => {
                                await api.design(post.id, p, note);
                                return api.finishDesign(post.id);
                              },
                              `Design Agent is redoing the ${label(p)} design`,
                              () => { setNote(""); setNoteFor(""); },
                            )
                          }
                          onCancel={() => setNoteFor("")}
                        />
                      ) : (
                        <button className="btn ghost small" onClick={() => setNoteFor(p)} disabled={Boolean(working)}>
                          Ask for changes
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="actions">
                <button className="btn primary" disabled={Boolean(working)} onClick={() => act(() => api.approveDesign(post.id), "Saving", (p) => advance(p, { publish: true }))}>
                  Approve and publish to {post.platforms.length} account{post.platforms.length > 1 ? "s" : ""}
                </button>
              </div>
            </section>
          )}

          {/* ---- in progress ---- */}
          {["new", "writing", "text_approved", "designing", "publishing"].includes(post.status) && !working && post.mode === "generate" && (
            <section className="panel center">
              <p className="muted">This post was left in the middle of a step.</p>
              <button className="btn primary" onClick={() => advance({ ...post, status: post.status === "designing" ? "text_approved" : post.status })}>
                Continue
              </button>
            </section>
          )}
          {working && post.status !== "text_review" && post.status !== "design_review" && (
            <section className="panel center working">
              <span className="spinner big" />
              <p>{working}...</p>
              <p className="muted small">Design steps take up to a minute per platform. You can leave this page; the email tells you when it needs you.</p>
            </section>
          )}

          {/* ---- ready (uploads, or a generated post opened later) ---- */}
          {post.status === "ready" && !working && (
            <section className="panel">
              <div className="panel-head">
                <h2>Ready to publish</h2>
                <p className="muted small">It goes only to the accounts below.</p>
              </div>
              <div className="preview-grid">
                {post.platforms.map((p) => (
                  <FeedPreview
                    key={p}
                    platform={p}
                    brand={brand}
                    caption={post.mode === "upload" ? post.uploads?.caption ?? "" : post.captions[p]}
                    images={post.mode === "upload" ? (post.uploads?.pdf ? (p === "linkedin" ? [] : post.uploads.pages.map((f) => f.url)) : post.uploads?.files.map((f) => f.url) ?? []) : post.designs[p]?.images ?? []}
                    pdf={post.mode === "upload" ? (p === "linkedin" ? post.uploads?.pdf?.url : undefined) : post.designs[p]?.pdf}
                  />
                ))}
              </div>
              <div className="actions">
                <button className="btn primary" onClick={() => advance(post, { publish: true })}>
                  Publish to {post.platforms.map(label).join(", ")}
                </button>
              </div>
            </section>
          )}

          {/* ---- results ---- */}
          {["published", "partly_published", "failed"].includes(post.status) && !working && (
            <section className="panel">
              <div className="panel-head">
                <h2>{post.status === "published" ? "Your post is live" : post.status === "failed" ? "The post was not published" : "Live on some accounts"}</h2>
              </div>
              <ul className="results">
                {post.platforms.map((p) => {
                  const r = post.results?.[p];
                  return (
                    <li key={p} className={r?.ok ? "ok" : "bad"}>
                      <Mark id={p} />
                      <div>
                        <b>{label(p)}</b>
                        {r?.ok ? (
                          <a href={r.url} target="_blank" rel="noreferrer">
                            View post <Icon name="external" size={14} />
                          </a>
                        ) : (
                          <p className="small">{r?.error ?? "Not attempted."}</p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {failed.length > 0 && (
                <div className="actions">
                  <button className="btn" onClick={() => act(() => publishAll(post, failed), "Publishing")}>
                    Try {failed.map(label).join(", ")} again
                  </button>
                </div>
              )}
              {post.mode === "generate" && post.designs && (
                <div className="preview-grid compact">
                  {post.platforms.map((p) => (
                    <FeedPreview key={p} platform={p} brand={brand} caption={post.captions[p]} images={post.designs[p]?.images ?? []} pdf={post.designs[p]?.pdf} />
                  ))}
                </div>
              )}
            </section>
          )}
        </main>

        <aside className="work-side">
          <Timeline log={post.log ?? []} working={working} />
          {post.mode === "generate" && (
            <div className="brief">
              <h2 className="side-title">Brief</h2>
              <p>{post.idea}</p>
              {post.notes && <p className="muted small">{post.notes}</p>}
              {post.material?.length > 0 && (
                <div className="thumbs small">
                  {post.material.map((m) => (
                    <img key={m.url} src={m.url} alt={m.name} />
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function NoteBox({ value, onChange, onSend, onCancel, busy, placeholder }: { value: string; onChange: (v: string) => void; onSend: () => void; onCancel?: () => void; busy: boolean; placeholder: string }) {
  return (
    <div className="notebox">
      <label className="field-label" htmlFor="note">
        Ask for changes
      </label>
      <div className="notebox-row">
        <input id="note" className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={500} onKeyDown={(e) => e.key === "Enter" && value.trim() && !busy && onSend()} />
        <button className="btn" disabled={busy || !value.trim()} onClick={onSend}>
          Send to orchestrator
        </button>
        {onCancel && (
          <button className="btn ghost" onClick={onCancel} aria-label="Cancel">
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
    </div>
  );
}

