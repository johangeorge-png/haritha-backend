const router = require('express').Router();
const bcrypt = require('bcrypt');
const pool = require('../db');

router.post('/register', async (req, res) => {
  const { username, password, full_name, house_number, address,
          ward_no, pin, phone, email } = req.body;

  if (!username || !password || !full_name || !address || !ward_no || !phone)
    return res.status(400).json({ error: 'Please fill all required fields' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const hash = await bcrypt.hash(password, 10);
    const [loginResult] = await conn.execute(
      `INSERT INTO login (username, password_hash, role, account_status)
       VALUES (?, ?, 'Citizen', 'Pending')`,
      [username, hash]
    );

    await conn.execute(
      `INSERT INTO \`user\`
       (login_id, full_name, house_number, address, ward_no, pin, phone, email)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [loginResult.insertId, full_name, house_number || null, address,
       ward_no, pin || null, phone, email || null]
    );

    await conn.commit();
    res.status(201).json({ message: 'Registered. Awaiting approval.' });
  } catch (e) {
    await conn.rollback();
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'Username already taken' });
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  } finally {
    conn.release();
  }
});

module.exports = router;
