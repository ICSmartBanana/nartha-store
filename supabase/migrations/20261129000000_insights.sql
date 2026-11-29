-- Observability for try-on: what each try-on cost, a light event log for the try-on funnel,
-- and admin_stats() which feeds the private /pages/insights page (share_admins only).

-- 1) Cost per try-on. The edge function fills these from the image API's usage numbers.
alter table public.tryons
  add column if not exists model text,
  add column if not exists quality text,
  add column if not exists input_text_tokens int,
  add column if not exists input_image_tokens int,
  add column if not exists output_tokens int,
  add column if not exists ms int;

-- Prices in USD per 1M tokens. Edit these rows when OpenAI changes prices or you change model.
-- est_per_image is used for try-ons made before usage was recorded (or if the API returns none).
create table if not exists public.model_prices (
  model text primary key,
  in_text_per_m numeric not null,
  in_image_per_m numeric not null,
  out_per_m numeric not null,
  est_per_image numeric not null,
  updated_at timestamptz not null default now()
);
insert into public.model_prices (model, in_text_per_m, in_image_per_m, out_per_m, est_per_image)
values ('gpt-image-1', 5, 10, 40, 0.09)
on conflict (model) do nothing;

create table if not exists public.ops_config (
  id boolean primary key default true check (id),
  usd_inr numeric not null default 85
);
insert into public.ops_config default values on conflict do nothing;

alter table public.model_prices enable row level security;
alter table public.ops_config enable row level security;

