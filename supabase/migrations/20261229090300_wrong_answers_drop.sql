-- Move the last dependency (student_topic_analytics view) to the current
-- mistakes source (exam_history_details + mistake_dismissals), then drop the
-- legacy wrong_answers table. No question or attempt data is touched.

create or replace view public.student_topic_analytics as
with resp as (
  select d.question_id as qid,
         eh.user_id,
         d.is_correct as ok,
         d.selected_option as sel,
         coalesce(eh.submitted_at, eh.created_at, d.created_at, 'epoch'::timestamptz) as occ,
         d.created_at as dca,
         d.id as did
    from public.exam_history eh
    join public.exam_history_details d on d.exam_history_id = eh.id
   where eh.user_id = auth.uid()
     and eh.status is distinct from 'fraud_detected'
),
latest as (
  select distinct on (r.qid) r.*
    from resp r
   order by r.qid, r.occ desc, r.dca desc, r.did desc
),
last_answered as (
  select distinct on (r.qid) r.qid, r.ok
    from resp r
   where r.ok is not null
   order by r.qid, r.occ desc, r.dca desc, r.did desc
),
dismissed as (
  select md.question_id as qid, max(md.created_at) as dismissed_at
    from public.mistake_dismissals md
   where md.user_id = auth.uid()
   group by md.question_id
)
select q.chapter_id,
       q.subject_id,
       q.topic_id,
       t.name_bn as topic_name_bn,
       t.name_en as topic_name_en,
       count(*)::integer as total_mistakes,
       auth.uid() as user_id
  from latest l
  left join last_answered la on la.qid = l.qid
  left join dismissed x on x.qid = l.qid
  join public.questions q on q.id = l.qid
  join public.topics t on t.id = q.topic_id
 where l.ok is distinct from true
   and (x.dismissed_at is null or l.occ > x.dismissed_at)
 group by q.chapter_id, q.subject_id, q.topic_id, t.name_bn, t.name_en;

drop table if exists public.wrong_answers;
