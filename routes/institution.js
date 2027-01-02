// Registration of commercial users: shops, schools, colleges, offices etc.
const router = require('express').Router();
const bcrypt = require('bcrypt');
const pool = require('../db');

const TYPES = ['Shop', 'Hotel / Restaurant', 'School', 'College', 'Office',
  'Hospital', 'Other'];

// Longest text that each column can hold
const LIMITS = {
  username: 50, business_name: 150, business_type: 100, owner_name: 100,
  building_no: 30, address: 1000, pin: 10, email: 100, registration_no: 60,
};

const REQUIRED = ['username', 'business_name', 'business_type', 'owner_name',
  'address', 'ward_no', 'phone'];

router.post('/register', async (req, res) => {
  const body = req.body || {};
  const text = (key) => String(body[key] ?? '').trim();
  const password = typeof body.password === 'string' ? body.password : '';
  const fail = (status, error) => res.status(status).json({ error });

  if (!password || REQUIRED.some((key) => !text(key)))
    return fail(400, 'Please fill all required fields');
  if (password.length < 6)
    return fail(400, 'Password must be at least 6 characters');
  const long = Object.keys(LIMITS).find((key) => text(key).length > LIMITS[key]);
  if (long) return fail(400, `The ${long.replace(/_/g, ' ')} is too long`);
  if (!TYPES.includes(text('business_type')))
    return fail(400, 'Choose a type');
  if (!/^\d{1,9}$/.test(text('ward_no')))
    return fail(400, 'Ward number must be a number');

  // Mobile or landline
  const phone = text('phone').replace(/[\s-]/g, '');
  if (!/^\+?\d{10,13}$/.test(phone))
    return fail(400, 'Enter a valid phone number');
  const email = text('email').toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email))
    return fail(400, 'Enter a valid email address');

  let conn;
  try {
    // Stop a phone number or email from being registered twice
    const last10 = phone.slice(-10);
    const clean = "RIGHT(REPLACE(REPLACE(phone, ' ', ''), '-', ''), 10)";
    const [samePhone] = await pool.execute(
      `SELECT login_id FROM \`user\` WHERE ${clean} = ?
       UNION SELECT login_id FROM commercial_user WHERE ${clean} = ?
       UNION SELECT login_id FROM collector WHERE ${clean} = ?
       UNION SELECT login_id FROM local_body WHERE ${clean} = ?`,
      [last10, last10, last10, last10]
    );
    if (samePhone.length) return fail(409, 'Phone number already registered');

    if (email) {
      const [sameEmail] = await pool.execute(
        `SELECT login_id FROM \`user\` WHERE email = ?
         UNION SELECT login_id FROM commercial_user WHERE email = ?
         UNION SELECT login_id FROM local_body WHERE email = ?`,
        [email, email, email]
      );
      if (sameEmail.length) return fail(409, 'Email already registered');
    }

    const hash = await bcrypt.hash(password, 10);
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const [login] = await conn.execute(
      `INSERT INTO login (username, password_hash, role, account_status)
       VALUES (?, ?, 'Institution', 'Pending')`,
      [text('username'), hash]
    );
    await conn.execute(
      `INSERT INTO commercial_user
       (login_id, business_name, business_type, owner_name, building_no,
        address, ward_no, pin, phone, email, registration_no)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [login.insertId, text('business_name'), text('business_type'),
       text('owner_name'), text('building_no') || null, text('address'),
       Number(text('ward_no')), text('pin') || null, phone, email || null,
       text('registration_no') || null]
    );
    await conn.commit();
    res.status(201).json({ message: 'Registered. Awaiting approval.' });
  } catch (e) {
    if (conn) await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY') return fail(409, 'Username already taken');
    console.error(e);
    fail(500, 'Server error');
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;