-- 2) Funnel events (only for visitors who already have a session, i.e. opened try-on).
create table if not exists public.events (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  name text not null check (name ~ '^[a-z_]{2,40}$'),
  handle text,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists events_created_idx on public.events (created_at);
create index if not exists events_user_idx on public.events (user_id, created_at);
create index if not exists tryons_created_idx on public.tryons (created_at);
alter table public.events enable row level security;
-- No policies: writes go through log_event(), reads through admin_stats().

create or replace function public.log_event(p_name text, p_handle text default null, p_meta jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid();
begin
  if v_user is null then return; end if;
  if p_name !~ '^[a-z_]{2,40}$' then return; end if;
  -- Cheap abuse guard: at most 300 events per visitor per day, small payloads only.
  if (select count(*) from public.events where user_id = v_user and created_at > now() - interval '1 day') >= 300 then return; end if;
  insert into public.events (user_id, name, handle, meta)
  values (v_user, p_name, left(p_handle, 255),
          case when length(coalesce(p_meta, '{}'::jsonb)::text) <= 1000 then coalesce(p_meta, '{}'::jsonb) else '{}'::jsonb end);
end $$;
revoke all on function public.log_event(text, text, jsonb) from public, anon;
grant execute on function public.log_event(text, text, jsonb) to authenticated;

-- 3) Everything the insights page shows, in one call. Admins only.
create or replace function public.admin_stats(p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := date_trunc('day', now() - make_interval(days => greatest(1, least(p_days, 365)) - 1));
  v_rate numeric := (select usd_inr from public.ops_config limit 1);
  v jsonb;
begin
  if not public.is_share_admin() then raise exception 'not allowed' using errcode = '42501'; end if;

  with t as (
    select tr.*, u.is_anonymous as anon,
      case
        when tr.output_tokens is not null then
          (coalesce(tr.input_text_tokens,0) * coalesce(p.in_text_per_m, d.in_text_per_m)
           + coalesce(tr.input_image_tokens,0) * coalesce(p.in_image_per_m, d.in_image_per_m)
           + tr.output_tokens * coalesce(p.out_per_m, d.out_per_m)) / 1e6
        when tr.status = 'done' then coalesce(p.est_per_image, d.est_per_image)
        else 0 end as cost,
      (tr.output_tokens is null and tr.status = 'done') as estimated
    from public.tryons tr
    left join auth.users u on u.id = tr.user_id
    left join public.model_prices p on p.model = coalesce(tr.model, 'gpt-image-1')
    cross join (select * from public.model_prices where model = 'gpt-image-1') d
    where tr.created_at >= v_from
  ),
  e as (select * from public.events where created_at >= v_from)
  select jsonb_build_object(
    'from', v_from, 'days', p_days, 'usd_inr', v_rate,
    'totals', (select jsonb_build_object(
        'tryons', count(*) filter (where status = 'done'),
        'failed', count(*) filter (where status = 'failed'),
        'pending', count(*) filter (where status = 'pending'),
        'visitors', count(distinct user_id),
        'anon_visitors', count(distinct user_id) filter (where anon),
        'email_visitors', count(distinct user_id) filter (where not anon),
        'products', count(distinct product_handle),
        'cost_usd', round(sum(cost)::numeric, 3),
        'estimated_count', count(*) filter (where estimated),
        'avg_cost_usd', round((sum(cost) filter (where status = 'done') / nullif(count(*) filter (where status = 'done'), 0))::numeric, 4),
        'models', (select coalesce(jsonb_agg(distinct coalesce(model, 'gpt-image-1 (assumed)')), '[]'::jsonb) from t),
        'unpriced_models', (select coalesce(jsonb_agg(distinct t.model), '[]'::jsonb) from t
                            where t.model is not null and not exists (select 1 from public.model_prices m where m.model = t.model)),
        'avg_seconds', round((avg(ms) filter (where status = 'done') / 1000.0)::numeric, 1)
      ) from t),
    'all_time', (select jsonb_build_object('tryons', count(*) filter (where status = 'done'), 'visitors', count(distinct user_id))
                 from public.tryons),
    'daily', (select coalesce(jsonb_agg(x order by x->>'day'), '[]'::jsonb) from (
        select jsonb_build_object('day', g::date,
          'done', count(t.id) filter (where t.status = 'done'),
          'failed', count(t.id) filter (where t.status = 'failed'),
          'visitors', count(distinct t.user_id),
          'cost_usd', round(coalesce(sum(t.cost), 0)::numeric, 3)) x
        from generate_series(v_from, now(), interval '1 day') g
        left join t on t.created_at >= g and t.created_at < g + interval '1 day'
        group by g) s),
    'top_products', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('handle', product_handle, 'tryons', count(*) filter (where status = 'done'),
          'visitors', count(distinct user_id), 'failed', count(*) filter (where status = 'failed')) x
        from t group by product_handle order by count(*) filter (where status = 'done') desc, count(*) desc limit 15) s),
    'errors', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('error', left(error, 160), 'count', count(*), 'last', max(created_at)) x
        from t where status = 'failed' group by left(error, 160) order by count(*) desc limit 10) s),
    'funnel', (select jsonb_build_object(
        'opened', count(distinct user_id) filter (where name = 'tryon_open'),
        'photo_added', count(distinct user_id) filter (where name = 'photo_added'),
        'draped', count(distinct user_id) filter (where name = 'tryon_start'),
        'got_result', count(distinct user_id) filter (where name = 'tryon_result'),
        'added_to_bag', count(distinct user_id) filter (where name = 'add_to_bag' and meta->>'from' = 'tryon'),
        'saved_image', count(distinct user_id) filter (where name = 'image_saved'),
        'hit_limit', count(distinct user_id) filter (where name = 'limit_hit'),
        'repeat_views', count(*) filter (where name = 'tryon_result' and (meta->>'cached')::boolean)
      ) from e),
    'contacts', (select jsonb_build_object(
        'total', count(*), 'opted_in', count(*) filter (where marketing_consent),
        'with_phone', count(*) filter (where phone is not null), 'with_email', count(*) filter (where email is not null),
        'new_in_period', count(*) filter (where created_at >= v_from)) from public.contacts),
    'consent', (select jsonb_build_object('granted', count(*) filter (where granted), 'withdrawn', count(*) filter (where not granted))
                from public.consent_log where created_at >= v_from),
    'shares', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (
        select status, count(*) n from public.shares group by status) s),
    'recent', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select jsonb_build_object('at', created_at, 'handle', product_handle, 'status', status,
          'visitor', left(user_id::text, 8), 'anon', anon, 'cost_usd', round(cost::numeric, 4), 'estimated', estimated,
          'seconds', round((ms / 1000.0)::numeric, 1), 'error', left(error, 120)) x
        from t order by created_at desc limit 25) s)
  ) into v;
  return v;
end $$;
revoke all on function public.admin_stats(int) from public, anon;
grant execute on function public.admin_stats(int) to authenticated;
