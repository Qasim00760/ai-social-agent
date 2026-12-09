# Setup

## 1. Supabase (storage)

1. supabase.com > **New project**.
2. **SQL Editor** > **New query** > paste `supabase/schema.sql` > **Run**. This creates the tables and the public `media` bucket.
3. **Project Settings** > **API**: copy **Project URL** into `SUPABASE_URL` and the **service_role** key into `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Gmail (notifications)

1. Turn on 2-Step Verification for the Gmail account.
2. myaccount.google.com/apppasswords > create an app password.
3. `GMAIL_USER` = the address, `GMAIL_APP_PASSWORD` = the 16-letter password, `APP_URL` = the site's link.

## 3. LinkedIn

1. developer.linkedin.com > **Create app** (it must be linked to a LinkedIn Page; your own page is fine).
2. **Products** tab: add **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**.
3. **Auth** tab > **OAuth 2.0 tools** > create a token with scopes `openid profile w_member_social`. Copy it into `LINKEDIN_ACCESS_TOKEN` (it lasts 60 days).
4. Your member id: open `https://api.linkedin.com/v2/userinfo` with that token; `sub` is the id. Set `LINKEDIN_AUTHOR_URN=urn:li:person:<sub>`.
   For a company page instead, the token needs `w_organization_social` (Community Management API, needs LinkedIn's approval) and the author is `urn:li:organization:<id>`.

## 4. Facebook Page and Instagram

1. The Instagram account must be a **professional** account linked to the Facebook Page.
2. developers.facebook.com > **Create app** > use case **Manage everything on your Page** (and Instagram).
3. **Graph API Explorer**: choose the app, add permissions `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`, `instagram_content_publish`, `business_management`, then **Generate Access Token**.
4. Run `GET me/accounts`: copy the page `id` into `META_PAGE_ID` and its `access_token` into `META_PAGE_TOKEN` (exchange it for a long-lived token with the Access Token Debugger > **Extend**).
5. Run `GET <page-id>?fields=instagram_business_account`: copy that id into `IG_USER_ID`.

## 5. Threads

1. In the same Meta app add the use case **Access the Threads API** with `threads_basic` and `threads_content_publish`.
2. **App roles** > add your Threads account as a **Threads tester**, accept the invite in Threads (Settings > Account > Website permissions).
3. Use case settings > **User token generator** > generate a token: `THREADS_ACCESS_TOKEN`.
4. Open `https://graph.threads.net/v1.0/me?fields=id&access_token=<token>`: `THREADS_USER_ID`.

## 6. X

1. developer.x.com > developer console > create a project and app.
2. **User authentication settings**: app permissions **Read and write**.
3. **Keys and tokens**: copy API Key and Secret (`X_API_KEY`, `X_API_SECRET`), then generate Access Token and Secret **after** setting Read and write (`X_ACCESS_TOKEN`, `X_ACCESS_SECRET`).
4. The X API is pay-per-use: add a few dollars of credits in the console. A post costs about $0.015 (more if it has a link).

## 7. Vercel

Import the GitHub repo in Vercel and add every variable from `.env.example` under **Settings > Environment Variables**, including `ADMIN_PASSWORD`. Redeploy after changing variables.
