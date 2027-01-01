-- STEP 1, BEFORE ANYTHING ELSE: back up (node helper/backup.js), and check that the new backup has job_video and job_video_changes in it.
--   This deletes both tables, and with them everything people typed on the shoot and video line.
-- STEP 2: the page and the desktop app are on the older code already (the app's backup reads both tables by name).
-- STEP 3: run this. It takes 0087 back. Safe to run more than once.
drop function if exists public.set_job_video(uuid, text, text, text, date, timestamptz);
drop function if exists public.may_note_video(uuid);
drop table if exists public.job_video_changes;
drop table if exists public.job_video;
notify pgrst, 'reload schema';
