import { useState } from "react";
import { label, type Brand, type PlatformId } from "../lib/api";
import { Icon, Mark } from "./ui";

/**
 * How the post will look in the feed: the account name, the caption (cut like the platform cuts it) and the
 * image or carousel. A neutral frame, not a copy of each app's interface.
 */
export function FeedPreview({
  platform,
  brand,
  caption,
  images,
  pdf,
}: {
  platform: PlatformId;
  brand: Brand;
  caption: string;
  images: string[];
  pdf?: string;
}) {
  const [i, setI] = useState(0);
  const [open, setOpen] = useState(false);
  const cut = { linkedin: 210, x: 280, instagram: 125, facebook: 240, threads: 500 }[platform];
  const long = caption.length > cut;
  const shown = open || !long ? caption : `${caption.slice(0, cut).trimEnd()}...`;
  const textFirst = platform !== "instagram";
  const img = images[Math.min(i, images.length - 1)];

  const media = images.length > 0 && (
    <div className="pv-media">
      <img src={img} alt={`${label(platform)} design${images.length > 1 ? `, slide ${i + 1} of ${images.length}` : ""}`} />
      {images.length > 1 && (
        <>
          <button className="pv-nav pv-prev" onClick={() => setI((v) => Math.max(0, v - 1))} disabled={i === 0} aria-label="Previous slide">
            <Icon name="left" />
          </button>
          <button className="pv-nav pv-next" onClick={() => setI((v) => Math.min(images.length - 1, v + 1))} disabled={i === images.length - 1} aria-label="Next slide">
            <Icon name="right" />
          </button>
          <span className="pv-count">
            {i + 1} / {images.length}
          </span>
        </>
      )}
    </div>
  );

  return (
    <article className={`pv pv-${platform}`}>
      <header className="pv-head">
        {brand.logo_url ? <img className="pv-avatar" src={brand.logo_url} alt="" /> : <span className="pv-avatar pv-avatar-blank">{brand.company.slice(0, 1)}</span>}
        <div>
          <div className="pv-name">{brand.company}</div>
          <div className="pv-sub">
            {brand.handle || label(platform)} · now
          </div>
        </div>
        <Mark id={platform} size="sm" />
      </header>
      {!textFirst && media}
      <p className="pv-text">
        {shown}
        {long && (
          <button className="link-btn" onClick={() => setOpen((v) => !v)}>
            {open ? " less" : " more"}
          </button>
        )}
      </p>
      {textFirst && media}
      {pdf && (
        <a className="pv-pdf" href={pdf} target="_blank" rel="noreferrer">
          <Icon name="file" size={16} /> Posted to LinkedIn as a PDF carousel
        </a>
      )}
    </article>
  );
}
