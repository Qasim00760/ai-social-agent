# Tools used for each agent, and why

| Part | Tool | Why |
|---|---|---|
| Dashboard | React + Vite (TypeScript) | Fast to build screens with review steps, previews and live agent activity. |
| Server | Node.js + Express, on Vercel | One language for the whole project. Holds every key, so none reach the browser. |
| Text Agent | Groq (`openai/gpt-oss-120b`), Gemini as backup | Both free. Groq answers in a few seconds; if its daily quota runs out the same request goes to Gemini. Output is JSON with one caption per chosen platform, so a platform can never be skipped or mixed up. |
| Orchestrator | The same language models, plus plain code checks | Code measures what can be measured exactly (X's 280 characters with links counted as 23, hashtag counts, emojis on LinkedIn, sales words, a caption copied to two platforms; for designs: canvas size, text outside the frame or cut off, text too small, logo missing, how much of the image is the brand teal, same layout as the last post). The model judges brand voice, story versus advert, and invented facts. A Groq vision model looks at the rendered image for problems code cannot see, such as low contrast or overlapping text. Problems go back to the agent as one instruction, up to two retries. |
| Design Agent | The language model writes HTML and CSS; Puppeteer + headless Chrome renders it | The brief asks for real code instead of a generated image. Each platform gets its own canvas (LinkedIn 1200x1200, Instagram 1080x1350, Facebook 1200x630, X 1600x900, Threads 1080x1440; carousels use slide sizes). The code is treated as untrusted: scripts and links are stripped, a Content-Security-Policy blocks scripts, and every network request from the page is refused. Fonts and images are passed in as data. On Vercel the browser is `@sparticuz/chromium`. |
| Carousels | Same Design Agent, several slides sharing one CSS; `pdf-lib` | Slides share the stylesheet so they read as one series. LinkedIn shows a PDF document as a swipeable carousel, so its slides are joined into a PDF. |
| Brand kit and design history | Supabase (Postgres + public storage bucket) | Free. Every agent reads the brand kit from one table. A `design_history` table records layout, background, accent and fonts of every design; the Design Agent sees the last six and the orchestrator rejects a repeat of the previous post's layout. Instagram, Threads and Facebook download images from a public link, which the storage bucket gives. |
| Uploads | Supabase signed upload links; `pdfjs-dist` in the browser | Files go straight from the browser to storage, so Vercel's 4.5 MB request limit does not apply. A PDF goes to LinkedIn as a document; for other platforms its pages are turned into images first. |
| Publishing Agent | Each platform's own API | LinkedIn Posts API (`/rest/posts`, images and documents), X API v2 (`/2/media/upload`, `/2/tweets`, OAuth 1.0a), Meta Graph API for the Facebook Page and Instagram, Threads API. A post is only sent to the platforms chosen when it was created; the server refuses any other. |
| Notifications | Gmail through Nodemailer (App Password) | Free and needs no extra account. Emails when a post waits for review and when it is live, with links. |
| Security | Admin password, environment variables | The dashboard can post to real accounts, so every API call needs the password. All keys and tokens are environment variables (`.env` locally, Vercel settings online), never in the code. |

## Not included (future work)

- Tracking likes, comments and reach after a post goes live.
- Videos and reels.
- Several companies or clients in one system.
- Scheduling posts for a later time.
