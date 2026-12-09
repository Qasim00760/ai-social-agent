import { useRef, useState } from "react";
import { api, uploadFile, type Brand } from "../lib/api";
import { Icon } from "../components/ui";

export function BrandPage({ brand, onSaved }: { brand: Brand; onSaved: (b: Brand) => void }) {
  const [b, setB] = useState<Brand>(brand);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const logoInput = useRef<HTMLInputElement>(null);
  const set = <K extends keyof Brand>(k: K, v: Brand[K]) => setB((x) => ({ ...x, [k]: v }));

  async function uploadLogo(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError("The logo must be an image (PNG with a transparent background works best).");
    setError("");
    setBusy("Uploading logo");
    try {
      const ref = await uploadFile(file, file.name, "brand");
      set("logo_url", ref.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setError("");
    setMsg("");
    setBusy("Saving");
    try {
      const saved = await api.saveBrand(b);
      onSaved({ ...b, ...saved });
      setMsg("Saved. Every new design uses this from now on.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Brand kit</h1>
        <p className="muted">One place every agent reads from: the Text Agent uses the voice, the Design Agent the colours and logo.</p>
      </header>
      <div className="brand-grid">
        <section className="panel">
          <div className="field-label">Logo</div>
          <div className="logo-row">
            <div className="logo-box">{b.logo_url ? <img src={b.logo_url} alt="Logo" /> : <span className="muted small">No logo yet</span>}</div>
            <div>
              <button className="btn" onClick={() => logoInput.current?.click()} disabled={Boolean(busy)}>
                <Icon name="upload" size={16} /> {b.logo_url ? "Replace logo" : "Upload logo"}
              </button>
              <p className="muted small">PNG or SVG with a transparent background. Without a logo the designs show the company name instead.</p>
            </div>
          </div>
          <input ref={logoInput} type="file" accept="image/*" hidden onChange={(e) => uploadLogo(e.target.files?.[0])} />

          <div className="two">
            <div>
              <label className="field-label" htmlFor="company">
                Company name
              </label>
              <input id="company" className="input" value={b.company} onChange={(e) => set("company", e.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="handle">
                Handle <span className="optional">optional</span>
              </label>
              <input id="handle" className="input" value={b.handle} onChange={(e) => set("handle", e.target.value)} placeholder="@yourcompany" />
            </div>
          </div>
          <label className="field-label" htmlFor="website">
            Website <span className="optional">optional</span>
          </label>
          <input id="website" className="input" value={b.website} onChange={(e) => set("website", e.target.value)} placeholder="yourcompany.com" />

          <label className="field-label" htmlFor="voice">
            Tone of voice
          </label>
          <textarea id="voice" className="input" rows={5} value={b.voice} onChange={(e) => set("voice", e.target.value)} />
          <p className="muted small">Describe how the company talks. The Text Agent writes in this voice and the orchestrator checks for it.</p>
        </section>

        <section className="panel">
          <div className="field-label">Main colour</div>
          <div className="color-row">
            <input type="color" value={b.primary_color} onChange={(e) => set("primary_color", e.target.value)} aria-label="Main colour" />
            <input className="input mono" value={b.primary_color} onChange={(e) => set("primary_color", e.target.value)} />
          </div>
          <p className="muted small">The brand's teal blue. Every design must show it clearly; the orchestrator measures it in the image.</p>

          <div className="field-label">Secondary colours</div>
          {b.secondary_colors.map((c, i) => (
            <div className="color-row" key={i}>
              <input type="color" value={c} onChange={(e) => set("secondary_colors", b.secondary_colors.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Secondary colour ${i + 1}`} />
              <input className="input mono" value={c} onChange={(e) => set("secondary_colors", b.secondary_colors.map((x, j) => (j === i ? e.target.value : x)))} />
              <button className="btn ghost" onClick={() => set("secondary_colors", b.secondary_colors.filter((_, j) => j !== i))} aria-label="Remove colour">
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
          {b.secondary_colors.length < 5 && (
            <button className="link-btn" onClick={() => set("secondary_colors", [...b.secondary_colors, "#ffffff"])}>
              Add a colour
            </button>
          )}

          <div className="field-label">Sample</div>
          <div className="sample" style={{ background: b.secondary_colors[0] ?? "#0b2e3f" }}>
            <div className="sample-shape" style={{ background: b.primary_color }} />
            {b.logo_url ? <img src={b.logo_url} alt="" /> : <span className="sample-word">{b.company}</span>}
            <div className="sample-head">A headline in your colours</div>
            <div className="sample-bar">
              {[b.primary_color, ...b.secondary_colors].map((c) => (
                <i key={c} style={{ background: c }} />
              ))}
            </div>
          </div>
        </section>
      </div>
      <div className="save-bar">
        {error && <p className="error">{error}</p>}
        {msg && <p className="ok-text">{msg}</p>}
        <button className="btn primary" onClick={save} disabled={Boolean(busy)}>
          {busy ? `${busy}...` : "Save brand kit"}
        </button>
      </div>
    </div>
  );
}
