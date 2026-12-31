-- Creates the first admin of the internal area and prints a one-time token.
-- Open <SITE_URL>/intern/einladung/<token> within 7 days to set the password.
-- Change user name, first name and jersey number before running; 319452 is the TEAM_ID from compose.yaml.
with m as (
  insert into intern_members (team_id, username, first_name, jersey_number, role)
  values (319452, 'vorname', 'Vorname', 4, 'admin')
  returning id
), t as (
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as token
)
insert into intern_tokens (token_hash, member_id, expires_at)
select encode(sha256(convert_to(t.token, 'UTF8')), 'hex'), m.id, now() + interval '7 days'
from m, t
returning (select token from t) as token;
