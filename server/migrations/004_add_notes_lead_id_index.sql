-- Bug 3: speed up per-lead note counts and the joined leads listing.
CREATE INDEX IF NOT EXISTS idx_notes_lead_id ON notes (lead_id);