-- AI jobs: money reserved before each call to the model, and a claim token
-- per run of a job.
-- reserved_usd: the most a call in progress can cost. The daily cap counts it
-- together with what was spent, so jobs queued or running in several
-- processes can never together go past the cap.
-- claim: set each time a process takes the job. Renewing the lease, saving
-- the result and putting the job back in the queue all require the same
-- claim, so a process whose lease ran out (and whose job another process took
-- over) can no longer change the job.
alter table ai_jobs
  add column reserved_usd numeric(10, 5) not null default 0,
  add column claim uuid;
