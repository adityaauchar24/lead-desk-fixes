-- Bug 6: prevent duplicate leads from the same form submission.
-- Partial unique index: only enforce when submission_id is present,
-- so existing NULL rows and submissions without an id still work.
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_submission_id
  ON leads (submission_id)
  WHERE submission_id IS NOT NULL;