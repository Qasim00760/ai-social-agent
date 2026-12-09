import { useState } from "react";
import { api, PLATFORMS, type Settings, type Status } from "../lib/api";
import { Mark, Toggle } from "../components/ui";

const HELP: Record<string, string> = {
  linkedin: "developer.linkedin.com: create an app, add the Share on LinkedIn product, get a token with w_member_social.",
  x: "developer.x.com: create an app with Read and Write, buy pay-per-use credits, copy the 4 OAuth 1.0a keys.",
  facebook: "developers.facebook.com: a Meta app linked to your Facebook Page; a Page access token.",
  instagram: "An Instagram professional account linked to the same Facebook Page; uses the Page token.",
  threads: "Add the Threads use case to the Meta app and generate a Threads user token.",
};

export function SettingsPage({ settings, status, onSaved }: { settings: Settings; status: Status | null; onSaved: (s: Settings) => void }) {
  const [s, setS] = useState(settings);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  async function save(patch: Partial<Settings>) {
    const next = { ...s, ...patch };
    setS(next);
    setError("");
    try {
      onSaved(await api.saveSettings(patch));
      setMsg("Saved.");
      setTimeout(() => setMsg(""), 1500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Settings</h1>
        <p className="muted">How much the agents decide on their own, where notifications go, and which accounts are connected.</p>
      </header>

      <section className="panel">
        <h2>Review</h2>
        <Toggle
          checked={s.auto_accept_text}
          onChange={(v) => save({ auto_accept_text: v })}
          label="Accept captions automatically"
          hint="Off: you approve every caption. On: captions move on by themselves when the orchestrator finds no problem."
        />
        <Toggle
          checked={s.auto_accept_design}
          onChange={(v) => save({ auto_accept_design: v })}
          label="Accept designs automatically"
          hint="On: designs that pass the orchestrator's checks are published without waiting for you."
        />
      </section>

      <section className="panel">
        <h2>Notifications</h2>
        <label className="field-label" htmlFor="email">
          Email for reviews and "it's live" messages
        </label>
        <div className="notebox-row">
          <input id="email" className="input" type="email" value={s.notify_email} onChange={(e) => setS({ ...s, notify_email: e.target.value })} placeholder="you@example.com" />
          <button className="btn" onClick={() => save({ notify_email: s.notify_email })}>
            Save
          </button>
        </div>
        <p className="muted small">{status?.email ? "Gmail is set up on the server." : "Gmail is not set up yet: add GMAIL_USER and GMAIL_APP_PASSWORD on the server."}</p>
      </section>

      <section className="panel">
        <h2>Accounts</h2>
        <p className="muted small">Keys live only in the server settings (Vercel environment variables), never in the code or this page.</p>
        <ul className="conn-list">
          {PLATFORMS.map((p) => {
            const c = status?.platforms[p.id];
            return (
              <li key={p.id}>
                <Mark id={p.id} />
                <div>
                  <b>{p.label}</b>
                  <p className="muted small">{c?.connected ? "Connected." : HELP[p.id]}</p>
                  {!c?.connected && c?.missing.length ? <p className="mono small">Missing: {c.missing.join(", ")}</p> : null}
                </div>
                <span className={`pill ${c?.connected ? "pill-good" : "pill-muted"}`}>{c?.connected ? "Connected" : "Not connected"}</span>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="panel">
        <h2>System</h2>
        <ul className="sys">
          <li>
            Storage: <b>{status?.storage === "supabase" ? "Supabase" : "temporary memory (set up Supabase so posts are kept)"}</b>
          </li>
          <li>
            Language models: <b>{[status?.models.groq && "Groq", status?.models.gemini && "Gemini"].filter(Boolean).join(" + ") || "none set"}</b>
          </li>
        </ul>
      </section>
      {error && <p className="error">{error}</p>}
      {msg && <p className="ok-text">{msg}</p>}
    </div>
  );
}
