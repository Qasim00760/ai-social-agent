import { useEffect, useState } from "react";
import { api, type Post } from "../lib/api";
import { Mark, StatusPill, timeAgo } from "../components/ui";

export function PostsPage({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.posts().then(setPosts).catch((e) => setError(e.message));
  }, []);

  const waiting = posts?.filter((p) => ["text_review", "design_review"].includes(p.status)).length ?? 0;

  return (
    <div className="page">
      <header className="page-head row">
        <div>
          <h1>Posts</h1>
          <p className="muted">{posts ? `${posts.length} post${posts.length === 1 ? "" : "s"}${waiting ? `, ${waiting} waiting for your review` : ""}` : "Loading..."}</p>
        </div>
        <button className="btn primary" onClick={onNew}>
          New post
        </button>
      </header>
      {error && <p className="error">{error}</p>}
      {posts && !posts.length && (
        <div className="panel center empty">
          <p>No posts yet.</p>
          <p className="muted small">Start with an idea, like a project you shipped or something the team learned this week.</p>
          <button className="btn primary" onClick={onNew}>
            Create the first post
          </button>
        </div>
      )}
      {posts && posts.length > 0 && (
        <div className="table" role="table">
          <div className="tr th" role="row">
            <span role="columnheader">Post</span>
            <span role="columnheader">Accounts</span>
            <span role="columnheader">Status</span>
            <span role="columnheader">Created</span>
          </div>
          {posts.map((p) => {
            const thumb = p.mode === "upload" ? p.uploads?.files?.[0]?.url ?? p.uploads?.pages?.[0]?.url : Object.values(p.designs ?? {})[0]?.images?.[0];
            return (
              <button key={p.id} className="tr" role="row" onClick={() => onOpen(p.id)}>
                <span className="cell-post" role="cell">
                  {thumb ? <img src={thumb} alt="" /> : <span className="thumb-blank" />}
                  <span>
                    <span className="cell-title">{p.idea || p.uploads?.caption || p.uploads?.pdf?.name || "Uploaded post"}</span>
                    <span className="muted small">{p.mode === "upload" ? "Uploaded" : p.format === "carousel" ? "Carousel" : "Single image"}</span>
                  </span>
                </span>
                <span className="cell-marks" role="cell">
                  {p.platforms.map((id) => (
                    <Mark key={id} id={id} size="sm" />
                  ))}
                </span>
                <span role="cell">
                  <StatusPill status={p.status} />
                </span>
                <span className="muted small" role="cell">
                  {timeAgo(p.created_at)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
