import type { LogEntry } from "../lib/api";

const AGENTS: Record<string, { name: string; short: string }> = {
  text: { name: "Text Agent", short: "T" },
  design: { name: "Design Agent", short: "D" },
  orchestrator: { name: "Orchestrator", short: "O" },
  publish: { name: "Publishing Agent", short: "P" },
  notify: { name: "Notification", short: "N" },
  user: { name: "You", short: "Y" },
};

/** The agents' conversation for this post: who did what, and why the orchestrator sent work back. */
export function Timeline({ log, working }: { log: LogEntry[]; working: string }) {
  return (
    <section className="timeline" aria-label="Agent activity">
      <h2 className="side-title">Agent activity</h2>
      {!log.length && !working && <p className="muted small">The agents' steps will appear here.</p>}
      <ol>
        {log.map((e, i) => {
          const a = AGENTS[e.agent] ?? { name: e.agent, short: "?" };
          const sentBack = e.agent === "orchestrator" && /sent .* back/i.test(e.message);
          return (
            <li key={i} className={`tl tl-${e.agent} ${sentBack ? "tl-back" : ""}`}>
              <span className="tl-dot">{a.short}</span>
              <div className="tl-body">
                <div className="tl-head">
                  <span className="tl-name">{a.name}</span>
                  <time>{new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                </div>
                <p>{e.message}</p>
              </div>
            </li>
          );
        })}
        {working && (
          <li className="tl tl-working" aria-live="polite">
            <span className="tl-dot">
              <span className="spinner" />
            </span>
            <div className="tl-body">
              <p>{working}</p>
            </div>
          </li>
        )}
      </ol>
    </section>
  );
}
