-- SQL implementation of the app's canonical question content hash
-- (md5 of the stable-stringified canonical fields), used to backfill
-- questions.content_hash for rows written outside the import path.

create or replace function public.js_stable_stringify(v jsonb)
returns text
language plpgsql
immutable
set search_path to ''
as $function$
declare
  res text;
begin
  if v is null or jsonb_typeof(v) = 'null' then
    return 'null';
  end if;

  if jsonb_typeof(v) = 'boolean' then
    return v::text;
  end if;

  if jsonb_typeof(v) = 'number' then
    return v::text;
  end if;

  if jsonb_typeof(v) = 'string' then
    return to_jsonb(v #>> '{}')::text;
  end if;

  if jsonb_typeof(v) = 'array' then
    select '[' || coalesce(string_agg(public.js_stable_stringify(e), ',' order by ord), '') || ']'
      into res
      from jsonb_array_elements(v) with ordinality t(e, ord);
    return res;
  end if;

  if jsonb_typeof(v) = 'object' then
    select '{' || coalesce(string_agg(to_jsonb(k)::text || ':' || public.js_stable_stringify(val), ',' order by k collate "C"), '') || '}'
      into res
      from jsonb_each(v) t(k, val);
    return res;
  end if;

  return 'null';
end;
$function$;

create or replace function public.question_content_hash_v2(q public.questions)
returns text
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_options jsonb;
  v_canon jsonb;
  v_empty jsonb;
begin
  -- normalize options: map is_correct -> isCorrect (keep existing isCorrect)
  select coalesce(
           jsonb_agg(
             case
               when jsonb_typeof(e) = 'object' and e ? 'is_correct'
                 then (e - 'is_correct') ||
                      jsonb_build_object(
                        'isCorrect',
                        coalesce(e -> 'isCorrect', to_jsonb(coalesce((e ->> 'is_correct')::boolean, false)))
                      )
               else e
             end
             order by ord
           ),
           '[]'::jsonb
         )
    into v_options
    from jsonb_array_elements(coalesce(q.options, '[]'::jsonb)) with ordinality t(e, ord);

  v_canon := jsonb_build_object(
    'subject_id', case when q.subject_id is null then null else to_jsonb(q.subject_id) end,
    'chapter_id', case when q.chapter_id is null then null else to_jsonb(q.chapter_id) end,
    'topic_id', case when q.topic_id is null then null else to_jsonb(q.topic_id) end,
    'comprehension_id', case when q.comprehension_id is null then null else to_jsonb(q.comprehension_id) end,
    'type', case when q.type is null or q.type = '' then null else to_jsonb(q.type) end,
    'body', q.body,
    'options', v_options,
    'answer', q.answer,
    'explanation', q.explanation,
    'difficulty_level', case when q.difficulty_level is null or q.difficulty_level = '' then null else to_jsonb(q.difficulty_level) end,
    'source_type', case when q.source_type is null or q.source_type = '' then null else to_jsonb(q.source_type) end,
    'tags', case when q.tags is null or coalesce(array_length(q.tags, 1), 0) = 0 then null else to_jsonb(q.tags) end,
    'exam_references', case when q.exam_references is null or jsonb_typeof(q.exam_references) = 'array' and jsonb_array_length(q.exam_references) = 0 then null else q.exam_references end,
    'media_id', case when q.media_id is null then null else to_jsonb(q.media_id) end,
    'explanation_media_id', case when q.explanation_media_id is null then null else to_jsonb(q.explanation_media_id) end
  );

  return md5(public.js_stable_stringify(v_canon));
end;
$function$;
