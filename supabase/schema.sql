-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- The server uses the service role key, so these tables are not exposed to the public (row level security on, no policies).

create table if not exists brand_kit (
  id int primary key default 1,
  company text,
  primary_color text default '#0E9AA7',
  secondary_colors text[] default array['#0B2E3F', '#F4B942', '#F2F5F7'],
  logo_url text default '',
  voice text,
  website text default '',
  handle text default '',
  updated_at timestamptz default now()
);

create table if not exists settings (
  id int primary key default 1,
  auto_accept_text boolean default false,
  auto_accept_design boolean default false,
  notify_email text default ''
);

create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  mode text not null,               -- 'generate' or 'upload'
  idea text default '',
  notes text default '',
  material jsonb default '[]',      -- uploaded reference images: [{url, name}]
  platforms text[] not null,        -- only these accounts get the post
  format text default 'single',     -- 'single' or 'carousel'
  status text not null,
  captions jsonb default '{}',      -- {linkedin: "...", x: "..."}
  text_check jsonb default '{}',    -- the orchestrator's last verdict on the captions
  designs jsonb default '{}',       -- {linkedin: {images: [...], pdf, layout, palette, code}}
  uploads jsonb default '{}',       -- upload path: {files: [{url, type}], caption}
  results jsonb default '{}',       -- {linkedin: {ok, url, error}}
  log jsonb default '[]'            -- agent timeline
);

create table if not exists design_history (
  id bigserial primary key,
  created_at timestamptz default now(),
  post_id uuid references posts(id) on delete cascade,
  platform text,
  layout text,
  background text,
  accent text,
  fonts text
);

alter table brand_kit enable row level security;
alter table settings enable row level security;
alter table posts enable row level security;
alter table design_history enable row level security;

-- Public bucket: Instagram, Threads and Facebook download post images from a public link.
insert into storage.buckets (id, name, public) values ('media', 'media', true) on conflict (id) do nothing;

-- New Supabase projects (since May 2026) do not give the API roles access to new tables.
-- Only the server's secret key (service_role) gets access; the public anon key gets none.
grant usage on schema public to service_role;
grant select, insert, update, delete on table brand_kit, settings, posts, design_history to service_role;
grant usage, select on all sequences in schema public to service_role;
