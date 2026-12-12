-- The final data processing agreement replaces the provisional one: each
-- business records when it accepted which version (until now the DPA shared
-- terms_accepted_at). Online booking notes may hold health details (the form
-- suggests injuries or pregnancy), so the customer's explicit consent is
-- recorded with the note.
alter table tenants add column dpa_accepted_at timestamptz;
update tenants set dpa_accepted_at = terms_accepted_at where dpa_version is not null;
alter table bookings add column health_consent_at timestamptz;
