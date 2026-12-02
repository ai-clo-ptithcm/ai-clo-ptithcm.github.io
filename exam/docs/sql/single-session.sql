-- Apply only after testing; existing duplicate active sessions must be reviewed.
create unique index if not exists exam_one_active_session
on public.attempt_sessions(attempt_id) where revoked_at is null;

create or replace function public.exam_issue_single_session(
 p_attempt_id uuid,p_device_id text,p_token_hash text,p_user_agent text
) returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare a public.exam_attempts%rowtype;
begin
 if coalesce(length(p_device_id),0) not between 1 and 128 or p_token_hash !~ '^[0-9a-f]{64}$' then return false; end if;
 select * into a from public.exam_attempts where id=p_attempt_id for update;
 if not found or a.status not in ('ready','in_progress','locked') then return false; end if;
 if exists(select 1 from public.attempt_sessions where attempt_id=a.id and revoked_at is null and device_id is distinct from p_device_id) then return false; end if;
 update public.attempt_sessions set revoked_at=now() where attempt_id=a.id and revoked_at is null;
 insert into public.attempt_sessions(attempt_id,device_id,token_hash,user_agent)
 values(a.id,p_device_id,p_token_hash,left(p_user_agent,512));
 return true;
end;
$$;
revoke all on function public.exam_issue_single_session(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.exam_issue_single_session(uuid,text,text,text) to service_role;
