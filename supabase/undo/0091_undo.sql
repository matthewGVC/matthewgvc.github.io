-- The way back from 0091 (owner SQL, never a script): an agent reads every state's folder requests again, as 0033 had it. Nothing is lost.
drop policy if exists "agents read their own" on public.folder_requests;
