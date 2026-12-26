-- WebOS 0002 — people come from IIOS (ADR-010). IIOS says who somebody is and which organization they
-- belong to; the role inside WebOS is decided here. A person who signs in for the first time has no
-- role, and sees nothing until an administrator gives one.
alter table member alter column role drop not null;
alter table member add column role_set_by text;
alter table member add column last_sign_in timestamptz;
alter table member drop constraint member_principal_id_check;
alter table member add constraint member_principal_id_check check (principal_id ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$');
alter table member add constraint member_display_name_check check (length(display_name) between 1 and 200);

-- The API can add a person, but only without a role; giving one is a separate, attributed step.
grant insert (org_id, principal_id, display_name, last_sign_in) on member to webos_app;
grant update (display_name, last_sign_in, role, role_set_by) on member to webos_app;
create function webos_check_role() returns trigger language plpgsql as $$
begin
  if new.role is distinct from old.role then
    if new.role_set_by is null or new.role_set_by = new.principal_id then
      raise exception 'a role is given by somebody else';
    end if;
  end if;
  return new;
end $$;
create trigger member_role before update on member for each row execute function webos_check_role();
