-- Backfill questions.content_hash for rows written outside the import path.
-- Duplicate hashes within the same subject are left NULL (they cannot be
-- backfilled without violating unique_subject_content) and are reported
-- separately. No questions are deleted or modified otherwise.

with h as (
  select q.id,
         q.subject_id,
         public.question_content_hash_v2(q) as h
    from public.questions q
   where q.content_hash is null
),
dupe as (
  select subject_id, h
    from h
   group by subject_id, h
  having count(*) > 1
)
update public.questions q
   set content_hash = h.h
  from h
 where q.id = h.id
   and not exists (
     select 1 from dupe d
      where d.subject_id = h.subject_id and d.h = h.h
   );
