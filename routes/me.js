const router = require('express').Router();
const bcrypt = require('bcrypt');
const pool = require('../db');

router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT login_id, role, account_status FROM login WHERE login_id = ?',
      [req.user.login_id]
    );
    const u = rows[0];
    if (!u) return res.status(401).json({ error: 'Account not found' });
    if (u.account_status !== 'Active')
      return res.status(403).json({ error: `Account is ${u.account_status}` });
    res.json({ login_id: u.login_id, role: u.role });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Household user's own profile ----------

const fail = (res, e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error' });
};

// The logged-in household, or null if this is not an active household account
async function household(loginId) {
  const [rows] = await pool.execute(
    `SELECT l.login_id, l.username, l.password_hash, u.full_name, u.house_number,
            u.address, u.ward_no, u.pin, u.phone, u.email
     FROM login l JOIN \`user\` u ON u.login_id = l.login_id
     WHERE l.login_id = ? AND l.role = 'Citizen' AND l.account_status = 'Active'`,
    [loginId]
  );
  return rows[0] || null;
}

const NOT_ALLOWED = { error: 'Only active household users can do this' };

router.get('/household', async (req, res) => {
  try {
    const me = await household(req.user.login_id);
    if (!me) return res.status(403).json(NOT_ALLOWED);
    const { password_hash, ...details } = me;
    res.json(details);
  } catch (e) {
    fail(res, e);
  }
});

// Update my details. The ward cannot be changed here.
router.put('/household', async (req, res) => {
  const body = req.body || {};
  const text = (key) => String(body[key] ?? '').trim();
  const name = text('full_name');
  const house = text('house_number');
  const address = text('address');
  const pin = text('pin');
  const email = text('email').toLowerCase();
  const phone = text('phone').replace(/[\s-]/g, '');
  const bad = (error) => res.status(400).json({ error });

  if (!name || !address) return bad('Enter your name and address');
  if (name.length > 100 || house.length > 30 || address.length > 255 || email.length > 100)
    return bad('Text is too long');
  if (pin && !/^\d{6}$/.test(pin)) return bad('PIN code must be 6 digits');

  try {
    const me = await household(req.user.login_id);
    if (!me) return res.status(403).json(NOT_ALLOWED);

    const phoneChanged = phone !== String(me.phone || '').replace(/[\s-]/g, '');
    const emailChanged = email !== String(me.email || '').trim().toLowerCase();
    if (phoneChanged && !/^(\+91)?[6-9]\d{9}$/.test(phone))
      return bad('Enter a valid 10-digit mobile number');
    if (emailChanged && email && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email))
      return bad('Enter a valid email address');

    // Phone and email can log in and reset the password, so confirm the owner
    if (phoneChanged || emailChanged) {
      const password = String(body.password || '');
      if (!password || !(await bcrypt.compare(password, me.password_hash)))
        return bad('Enter your current password to change phone or email');
    }

    const id = me.login_id;
    if (phoneChanged) {
      const clean = "RIGHT(REPLACE(REPLACE(phone, ' ', ''), '-', ''), 10)";
      const last10 = phone.slice(-10);
      const [same] = await pool.execute(
        `SELECT login_id FROM \`user\` WHERE ${clean} = ? AND login_id <> ?
         UNION SELECT login_id FROM commercial_user WHERE ${clean} = ? AND login_id <> ?
         UNION SELECT login_id FROM collector WHERE ${clean} = ? AND login_id <> ?
         UNION SELECT login_id FROM local_body WHERE ${clean} = ? AND login_id <> ?`,
        [last10, id, last10, id, last10, id, last10, id]
      );
      if (same.length) return bad('Phone number already registered');
    }
    if (emailChanged && email) {
      const [same] = await pool.execute(
        `SELECT login_id FROM \`user\` WHERE email = ? AND login_id <> ?
         UNION SELECT login_id FROM commercial_user WHERE email = ? AND login_id <> ?
         UNION SELECT login_id FROM local_body WHERE email = ? AND login_id <> ?`,
        [email, id, email, id, email, id]
      );
      if (same.length) return bad('Email already registered');
    }

    await pool.execute(
      `UPDATE \`user\` SET full_name = ?, house_number = ?, address = ?, pin = ?,
         phone = ?, email = ? WHERE login_id = ?`,
      [name, house || null, address, pin || null, phone, email || null, id]
    );
    res.json({ message: 'Profile saved' });
  } catch (e) {
    fail(res, e);
  }
});

// My collection days and the waste recorded for my house
router.get('/history', async (req, res) => {
  try {
    const me = await household(req.user.login_id);
    if (!me) return res.status(403).json(NOT_ALLOWED);
    const [collections] = await pool.execute(
      `SELECT DATE_FORMAT(collect_date, '%d/%m/%Y') AS date, status
       FROM hb_collection WHERE household_login_id = ?
       ORDER BY collect_date DESC LIMIT 60`,
      [me.login_id]
    );
    const [waste] = await pool.execute(
      `SELECT DATE_FORMAT(created_at, '%d/%m/%Y') AS date, wet_kg, dry_kg, ewaste_kg
       FROM hb_waste WHERE household_login_id = ?
       ORDER BY id DESC LIMIT 60`,
      [me.login_id]
    );
    res.json({ collections, waste });
  } catch (e) {
    fail(res, e);
  }
});

module.exports = router;