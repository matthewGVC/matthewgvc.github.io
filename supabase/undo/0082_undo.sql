-- Takes 0082 back, once the page is on the older code. What people wrote goes with the tables: take a backup first (node helper/backup.js).
-- Safe to run more than once.
drop function if exists public.set_job_video(uuid, text, text, text, date, timestamptz);
drop function if exists public.may_note_video(uuid);
drop table if exists public.job_video_changes;
drop table if exists public.job_video;
notify pgrst, 'reload schema';
