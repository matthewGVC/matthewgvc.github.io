-- ============================================================
-- 0027 — THE BACKFILL'S STORED PATHS (stage 3, Task 7)
--
--   The backfill renames folders inside a job folder (Photos\Edited -> Photos\2 Edits,
--   Marketing\Showsheet -> Showsheet), so the paths a piece stored (documents.output,
--   outputs, built_from, state) must follow. documents_record_owner refuses the helper a
--   change to output, outputs or built_from unless gvc.piece_build is on, which only
--   save_piece_build sets. This is the helper's one other way in:
--
--   backfill_set_document(p_property, p_tool, p_output, p_outputs, p_built_from, p_state)
--       sets each column of the one documents row keyed by (property_id, tool) whose
--       parameter isn't null, and returns the row (helper/supabase.js rpc() reads a JSON
--       body; a void function answers with none). Only the helper ('not allowed'
--       otherwise); no row -> 'no such piece'. A state change bumps documents.version
--       (documents_version), so an open draft reads as changed: the run is done with the
--       helper stopped and Matt told.
--
-- A plain update of output by the helper is still refused. Needs 0008 (member_role),
-- 0009 and 0017 (the documents triggers). Safe to run more than once.
-- ============================================================

create or replace function public.backfill_set_document(p_property uuid, p_tool text, p_output jsonb,
                                                        p_outputs jsonb, p_built_from jsonb, p_state jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb;
begin
  if public.member_role() is distinct from 'helper' then raise exception 'not allowed'; end if;
  perform set_config('gvc.piece_build', 'on', true);   -- this transaction only (documents_record_owner)
  update public.documents
     set output     = coalesce(p_output, output),
         outputs    = coalesce(p_outputs, outputs),
         built_from = coalesce(p_built_from, built_from),
         state      = coalesce(p_state, state)
   where property_id = p_property and tool = p_tool
  returning to_jsonb(documents.*) into v_row;
  perform set_config('gvc.piece_build', 'off', true);
  if v_row is null then raise exception 'no such piece'; end if;
  return v_row;
end $$;
revoke execute on function public.backfill_set_document(uuid, text, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant  execute on function public.backfill_set_document(uuid, text, jsonb, jsonb, jsonb, jsonb) to authenticated;
