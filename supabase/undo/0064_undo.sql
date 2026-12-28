-- 0064 UNDO: the one look goes; the desktop app then asks each table itself, as it did before.
drop function if exists public.helper_look();
notify pgrst, 'reload schema';
