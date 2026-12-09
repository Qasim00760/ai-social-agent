import { useCallback, useEffect, useState } from "react";
import { api, ApiError, getKey, setKey, type Brand, type Settings, type Status } from "./lib/api";
import { BrandPage } from "./pages/Brand";
import { CreatePage } from "./pages/Create";
import { PostsPage } from "./pages/Posts";
import { PostView } from "./pages/PostView";
import { SettingsPage } from "./pages/Settings";
import { Icon } from "./components/ui";

type View = { page: "create" | "posts" | "brand" | "settings" } | { page: "post"; id: string };

const fromUrl = (): View => {
  const id = new URLSearchParams(location.search).get("post");
  return id ? { page: "post", id } : { page: "posts" };
};

export default function App() {
  const [view, setView] = useState<View>(fromUrl);
  const [brand, setBrand] = useState<Brand | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [b, s, st] = await Promise.all([api.brand(), api.settings(), api.status()]);
      setBrand(b);
      setSettings(s);
      setStatus(st);
      setLocked(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setLocked(true);
      else setError(e instanceof Error ? e.message : "Could not reach the server.");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const go = (v: View) => {
    setView(v);
    history.pushState(null, "", v.page === "post" ? `?post=${v.id}` : location.pathname);
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const onPop = () => setView(fromUrl());
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  if (locked) return <Login onDone={load} />;

  const nav = [
    { id: "create", label: "New post", icon: "create" },
    { id: "posts", label: "Posts", icon: "posts" },
    { id: "brand", label: "Brand kit", icon: "brand" },
    { id: "settings", label: "Settings", icon: "settings" },
  ] as const;
  const active = view.page === "post" ? "posts" : view.page;
  const notConnected = status ? Object.values(status.platforms).filter((p) => !p.connected).length : 0;

  return (
    <div className="shell">
      <aside className="nav">
        <div className="nav-brand">
          {brand?.logo_url ? <img src={brand.logo_url} alt="" /> : <span className="nav-logo" aria-hidden="true" />}
          <div>
            <div className="nav-company">{brand?.company ?? "Social Agent"}</div>
            <div className="nav-sub">Social media agents</div>
          </div>
        </div>
        <nav>
          {nav.map((n) => (
            <button key={n.id} className={`nav-item ${active === n.id ? "on" : ""}`} onClick={() => go({ page: n.id })} aria-current={active === n.id ? "page" : undefined}>
              <Icon name={n.icon} />
              <span>{n.label}</span>
              {n.id === "settings" && notConnected > 0 && <span className="nav-badge" title={`${notConnected} accounts not connected`}>{notConnected}</span>}
            </button>
          ))}
        </nav>
        {status?.storage === "memory" && <p className="nav-warn">Storage is temporary. Add Supabase keys so posts are kept.</p>}
      </aside>

      <main className="content">
        {error && <p className="error">{error}</p>}
        {!brand || !settings ? (
          !error && <p className="muted page">Loading...</p>
        ) : view.page === "create" ? (
          <CreatePage status={status} settings={settings} onCreated={(id) => go({ page: "post", id })} />
        ) : view.page === "posts" ? (
          <PostsPage onOpen={(id) => go({ page: "post", id })} onNew={() => go({ page: "create" })} />
        ) : view.page === "post" ? (
          <PostView key={view.id} id={view.id} brand={brand} onBack={() => go({ page: "posts" })} />
        ) : view.page === "brand" ? (
          <BrandPage brand={brand} onSaved={setBrand} />
        ) : (
          <SettingsPage settings={settings} status={status} onSaved={setSettings} />
        )}
      </main>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState(getKey());
  const [error, setError] = useState("");
  return (
    <div className="login">
      <form
        className="panel login-card"
        onSubmit={async (e) => {
          e.preventDefault();
          setKey(value);
          try {
            await api.settings();
            onDone();
          } catch {
            setError("That password is not right.");
          }
        }}
      >
        <span className="nav-logo big" aria-hidden="true" />
        <h1>Social Agent</h1>
        <p className="muted small">This dashboard can publish to your company's accounts, so it is locked.</p>
        <label className="field-label" htmlFor="pw">
          Password
        </label>
        <input id="pw" className="input" type="password" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
        {error && <p className="error">{error}</p>}
        <button className="btn primary wide">Open dashboard</button>
      </form>
    </div>
  );
}
