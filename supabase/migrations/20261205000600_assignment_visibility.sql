-- Patients, their representatives, and approved family may see WHICH caretaker
-- is assigned (to call them from the help screen). They already see that
-- caretaker's name and phone via can_see_profile; this exposes only the
-- assignment rows for that same patient, nothing about other residents.
drop policy assignments_select on public.caretaker_assignments;
create policy assignments_select on public.caretaker_assignments for select to authenticated
  using (
    caretaker_id = auth.uid()
    or private.is_admin_for(patient_id)
    or private.is_nurse_for(patient_id)
    or private.is_own_patient(patient_id)
    or private.is_representative(patient_id)
    or private.family_can(patient_id, null)
  );
