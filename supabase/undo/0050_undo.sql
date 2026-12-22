-- The way back from 0050 (owner SQL, never a script). Run it before 0048's undo. Agents' and marketing's track record
-- then says it couldn't load; the owner's, admins' and ops managers' is untouched. No row is lost: the function holds none.
drop function if exists public.team_track_record();
