# AI Social Media Content Agent

A team of AI agents that writes a social media post in a software house's own voice, codes the design for each platform, checks both, and publishes to LinkedIn, X, Instagram, Facebook and Threads, only on the accounts you pick.

## How a post moves through the system

1. **Dashboard:** generate a new post with the agents, or upload one you already made (an image, several images, or a PDF).
2. **Accounts:** pick all accounts or specific ones. Nothing is designed for, or sent to, an account you did not pick.
3. **Text Agent:** writes one caption per chosen platform, with its own length and tone (a longer story on LinkedIn, short on X, casual on Instagram, Facebook and Threads).
4. **Orchestrator:** checks the captions. Code rules cover length (X counts links as 23 characters), hashtags, emojis, sales language and copy-pasted text; a model judges brand voice, story and invented facts. If something is off it sends one instruction back to the Text Agent (up to two retries).
5. **Text review:** if auto-accept is off you approve, edit, or write a note ("shorter on X"), which the orchestrator turns into a proper instruction.
6. **Design Agent:** writes HTML and CSS for each chosen platform at that platform's size (or a carousel of matching slides), using the brand kit and the record of past designs. Puppeteer renders the code into images.
7. **Orchestrator:** measures the rendered design: exact size, text inside the frame and not cut off, readable font size, logo present, enough brand teal, a different layout from the last post. A vision model also checks contrast and overlaps. Problems go back to the Design Agent.
8. **Design review:** approve, or ask for a change on one platform.
9. **Publishing Agent:** posts to each chosen account with that platform's API. LinkedIn carousels go up as PDF documents.
10. **Notification:** an email when a post waits for review and when it is live.

The workflow diagram from the brief is followed exactly, including the auto-accept switches for text and design in **Settings**.

## Tools

| Agent | Tool |
|---|---|
| Text, Orchestrator | Groq (Gemini as backup), Groq vision for design review |
| Design | The model writes HTML/CSS, Puppeteer + headless Chrome renders it |
| Publishing | LinkedIn Posts API, X API v2, Meta Graph API (Facebook, Instagram), Threads API |
| Notification | Gmail via Nodemailer |
| Storage | Supabase (brand kit, settings, posts, design history, images) |

Why each was chosen: [docs/tools.md](docs/tools.md).

## Run it

```bash
npm install
cp .env.example .env      # fill in the keys (see docs/setup.md)
npm run dev               # dashboard on http://localhost:5173
npm test
```

Without Supabase keys the app still runs, but keeps everything in memory. Without a platform's keys that platform shows "Not connected" and is never posted to.

Setting up each platform, Supabase and Gmail: [docs/setup.md](docs/setup.md).

## Project layout

```
src/                     dashboard (React)
server/agents/text.js    Text Agent
server/agents/design.js  Design Agent and the design checks
server/agents/orchestrator.js   caption checks and turning user notes into instructions
server/render.js         renders the design code safely and measures it
server/pipeline.js       the workflow, step by step
server/publish/          one file per platform API
server/notify.js         Gmail notifications
prompts/                 instructions for each agent
supabase/schema.sql      tables and the storage bucket
tests/                   tests for the checks, renderer, platform calls and workflow
```

## Safety

- The dashboard is locked with `ADMIN_PASSWORD`, because it can publish to real accounts.
- Every key and token is an environment variable, never in the code.
- Design code from the model runs with scripts stripped and blocked and with no network access.
