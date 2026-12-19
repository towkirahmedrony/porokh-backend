# Duplicate pre-check for question imports

Every question import runs **one** `check_question_duplicates` call per paper
before anything is written. This file is the binding procedure for the backend,
the AI importer and any agent that imports a paper by hand.

## The RPC

```sql
public.check_question_duplicates(p_items jsonb)
  returns table(item_index int, status text, matches jsonb)
```

- `p_items`: a JSON **array**; each element is
  `{"body": {"text_bn": "...", "text_en": "..."}, "options": [{"id":1, "text_bn":"...", "text_en":"...", "isCorrect":true}, ...]}`.
- `item_index` is the **0-based** position in that array.
- `status`: `new` | `exact_duplicate` | `same_stem_diff_options` | `no_text`.
- `matches` (max 5): `id, slug, subject_id, chapter_id, status, match ("exact"|"stem"), stem_bn, stem_en, correct_bn, correct_en`.
- It compares across **all subjects** and ignores soft-deleted rows.
- `explanation` is **not** part of the compared content: changing only the
  explanation still returns `exact_duplicate`. That is intended.
- Only `service_role` may execute it. The backend calls it with the service-role
  client (`supabase.rpc`); a human/agent calls it directly in SQL.

## Mandatory step

1. Build the parsed questions of **one paper** into a single array.
2. Send them in **ONE** call: `supabase.rpc('check_question_duplicates', { p_items: items })`.
   Chunk at **200 items** per call for very large papers; never more.
3. Map the rows back by `item_index`.

**Forbidden:** searching question by question, looping `ILIKE`/`LIKE` queries, or
re-checking a question after the batch call.

## Decision rules

| status | action |
|---|---|
| `new` | Insert normally. |
| `exact_duplicate` | **Do not insert.** Reuse `matches[0].id` (the `match:"exact"` row). If the paper needs the question, link that existing id in `exam_paper_questions`. Compare `correct_bn`/`correct_en` with the new answer; if they differ, report an **answer conflict** and stop for user review. |
| `same_stem_diff_options` | **Neither insert nor skip.** Show it in the report with the existing options/answer and ask the user. |
| `no_text` | Malformed (empty stem). Report it, do not insert. |

## Mandatory report before any write

    N new, X exact duplicates (linked to existing), Y same-stem-different-options (need decision), Z malformed

List the existing ids for X and Y. **Write to the database only after the user
approves this report.**

## Last line of defence

`trg_questions_content_identity_guard` rejects an insert whose content
fingerprint already exists, raising SQLSTATE **23505** with
`DETAIL=canonical_question_id=<uuid>`. When an insert still fails that way, treat
it as an exact duplicate and link the question to that canonical id — do not
retry, do not rewrite the payload.

Never change `questions`, the fingerprint column or the existing triggers as part
of an import.
