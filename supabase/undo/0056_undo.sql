-- The way back from 0056 (owner SQL, never a script). The track record's page then says the map couldn't load and goes on
-- without it; the list is untouched. The points are lost: helper/deals/points.js looks them up again (free, about 4 minutes).
drop function if exists public.team_deal_points();
drop function if exists public.save_deal_points(jsonb, text[]);
drop table if exists public.deal_points;
