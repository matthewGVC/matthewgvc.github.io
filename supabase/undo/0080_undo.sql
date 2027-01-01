-- Undo 0080: the page goes back first (it keeps the ids it couldn't end and tries again each time, which does no harm). Safe to run more than once.
drop function if exists public.end_sign_in(uuid);
