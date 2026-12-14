const router = require('express').Router();
const bcrypt = require('bcrypt'); // use 'bcryptjs' if you switched to it
const pool = require('../db');
 
// Admin creates a Local Body account (login + local_body profile).
// The account is Active straight away, because the Admin is the one creating it.
router.post('/local-body', async (req, res) => {
  const { username, password, body_name, body_type, district,
          office_address, phone, email } = req.body;
 
  if (!username || !password || !body_name || !body_type || !district)
    return res.status(400).json({ error: 'Please fill all required fields' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
 
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
 
    const hash = await bcrypt.hash(password, 10);
    const [login] = await conn.execute(
      `INSERT INTO login (username, password_hash, role, account_status)
       VALUES (?, ?, 'Local Body', 'Active')`,
      [username.trim(), hash]
    );
 
    await conn.execute(
      `INSERT INTO local_body
         (login_id, body_name, body_type, district, office_address, phone, email)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [login.insertId, body_name.trim(), body_type, district.trim(),
       office_address || null, phone || null, email || null]
    );
 
    await conn.commit();
    res.status(201).json({ message: 'Local body account created' });
  } catch (e) {
    if (conn) await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'Username already taken' });
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  } finally {
    if (conn) conn.release();
  }
});
 
module.exports = router;
 