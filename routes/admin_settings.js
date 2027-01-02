// Admin: own details, system and security settings, and notifications
const router = require('express').Router();
const pool = require('../db');

const DEFAULTS = { registration_open: '1', max_attempts: '5' };
const ATTEMPT_CHOICES = [3, 5, 10];

// The settings table is created automatically, so there is no SQL to run
const ready = pool
  .query(
    `CREATE TABLE IF NOT EXISTS hb_setting (
       name VARCHAR(40) PRIMARY KEY,
       value VARCHAR(100) NOT NULL
     )`
  )
  .catch((e) => console.error('Could not create hb_setting:', e.message));

async function setting(name) {
  await ready;
  const [rows] = await pool.execute('SELECT value FROM hb_setting WHERE name = ?', [name]);
  return rows[0] ? rows[0].value : DEFAULTS[name];
}

async function save(name, value) {
  await ready;
  await pool.execute(
    `INSERT INTO hb_setting (name, value) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE value = ?`,
    [name, value, value]
  );
}

const fail = (res, e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error' });
};

// ---------- Used by server.js ----------

// Stops new registrations while the admin has them switched off
async function registrationGate(req, res, next) {
  try {
    if ((await setting('registration_open')) === '0')
      return res.status(403).json({ error: 'New registrations are closed for now' });
    next();
  } catch (e) {
    fail(res, e);
  }
}

// Pauses logins after too many wrong passwords from one device for one account
const WINDOW = 15 * 60 * 1000;
const failures = new Map();

async function loginGuard(req, res, next) {
  try {
    const max = Number(await setting('max_attempts'));
    const name = String((req.body && req.body.username) || '').trim().toLowerCase();
    const key = `${req.ip}|${name}`;
    let entry = failures.get(key);
    if (!entry || Date.now() - entry.start > WINDOW) {
      entry = { start: Date.now(), count: 0 };
      failures.set(key, entry);
    }
    if (entry.count >= max)
      return res.status(429).json({ error: 'Too many wrong attempts. Try again in 15 minutes' });

    // Counted before the password check, so that fast repeated tries cannot slip through
    entry.count += 1;
    res.on('finish', () => {
      if (res.statusCode === 401) return;
      if (res.statusCode === 200) failures.delete(key);
      else entry.count -= 1;
    });
    next();
  } catch (e) {
    fail(res, e);
  }
}

// ---------- Settings ----------
router.get('/settings', async (req, res) => {
  try {
    res.json({
      registration_open: (await setting('registration_open')) === '1',
      max_attempts: Number(await setting('max_attempts')),
    });
  } catch (e) {
    fail(res, e);
  }
});

router.put('/settings', async (req, res) => {
  const { registration_open, max_attempts } = req.body || {};
  if (registration_open !== undefined && typeof registration_open !== 'boolean')
    return res.status(400).json({ error: 'Invalid request' });
  if (max_attempts !== undefined && !ATTEMPT_CHOICES.includes(max_attempts))
    return res.status(400).json({ error: 'Invalid request' });

  try {
    if (registration_open !== undefined)
      await save('registration_open', registration_open ? '1' : '0');
    if (max_attempts !== undefined) await save('max_attempts', String(max_attempts));
    res.json({ message: 'Saved' });
  } catch (e) {
    fail(res, e);
  }
});

// ---------- The admin's own details ----------
async function adminProfile(loginId) {
  const [rows] = await pool.execute(
    'SELECT full_name, phone, email FROM `user` WHERE login_id = ?',
    [loginId]
  );
  return rows[0] || null;
}

router.get('/account-info', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT login_id, username, account_status, created_at FROM login WHERE login_id = ?',
      [req.user.login_id]
    );
    const profile = await adminProfile(req.user.login_id);
    res.json({
      ...rows[0],
      has_profile: profile !== null,
      name: (profile && profile.full_name) || '',
      phone: (profile && profile.phone) || '',
      email: (profile && profile.email) || '',
    });
  } catch (e) {
    fail(res, e);
  }
});

router.put('/account-info', async (req, res) => {
  const body = req.body || {};
  const text = (key) => String(body[key] ?? '').trim();
  const [username, name, email] = [text('username'), text('name'), text('email')];
  const phone = text('phone').replace(/[\s-]/g, '');

  if (!username || username.length > 50)
    return res.status(400).json({ error: 'Enter a username' });

  try {
    const profile = await adminProfile(req.user.login_id);
    if (profile) {
      if (!name || name.length > 50)
        return res.status(400).json({ error: 'Enter a name' });
      if (phone && !/^\+?\d{10,13}$/.test(phone))
        return res.status(400).json({ error: 'Enter a valid phone number' });
      if (email && (email.length > 100 || !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email)))
        return res.status(400).json({ error: 'Enter a valid email address' });
    }
    await pool.execute('UPDATE login SET username = ? WHERE login_id = ?', [
      username,
      req.user.login_id,
    ]);
    if (profile) {
      // An empty box keeps what is already stored
      await pool.execute(
        'UPDATE `user` SET full_name = ?, phone = ?, email = ? WHERE login_id = ?',
        [name, phone || profile.phone, email || profile.email, req.user.login_id]
      );
    }
    res.json({ message: 'Saved' });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'Username already taken' });
    fail(res, e);
  }
});

// ---------- Notifications ----------
// A missing table only leaves out its own kind of notification
async function rowsOf(sql) {
  try {
    const [rows] = await pool.query(sql);
    return rows;
  } catch (e) {
    console.error(e.message);
    return [];
  }
}

router.get('/notifications', async (req, res) => {
  try {
    const pending = await rowsOf(
      `SELECT username, role, created_at FROM login
       WHERE account_status = 'Pending' ORDER BY created_at DESC LIMIT 50`
    );
    const issues = await rowsOf(
      `SELECT i.subject, i.created_at, c.worker_name
       FROM hb_issue i LEFT JOIN collector c ON c.login_id = i.collector_login_id
       WHERE i.status = 'Open' ORDER BY i.id DESC LIMIT 50`
    );
    const reports = await rowsOf(
      `SELECT type, location, created_at FROM hb_violation
       WHERE status IS NULL OR status NOT IN ('Under Review', 'Resolved', 'Rejected')
       ORDER BY id DESC LIMIT 50`
    );

    res.json([
      ...pending.map((p) => ({
        kind: 'approval',
        title: 'Registration waiting for approval',
        detail: `${p.username} (${p.role === 'Institution' ? 'Commercial user' : p.role})`,
        created_at: p.created_at,
      })),
      ...issues.map((i) => ({
        kind: 'issue',
        title: 'Open collector issue',
        detail: `${i.subject} - ${i.worker_name || 'Collector'}`,
        created_at: i.created_at,
      })),
      ...reports.map((r) => ({
        kind: 'violation',
        title: 'New violation report',
        detail: `${r.type} - ${r.location}`,
        created_at: r.created_at,
      })),
    ]);
  } catch (e) {
    fail(res, e);
  }
});

module.exports = { router, registrationGate, loginGuard };