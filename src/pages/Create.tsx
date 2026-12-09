import { useRef, useState } from "react";
import { api, PLATFORMS, uploadFile, type FileRef, type PlatformId, type Settings, type Status } from "../lib/api";
import { Icon, Mark } from "../components/ui";

type Mode = "generate" | "upload";

export function CreatePage({ status, settings, onCreated }: { status: Status | null; settings: Settings | null; onCreated: (id: string) => void }) {
  const [mode, setMode] = useState<Mode>("generate");
  const [idea, setIdea] = useState("");
  const [notes, setNotes] = useState("");
  const [material, setMaterial] = useState<FileRef[]>([]);
  const [format, setFormat] = useState<"single" | "carousel">("single");
  const [platforms, setPlatforms] = useState<PlatformId[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const materialInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  const all = platforms.length === PLATFORMS.length;
  const toggle = (id: PlatformId) => setPlatforms((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const isPdf = files.length === 1 && files[0].type === "application/pdf";

  async function addMaterial(list: FileList | null) {
    if (!list?.length) return;
    setError("");
    setBusy("Uploading material");
    try {
      const added: FileRef[] = [];
      for (const f of [...list].slice(0, 6 - material.length)) {
        if (!f.type.startsWith("image/")) throw new Error(`${f.name} is not an image.`);
        added.push(await uploadFile(f, f.name, "material"));
      }
      setMaterial((m) => [...m, ...added]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy("");
    }
  }

  function pickUploads(list: FileList | null) {
    if (!list?.length) return;
    const arr = [...list];
    const pdfs = arr.filter((f) => f.type === "application/pdf");
    if (pdfs.length && arr.length > 1) return setError("Upload one PDF, or one or more images, not both.");
    if (!pdfs.length && arr.some((f) => !f.type.startsWith("image/"))) return setError("Use JPG or PNG images, or one PDF.");
    setError("");
    setFiles(arr.slice(0, 10));
  }

  async function start() {
    setError("");
    if (!platforms.length) return setError("Pick at least one account. Nothing is posted anywhere you did not choose.");
    try {
      if (mode === "generate") {
        if (idea.trim().length < 10) return setError("Describe the idea in a sentence or two.");
        setBusy("Creating the post");
        const post = await api.create({ mode, idea, notes, material, platforms, format });
        onCreated(post.id);
        return;
      }
      if (!files.length) return setError("Add the image, carousel or PDF to upload.");
      setBusy("Uploading your files");
      let uploads;
      if (isPdf) {
        const pdf = await uploadFile(files[0], files[0].name, "uploads");
        const pages: FileRef[] = [];
        if (platforms.some((p) => p !== "linkedin")) {
          setBusy("Turning PDF pages into images for the other platforms");
          const { pdfToImages } = await import("../lib/pdf"); // pdf.js is large: load it only when a PDF is uploaded
          const imgs = await pdfToImages(files[0]);
          for (const [i, b] of imgs.entries()) pages.push(await uploadFile(b, `${files[0].name}-page-${i + 1}.jpg`, "uploads"));
        }
        uploads = { kind: "pdf", pdf, pages, files: [], caption };
      } else {
        const refs: FileRef[] = [];
        for (const f of files) refs.push(await uploadFile(f, f.name, "uploads"));
        uploads = { kind: refs.length > 1 ? "carousel" : "image", files: refs, pages: [], caption };
      }
      const post = await api.create({ mode, platforms, uploads });
      onCreated(post.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>New post</h1>
        <p className="muted">Give the agents an idea, or upload a post you already made. Either way you choose the accounts.</p>
      </header>

      <div className="segmented" role="tablist" aria-label="How to make this post">
        <button role="tab" aria-selected={mode === "generate"} className={mode === "generate" ? "on" : ""} onClick={() => setMode("generate")}>
          <Icon name="spark" size={16} /> Generate with agents
        </button>
        <button role="tab" aria-selected={mode === "upload"} className={mode === "upload" ? "on" : ""} onClick={() => setMode("upload")}>
          <Icon name="upload" size={16} /> Upload a finished post
        </button>
      </div>

      <div className="create-grid">
        <div className="panel">
          {mode === "generate" ? (
            <>
              <label className="field-label" htmlFor="idea">
                The idea
              </label>
              <textarea
                id="idea"
                className="input big"
                rows={4}
                value={idea}
                onChange={(e) => setIdea(e.target.value)}
                placeholder="We just launched a booking system for a local clinic. Patients used to wait 20 minutes on the phone; now they book online in under a minute."
              />
              <label className="field-label" htmlFor="notes">
                Notes and facts <span className="optional">optional</span>
              </label>
              <textarea id="notes" className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Names, numbers, the tech used, a quote from the team. The agents only use facts you give them." />

              <div className="field-label">
                Images for the design <span className="optional">optional, up to 6</span>
              </div>
              <div className="thumbs">
                {material.map((m) => (
                  <figure key={m.url} className="thumb">
                    <img src={m.url} alt={m.name} />
                    <button className="thumb-x" onClick={() => setMaterial((x) => x.filter((y) => y.url !== m.url))} aria-label={`Remove ${m.name}`}>
                      <Icon name="close" size={14} />
                    </button>
                  </figure>
                ))}
                {material.length < 6 && (
                  <button className="thumb thumb-add" onClick={() => materialInput.current?.click()} disabled={Boolean(busy)}>
                    <Icon name="upload" />
                    <span>Add</span>
                  </button>
                )}
              </div>
              <input ref={materialInput} type="file" accept="image/*" multiple hidden onChange={(e) => addMaterial(e.target.files)} />

              <div className="field-label">Format</div>
              <div className="choice-row">
                <label className={`choice ${format === "single" ? "on" : ""}`}>
                  <input type="radio" name="format" checked={format === "single"} onChange={() => setFormat("single")} />
                  <span className="choice-title">Single image</span>
                  <span className="choice-hint">One design per platform</span>
                </label>
                <label className={`choice ${format === "carousel" ? "on" : ""}`}>
                  <input type="radio" name="format" checked={format === "carousel"} onChange={() => setFormat("carousel")} />
                  <span className="choice-title">Carousel</span>
                  <span className="choice-hint">Matching slides; a PDF on LinkedIn</span>
                </label>
              </div>
            </>
          ) : (
            <>
              <div className="field-label">Your file</div>
              <button
                className={`drop ${files.length ? "filled" : ""}`}
                onClick={() => uploadInput.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  pickUploads(e.dataTransfer.files);
                }}
              >
                {files.length ? (
                  <span className="drop-files">
                    {files.map((f) => (
                      <span key={f.name} className="file-chip">
                        <Icon name="file" size={14} /> {f.name}
                      </span>
                    ))}
                    <span className="muted small">Click to choose different files</span>
                  </span>
                ) : (
                  <>
                    <Icon name="upload" size={22} />
                    <span className="drop-title">Drop an image, several images for a carousel, or a PDF</span>
                    <span className="muted small">JPG or PNG, or one PDF. A PDF goes to LinkedIn as a document; other platforms get its pages as images.</span>
                  </>
                )}
              </button>
              <input ref={uploadInput} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => pickUploads(e.target.files)} />
              <label className="field-label" htmlFor="caption">
                Caption <span className="optional">optional</span>
              </label>
              <textarea id="caption" className="input" rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="The text to post with it. Keep it under 280 characters if it goes to X." />
            </>
          )}
        </div>

        <aside className="panel accounts">
          <div className="accounts-head">
            <span className="field-label">Post to</span>
            <button className="link-btn" onClick={() => setPlatforms(all ? [] : PLATFORMS.map((p) => p.id))}>
              {all ? "Clear" : "All accounts"}
            </button>
          </div>
          <ul className="account-list">
            {PLATFORMS.map((p) => {
              const on = platforms.includes(p.id);
              const conn = status?.platforms[p.id];
              return (
                <li key={p.id}>
                  <label className={`account ${on ? "on" : ""}`}>
                    <input type="checkbox" checked={on} onChange={() => toggle(p.id)} />
                    <Mark id={p.id} />
                    <span className="account-text">
                      <span className="account-name">{p.label}</span>
                      <span className="account-size">{mode === "generate" ? (format === "carousel" ? p.slide : p.size) : conn?.connected ? "Connected" : "Not connected yet"}</span>
                    </span>
                    <span className={`conn ${conn?.connected ? "conn-on" : ""}`} title={conn?.connected ? "Connected" : "Not connected: see Settings"} />
                  </label>
                </li>
              );
            })}
          </ul>
          {mode === "generate" && settings && (
            <div className="flow-note">
              <div>
                Captions: <b>{settings.auto_accept_text ? "auto-accept" : "you review"}</b>
              </div>
              <div>
                Designs: <b>{settings.auto_accept_design ? "auto-accept" : "you review"}</b>
              </div>
              <p className="muted small">Change this in Settings. The orchestrator checks every result either way.</p>
            </div>
          )}
          {error && <p className="error">{error}</p>}
          <button className="btn primary wide" onClick={start} disabled={Boolean(busy)}>
            {busy ? `${busy}...` : mode === "generate" ? "Start the agents" : "Continue to publish"}
          </button>
        </aside>
      </div>
    </div>
  );
}
