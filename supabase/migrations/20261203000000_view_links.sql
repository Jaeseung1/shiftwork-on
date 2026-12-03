-- 보기 전용 링크: 앱이 없는 사람도 브라우저로 근무표를 본다. 1시간이 지나면 막힌다.
-- 주인이 create_view_link()로 토큰을 만들고, view.html?t=<토큰>이 로그인 없이 view_schedule()로 읽는다.
-- 위젯 토큰(widget_token)과 따로 둔다: 링크가 퍼져도 1시간 뒤면 끝나고, 위젯 토큰은 드러나지 않는다.
-- 이미 있는 표·함수는 건드리지 않고 새로 더하기만 한다.

create table public.view_links (
  token       uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules (id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '1 hour'
);

create index view_links_schedule_idx on public.view_links (schedule_id);

-- 표는 아무도 직접 못 읽는다(정책 없음). 아래 두 함수로만 다룬다.
alter table public.view_links enable row level security;
revoke all on public.view_links from anon, authenticated;

-- 링크 만들기(근무표 주인만). {"token", "expires_at"}를 돌려준다. 하루 넘게 지난 링크는 이때 지운다.
create function public.create_view_link() returns json
language plpgsql volatile security definer set search_path = '' as $$
declare
  sid uuid;
  r public.view_links;
begin
  select id into sid from public.schedules where owner_id = auth.uid();
  if sid is null then raise exception 'no schedule for this user' using errcode = '42501'; end if;
  delete from public.view_links where expires_at < now() - interval '1 day';
  insert into public.view_links (schedule_id) values (sid) returning * into r;
  return json_build_object('token', r.token, 'expires_at', r.expires_at);
end $$;

-- 링크로 읽기(로그인 없이). widget_schedule과 같은 모양에 expires_at을 더한다. 틀리거나 지난 토큰이면 null.
create function public.view_schedule(p_token uuid) returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'anchor_date', s.anchor_date,
    'anchor_shift', s.anchor_shift,
    'updated_at', s.updated_at,
    'expires_at', l.expires_at,
    'overrides', coalesce((
      select json_agg(json_build_object('day', o.day, 'shift', o.shift) order by o.day)
        from public.overrides o
       where o.schedule_id = s.id
         and o.day between ((now() at time zone 'Asia/Seoul')::date - 7) and ((now() at time zone 'Asia/Seoul')::date + 60)
    ), '[]'::json))
  from public.view_links l join public.schedules s on s.id = l.schedule_id
  where l.token = p_token and l.expires_at > now();
$$;

revoke execute on function public.create_view_link(), public.view_schedule(uuid) from public, anon, authenticated;
grant execute on function public.create_view_link() to authenticated;
grant execute on function public.view_schedule(uuid) to anon, authenticated;
