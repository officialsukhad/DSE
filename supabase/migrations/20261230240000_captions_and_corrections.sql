-- Two faults of S05 to S07, found when the other side read them.

-- As before. Captions that the company refused go behind the others, and those that someone is sending take no room.
create or replace function app.captions_to_send(p_company text, p_most integer, p_lease interval)
  returns table (video_id uuid, reference text, language text, cues jsonb)
  language sql security definer set search_path = ''
  begin atomic
    with due as (
      select videos.id, videos.reference, languages.language, kept.captions -> languages.language as cues
      from app.course_version_videos kept
      join app.videos on videos.id = kept.video_id
      cross join (values ('en'), ('zh-HK')) as languages (language)
      left join app.sent_captions sent on sent.video_id = videos.id and sent.language = languages.language
      where videos.company = p_company and videos.state = 'ready' and kept.number = app.seen_version(kept.course_id)
        and sent.cues is distinct from kept.captions -> languages.language
        and (sent.taken_until is null or sent.taken_until <= clock_timestamp())
      order by sent.taken_until nulls first, videos.id, languages.language limit p_most
    ), taken as (
      insert into app.sent_captions as sent (video_id, language, taken_until)
        select id, due.language, clock_timestamp() + p_lease from due
        on conflict (video_id, language) do update set taken_until = excluded.taken_until
          where sent.taken_until is null or sent.taken_until <= clock_timestamp()
        returning sent.video_id, sent.language
    )
    select due.id, due.reference, due.language, due.cues
    from due join taken on taken.video_id = due.id and taken.language = due.language;
  end;

-- As before. A part that a person marked is noted as looked at, or a correction would find the same answers for ever.
create or replace function app.mark_answers(p_attempt uuid, p_marked_by text) returns numeric
  language plpgsql security definer set search_path = '' set jit = off
as $$
begin
  -- A correction at the same moment waits for this, or this for the correction.
  perform from app.question_versions versions join app.attempt_questions questions
      on questions.question_id = versions.question_id and questions.number = versions.number
    where questions.attempt_id = p_attempt order by versions.question_id, versions.number for share of versions;
  insert into app.attempt_answers as answers (attempt_id, part_id, outcome, marks, marked_with)
    select p_attempt, parts.part_id, marked.outcome, case when marked.outcome = 'right' then (parts.part ->> 'marks')::numeric
        when marked.outcome in ('wrong', 'unanswered') and parts.part ->> 'kind' <> 'written' then 0 end, parts.key_number
      from app.parts_of_attempt(p_attempt) parts
      left join app.attempt_answers known on known.attempt_id = p_attempt and known.part_id = parts.part_id
      cross join lateral (select case
        when not app.is_answered(known.answer) then 'unanswered'
        when parts.part ->> 'kind' = 'written' then case p_marked_by when 'staff' then 'waiting' else 'notMarked' end
        when app.is_right(parts.answer_key, known.answer) then 'right'
        else 'wrong'
      end as outcome) marked
    on conflict (attempt_id, part_id) do update
      -- What a person decided stays.
      set outcome = case when answers.outcome = 'marked' then answers.outcome else excluded.outcome end,
        marks = case when answers.outcome = 'marked' then answers.marks else excluded.marks end, marked_with = excluded.marked_with;
  return (select coalesce(sum(marks), 0) from app.attempt_answers where attempt_id = p_attempt);
end $$;
