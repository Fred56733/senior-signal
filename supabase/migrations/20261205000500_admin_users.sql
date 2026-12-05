-- Senior Signal — admin user activation (item 3).
-- Deactivation is server-side: RLS helpers check profiles.active, so a
-- deactivated user loses all access immediately, on every device. The change
-- is written to the audit log with the prior value.

create function public.set_user_active(p_user_id uuid, p_active boolean)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_target public.profiles;
begin
  if v_uid is null then
    return jsonb_build_object('error', 'NOT_AUTHENTICATED');
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found or not private.is_admin_of(v_target.org_id) then
    perform private.log_denied('access.denied', 'profile', p_user_id, null,
      jsonb_build_object('via', 'set_user_active', 'code', 'NOT_ALLOWED'));
    return jsonb_build_object('error', 'NOT_ALLOWED');
  end if;
  if p_user_id = v_uid then
    return jsonb_build_object('error', 'CANNOT_CHANGE_SELF');
  end if;
  if v_target.active = p_active then
    return jsonb_build_object('id', p_user_id, 'active', p_active);
  end if;

  update public.profiles set active = p_active where id = p_user_id;

  insert into public.audit_events
    (org_id, actor_id, actor_role, action, record_type, record_id, prior_value, new_value)
  values
    (v_target.org_id, v_uid, private.my_role(),
     case when p_active then 'user.reactivated' else 'user.deactivated' end,
     'profile', p_user_id,
     jsonb_build_object('active', v_target.active), jsonb_build_object('active', p_active));

  return jsonb_build_object('id', p_user_id, 'active', p_active);
end;
$$;

revoke all on function public.set_user_active(uuid, boolean) from public, anon;
grant execute on function public.set_user_active(uuid, boolean) to authenticated;
