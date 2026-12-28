create or replace function public.question_content_hash_v2(q public.questions)
returns text
language plpgsql
immutable
set search_path to ''
as $function$
declare
  v_options jsonb;
  v_canon jsonb;
begin
  if q.options is null then
    v_options := null;
  elsif jsonb_typeof(q.options) = 'array' then
    if jsonb_array_length(q.options) = 0 then
      v_options := null;
    else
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
        from jsonb_array_elements(q.options) with ordinality t(e, ord);
    end if;
  else
    v_options := q.options;
  end if;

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
