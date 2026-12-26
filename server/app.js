import express from 'express';
import { createMailer } from './lib/mailer.js';
import { leadScope, canAccessLead } from './lib/access.js';
import { runDigest } from './lib/digest.js';

const TEAMS = ['sales', 'accounts'];
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Returns the UTC start (inclusive) and end (exclusive) of "today" in IST.
function istTodayWindow(now) {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const ymd = istNow.toISOString().slice(0, 10);
  const start = new Date(`${ymd}T00:00:00.000+05:30`);
  const end = new Date(`${ymd}T23:59:59.999+05:30`);
  return { start, end };
}

export function createApp({ db, mailer = createMailer(db), clock = () => new Date() } = {}) {
  const app = express();
  app.use(express.json());

  function currentUser(req) {
    const id = Number(req.get('x-user-id'));
    if (!id) return null;
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id) ?? null;
  }

  function requireUser(req, res, next) {
    const user = currentUser(req);
    if (!user) return res.status(401).json({ error: 'Not signed in' });
    req.user = user;
    next();
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/users', (req, res) => {
    res.json(db.prepare('SELECT id, name, role, team FROM users ORDER BY id').all());
  });

  // Public enquiry form.
  // FIX (Bug 6): idempotent on submission_id, and the thank-you email is
  // only sent after the lead is actually created (not before).
  app.post('/api/leads', async (req, res) => {
    const { name, email, phone, message, team, submission_id } = req.body ?? {};
    if (!name?.trim() || !email?.includes('@') || !message?.trim()) {
      return res.status(400).json({ error: 'Name, a valid email and a message are required' });
    }
    const leadTeam = TEAMS.includes(team) ? team : 'sales';
    const subId = submission_id ?? null;

    // If this submission was already accepted, return it without re-sending mail.
    if (subId) {
      const existing = db
        .prepare('SELECT id FROM leads WHERE submission_id = ?')
        .get(subId);
      if (existing) {
        return res.status(200).json({ id: Number(existing.id), duplicate: true });
      }
    }

    // Insert first, then send the email. If a race inserts the same
    // submission_id concurrently, the unique index rejects the second one.
    let result;
    try {
      result = db
        .prepare('INSERT INTO leads (name, email, phone, message, team, submission_id) VALUES (?, ?, ?, ?, ?, ?)')
        .run(name.trim(), email.trim(), phone ?? null, message.trim(), leadTeam, subId);
    } catch (err) {
      if (subId && String(err.message).includes('UNIQUE')) {
        const existing = db
          .prepare('SELECT id FROM leads WHERE submission_id = ?')
          .get(subId);
        return res.status(200).json({ id: Number(existing.id), duplicate: true });
      }
      throw err;
    }

    await mailer.send({
      to: email,
      subject: 'Thanks for your enquiry',
      body: `Hi ${name.trim()}, thanks for getting in touch. Our ${leadTeam} team will reply shortly.`,
    });

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  // FIX (Bug 2): count is computed from the database in IST, not kept in memory.
  app.get('/api/stats', (req, res) => {
    const { start, end } = istTodayWindow(clock());
    const { n } = db
      .prepare('SELECT COUNT(*) AS n FROM leads WHERE created_at >= ? AND created_at <= ?')
      .get(start.toISOString(), end.toISOString());
    res.json({ leadsToday: n });
  });

  // FIX (Bug 3): single query with LEFT JOINs instead of 2N+1 queries.
  app.get('/api/leads', requireUser, (req, res) => {
    const scope = leadScope(req.user);
    const rows = db
      .prepare(
        `SELECT l.*,
                u.name AS owner_name,
                COUNT(n.id) AS notes_count
         FROM leads l
         LEFT JOIN users u ON u.id = l.owner_id
         LEFT JOIN notes n ON n.lead_id = l.id
         WHERE ${scope.where}
         GROUP BY l.id
         ORDER BY l.created_at DESC`,
      )
      .all(...scope.params);
    res.json(rows);
  });

  // FIX (Bug 4): enforce the same access rules on the detail route.
  app.get('/api/leads/:id', requireUser, (req, res) => {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(req.params.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!canAccessLead(req.user, lead)) return res.status(403).json({ error: 'Not allowed' });

    const notes = db
      .prepare(
        `SELECT notes.id, notes.content AS text, notes.created_at, users.name AS author
         FROM notes JOIN users ON users.id = notes.author_id
         WHERE notes.lead_id = ? ORDER BY notes.created_at`,
      )
      .all(lead.id);

    res.json({ ...lead, notes });
  });

  // FIX (Bug 4): enforce access before writing a note.
  app.post('/api/leads/:id/notes', requireUser, (req, res) => {
    const text = req.body?.text?.trim();
    if (!text) return res.status(400).json({ error: 'Note text is required' });
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(req.params.id));
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    if (!canAccessLead(req.user, lead)) return res.status(403).json({ error: 'Not allowed' });

    const result = db
      .prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)')
      .run(lead.id, req.user.id, text, text);
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  // Called by the scheduler every morning at 9:00 AM IST.
  app.post('/api/internal/digest', async (req, res) => {
    res.json(await runDigest(db, mailer, clock()));
  });

  return app;
}


