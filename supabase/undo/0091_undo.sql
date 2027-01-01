-- The way back from 0091 (owner SQL, never a script). The answers are lost; a listing already made from one stays. Put the page and the app back first.
drop trigger if exists properties_zz_buyer_links on public.properties;
drop trigger if exists asana_tasks_zz_buyer_links on public.asana_tasks;
drop function if exists public.guard_buyer_links();
drop function if exists public.answer_buy_side(text, boolean);
drop table if exists public.buy_side_answers;
drop trigger if exists asana_writes_no_buyers on public.asana_writes;
drop function if exists public.no_writes_to_buyers();
