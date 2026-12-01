-- Meaning-based extras (search by idea, From earlier, the "Looks like" notice, suggested tags),
-- switched on for closed testing of 0.11. Applied to the project on 1 Dec 2026.
-- To switch them off:  update public.feature_flags set enabled = false, updated_at = now() where key = 'meaning_search';
insert into public.feature_flags (key, enabled, description)
values ('meaning_search', true, 'Meaning-based extras: search by idea, From earlier, Looks like notice, suggested tags. On for closed testing from 0.11.')
on conflict (key) do update set enabled = excluded.enabled, description = excluded.description, updated_at = now();
