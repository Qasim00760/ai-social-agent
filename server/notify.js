/**
 * Notification agent: emails the user when a post is waiting for review and when it has gone live.
 * Gmail SMTP through Nodemailer with an App Password (free). Without the settings it only logs.
 */
import nodemailer from "nodemailer";
import { PLATFORMS } from "./platforms.js";

export function createNotifier(env = process.env) {
  const ready = Boolean(env.GMAIL_USER && env.GMAIL_APP_PASSWORD);
  const transport = ready
    ? nodemailer.createTransport({ service: "gmail", auth: { user: env.GMAIL_USER, pass: env.GMAIL_APP_PASSWORD } })
    : null;
  const appUrl = (env.APP_URL || "").replace(/\/$/, "");

  async function send(to, subject, text, html) {
    const target = to || env.GMAIL_USER;
    if (!transport || !target) {
      console.log(`[notify] (email not set up) ${subject}`);
      return { sent: false };
    }
    await transport.sendMail({ from: `"Social Agent" <${env.GMAIL_USER}>`, to: target, subject, text, html });
    return { sent: true };
  }

  const link = (post) => (appUrl ? `${appUrl}/?post=${post.id}` : "");
  const title = (post) => (post.idea || post.uploads?.caption || "Uploaded post").slice(0, 60);

  return {
    ready,
    reviewWaiting(post, stage, to) {
      const what = stage === "text" ? "caption" : "design";
      const l = link(post);
      return send(
        to,
        `Review needed: ${what} for "${title(post)}"`,
        `The ${what} for "${title(post)}" is ready for your review.${l ? `\nOpen it: ${l}` : ""}`,
        `<p>The <b>${what}</b> for "${escape(title(post))}" is ready for your review.</p>${l ? `<p><a href="${l}">Open the post</a></p>` : ""}`,
      );
    },
    live(post, to) {
      const done = Object.entries(post.results ?? {}).filter(([, r]) => r.ok);
      const failed = Object.entries(post.results ?? {}).filter(([, r]) => !r.ok);
      const lines = done.map(([p, r]) => `${PLATFORMS[p].label}: ${r.url}`);
      const fails = failed.map(([p, r]) => `${PLATFORMS[p].label} failed: ${r.error}`);
      return send(
        to,
        `${done.length ? "Live" : "Not published"}: "${title(post)}"`,
        [`"${title(post)}"`, ...lines, ...fails].join("\n"),
        `<p>"${escape(title(post))}"</p><ul>${done.map(([p, r]) => `<li>${PLATFORMS[p].label}: <a href="${r.url}">${r.url}</a></li>`).join("")}${fails.map((f) => `<li>${escape(f)}</li>`).join("")}</ul>`,
      );
    },
  };
}

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
