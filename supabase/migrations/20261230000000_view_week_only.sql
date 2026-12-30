-- 보기 전용 링크는 이번 주와 다음 주(한국 날짜, 이번 주 월요일부터 14일) 근무만 준다.
-- 사용자 요청(2026-12-30): "이번 주 것만 보이고 다른 건 더 못 보게" → "다음 주 것까지는 보이게".
-- 전에는 기준일(anchor)과 바꾼 근무(오늘 -7일 ~ +60일)를 줘서, 받은 사람이 나머지 날짜도 계산할 수 있었다.
-- 이제 서버가 14일치 근무 결과만 계산해서 돌려준다. 기준일·순환·그 밖의 날 바꾼 근무는 내보내지 않는다.
-- 함수 이름·인자·권한은 그대로(view.html이 부르는 곳 그대로).
-- 돌려주는 모양: {"today", "week_start", "expires_at", "days": [{"day", "shift"} × 14]}. 틀리거나 지난 토큰이면 null.

create or replace function public.view_schedule(p_token uuid) returns json
language sql stable security definer set search_path = '' as $$
  with link as (
    select s.id as sid, s.anchor_date, s.anchor_shift, l.expires_at,
           (now() at time zone 'Asia/Seoul')::date as today
      from public.view_links l join public.schedules s on s.id = l.schedule_id
     where l.token = p_token and l.expires_at > now()
  ), wk as (
    select link.*, today - (extract(isodow from today)::int - 1) as week_start from link
  ), d as (
    select wk.sid, (wk.week_start + g) as day,
           (array['일','야','조','휴'])[(((array_position(array['일','야','조','휴'], wk.anchor_shift) - 1) + ((wk.week_start + g) - wk.anchor_date)) % 4 + 4) % 4 + 1] as cycle_shift
      from wk, generate_series(0, 13) g
  )
  select json_build_object(
    'today', wk.today,
    'week_start', wk.week_start,
    'expires_at', wk.expires_at,
    'days', (
      select json_agg(json_build_object('day', d.day, 'shift', coalesce(o.shift, d.cycle_shift)) order by d.day)
        from d left join public.overrides o on o.schedule_id = d.sid and o.day = d.day
    ))
  from wk;
$$;

revoke execute on function public.view_schedule(uuid) from public, anon, authenticated;
grant execute on function public.view_schedule(uuid) to anon, authenticated;
