-- 보기 전용 링크 시험: 주인만 만들고, 로그인 없이 이번 주·다음 주 14일만 읽고, 1시간 뒤 막힘
\set ON_ERROR_STOP 0
\set QUIET 1
insert into auth.users values ('dddddddd-0000-0000-0000-000000000004'), ('eeeeeeee-0000-0000-0000-000000000005') on conflict do nothing;

create temp table vresult (name text, ok boolean, detail text);
grant all on vresult to anon, authenticated;

-- D: 근무표 주인
set role authenticated; set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
insert into public.schedules (anchor_date, anchor_shift) values ((now() at time zone 'Asia/Seoul')::date, '야');
insert into public.overrides (schedule_id, day, shift) select id, (now() at time zone 'Asia/Seoul')::date - (extract(isodow from (now() at time zone 'Asia/Seoul')::date)::int - 1) + 6, '휴' from public.schedules where owner_id = auth.uid();
insert into public.overrides (schedule_id, day, shift) select id, (now() at time zone 'Asia/Seoul')::date + 15, '일' from public.schedules where owner_id = auth.uid();
insert into public.overrides (schedule_id, day, shift) select id, (now() at time zone 'Asia/Seoul')::date - 10, '일' from public.schedules where owner_id = auth.uid();
select create_view_link() as link \gset
select (:'link'::json ->> 'token') as vtoken, (:'link'::json ->> 'expires_at') as vexp \gset
insert into vresult select 'D 링크 만들기', :'vtoken' ~ '^[0-9a-f-]{36}$', :'link';
insert into vresult select 'D 링크는 1시간 유효', abs(extract(epoch from (:'vexp'::timestamptz - now())) - 3600) < 60, :'vexp';
do $$ begin perform count(*) from public.view_links; insert into vresult values ('D 링크 표 직접 읽기 막힘', false, 'read');
exception when others then insert into vresult values ('D 링크 표 직접 읽기 막힘', true, sqlerrm); end $$;
reset role;

-- E: 근무표 없는 사람은 못 만듦
set role authenticated; set request.jwt.claim.sub = 'eeeeeeee-0000-0000-0000-000000000005';
do $$ begin perform public.create_view_link(); insert into vresult values ('E 근무표 없으면 링크 못 만듦', false, 'created');
exception when others then insert into vresult values ('E 근무표 없으면 링크 못 만듦', true, sqlerrm); end $$;
reset role;

-- anon: 링크로 읽기만
set role anon; set request.jwt.claim.sub = '';
insert into vresult select 'anon 링크로 2주 14일 받음', json_array_length(view_schedule(:'vtoken') -> 'days') = 14, coalesce(view_schedule(:'vtoken')::text, 'null');
insert into vresult select 'anon 월요일부터', extract(isodow from (view_schedule(:'vtoken') ->> 'week_start')::date) = 1 and (view_schedule(:'vtoken') -> 'days' -> 0 ->> 'day') = (view_schedule(:'vtoken') ->> 'week_start'), coalesce(view_schedule(:'vtoken') ->> 'week_start', 'null');
insert into vresult select 'anon 오늘 근무(순환 계산)', exists (select 1 from json_array_elements(view_schedule(:'vtoken') -> 'days') e where e ->> 'day' = (now() at time zone 'Asia/Seoul')::date::text and e ->> 'shift' = '야') or extract(isodow from (now() at time zone 'Asia/Seoul')::date) = 7, coalesce((view_schedule(:'vtoken') -> 'days')::text, 'null');
insert into vresult select 'anon 이번 주 바꾼 근무 반영', exists (select 1 from json_array_elements(view_schedule(:'vtoken') -> 'days') e where e ->> 'day' = ((now() at time zone 'Asia/Seoul')::date - (extract(isodow from (now() at time zone 'Asia/Seoul')::date)::int - 1) + 6)::text and e ->> 'shift' = '휴'), coalesce((view_schedule(:'vtoken') -> 'days')::text, 'null');
insert into vresult select 'anon 기준일·순환 안 줌', (view_schedule(:'vtoken') -> 'anchor_date') is null and (view_schedule(:'vtoken') -> 'anchor_shift') is null and (view_schedule(:'vtoken') -> 'overrides') is null, coalesce(view_schedule(:'vtoken')::text, 'null');
insert into vresult select 'anon 2주 밖 근무 안 줌', position(((now() at time zone 'Asia/Seoul')::date + 15)::text in view_schedule(:'vtoken')::text) = 0 and position(((now() at time zone 'Asia/Seoul')::date - 10)::text in view_schedule(:'vtoken')::text) = 0, coalesce(view_schedule(:'vtoken')::text, 'null');
insert into vresult select 'anon 만료 시각도 받음', (view_schedule(:'vtoken') ->> 'expires_at') is not null, coalesce(view_schedule(:'vtoken') ->> 'expires_at', 'null');
insert into vresult select 'anon 틀린 토큰은 빈 값', view_schedule(gen_random_uuid()) is null, coalesce(view_schedule(gen_random_uuid())::text, 'null');
do $$ begin perform public.create_view_link(); insert into vresult values ('anon 링크 못 만듦', false, 'created');
exception when others then insert into vresult values ('anon 링크 못 만듦', true, sqlerrm); end $$;
reset role;

-- 위젯 토큰을 링크 토큰처럼 넣어도 안 열림
select widget_token as wtoken from public.schedules s join auth.users u on u.id = s.owner_id where s.owner_id = 'dddddddd-0000-0000-0000-000000000004' \gset
set role anon;
insert into vresult select 'anon 위젯 토큰을 링크로 쓰면 빈 값', view_schedule(:'wtoken') is null, coalesce(view_schedule(:'wtoken')::text, 'null');
reset role;

-- 1시간이 지나면 막힘
update public.view_links set expires_at = now() - interval '1 second' where token = :'vtoken';
set role anon;
insert into vresult select 'anon 지난 링크는 빈 값', view_schedule(:'vtoken') is null, coalesce(view_schedule(:'vtoken')::text, 'null');
reset role;

-- 하루 넘게 지난 링크는 새 링크를 만들 때 지워짐
update public.view_links set expires_at = now() - interval '2 days' where token = :'vtoken';
set role authenticated; set request.jwt.claim.sub = 'dddddddd-0000-0000-0000-000000000004';
select create_view_link() is not null as made \gset
reset role;
insert into vresult select '오래된 링크 정리', not exists (select 1 from public.view_links where token = :'vtoken'), (select count(*) from public.view_links)::text || '개 남음';

\unset QUIET
select case when ok then 'PASS' else 'FAIL' end as "결과", name as "시험", left(detail, 90) as "내용" from vresult;
select count(*) filter (where ok) || ' / ' || count(*) as "통과" from vresult;
