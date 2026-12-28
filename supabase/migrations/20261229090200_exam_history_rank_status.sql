-- Rank and status for exam_history.
--
-- * status: passed/failed when the paper defines a positive pass_mark.
-- * rank: only for papers whose leaderboard is enabled (show_leaderboard).
--   Rank is recomputed for the whole exam after every new result so ties and
--   later submissions stay consistent.
-- * Backfills existing rows. No invented data.

create or replace function public.refresh_exam_history_ranks(p_exam_id text)
returns void
language sql
security definer
set search_path to ''
as $function$
  with ranked as (
    select h.id,
           row_number() over (
             order by h.score desc,
                      h.time_taken asc nulls last,
                      h.submitted_at asc nulls last,
                      h.id asc
           )::int as rk
      from public.exam_history h
     where h.exam_id = p_exam_id
  )
  update public.exam_history eh
     set rank = r.rk
    from ranked r
   where eh.id = r.id;
$function$;

create or replace function public.exam_history_set_rank()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if NEW.exam_id is null then
    return null;
  end if;

  if exists (
    select 1 from public.exam_papers p
     where p.id = NEW.exam_id and p.show_leaderboard is true
  ) then
    perform public.refresh_exam_history_ranks(NEW.exam_id);
  end if;

  return null;
end;
$function$;

drop trigger if exists trg_exam_history_rank on public.exam_history;
create trigger trg_exam_history_rank
  after insert on public.exam_history
  for each row execute function public.exam_history_set_rank();

-- Backfill status from pass_mark when the paper has one.
update public.exam_history h
   set status = case when h.score >= p.pass_mark then 'passed' else 'failed' end
  from public.exam_papers p
 where h.exam_id = p.id
   and p.pass_mark is not null
   and p.pass_mark > 0
   and h.status is null;

-- Backfill ranks for leaderboard-enabled papers.
do $$
declare r record;
begin
  for r in select id from public.exam_papers where show_leaderboard is true loop
    perform public.refresh_exam_history_ranks(r.id);
  end loop;
end $$;
