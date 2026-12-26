const router = require('express').Router();
const bcrypt = require('bcrypt');
const pool = require('../db');
 
// The logged-in Local Body's own profile
router.get('/profile', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT lb.lid, lb.body_name, lb.body_type, lb.district,
              lb.office_address, lb.phone, lb.email, l.username
       FROM local_body lb
       JOIN login l ON l.login_id = lb.login_id
       WHERE lb.login_id = ?`,
      [req.user.login_id]
    );
    if (!rows[0])
      return res.status(404).json({ error: 'Local body profile not found' });
    res.json(rows[0]);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});
 
// ---------- Collectors (each Local Body manages only its own) ----------

// The lid of the logged-in Local Body
async function getLid(loginId) {
  const [rows] = await pool.execute(
    'SELECT lid FROM local_body WHERE login_id = ?',
    [loginId]
  );
  return rows[0] ? rows[0].lid : null;
}

// Runs a handler with req.lid set, and handles unexpected errors
const withLid = (handler) => async (req, res) => {
  try {
    req.lid = await getLid(req.user.login_id);
    if (req.lid === null)
      return res.status(404).json({ error: 'Local body profile not found' });
    await handler(req, res);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'Username already taken' });
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
};

// Add a collector
router.post('/collectors', withLid(async (req, res) => {
  const { username, password, worker_name, phone } = req.body;

  if (!username || !password || !worker_name || !phone)
    return res.status(400).json({ error: 'Please fill all required fields' });
  if (password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const hash = await bcrypt.hash(password, 10);
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [login] = await conn.execute(
      `INSERT INTO login (username, password_hash, role, account_status)
       VALUES (?, ?, 'Collector', 'Active')`,
      [username.trim(), hash]
    );
    await conn.execute(
      'INSERT INTO collector (login_id, lid, worker_name, phone) VALUES (?, ?, ?, ?)',
      [login.insertId, req.lid, worker_name.trim(), phone]
    );
    await conn.commit();
    res.status(201).json({ message: 'Collector account created', login_id: login.insertId });
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}));

// List my collectors
router.get('/collectors', withLid(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT l.login_id, l.username, l.account_status, l.created_at,
            c.worker_name, c.phone
     FROM collector c
     JOIN login l ON l.login_id = c.login_id
     WHERE c.lid = ?
     ORDER BY c.worker_name`,
    [req.lid]
  );
  res.json(rows);
}));

// Edit a collector's name and phone
router.put('/collectors/:loginId', withLid(async (req, res) => {
  const { worker_name, phone } = req.body;
  if (!worker_name || !phone)
    return res.status(400).json({ error: 'Enter name and phone' });

  const [result] = await pool.execute(
    'UPDATE collector SET worker_name = ?, phone = ? WHERE login_id = ? AND lid = ?',
    [worker_name.trim(), phone, req.params.loginId, req.lid]
  );
  if (result.affectedRows === 0)
    return res.status(404).json({ error: 'Collector not found' });
  res.json({ message: 'Collector updated' });
}));

// Block or unblock a collector
router.post('/collectors/:loginId/status', withLid(async (req, res) => {
  const { status } = req.body;
  if (!['Active', 'Blocked'].includes(status))
    return res.status(400).json({ error: 'Invalid request' });

  const [result] = await pool.execute(
    `UPDATE login l JOIN collector c ON c.login_id = l.login_id
     SET l.account_status = ?
     WHERE l.login_id = ? AND c.lid = ? AND l.role = 'Collector'`,
    [status, req.params.loginId, req.lid]
  );
  if (result.affectedRows === 0)
    return res.status(404).json({ error: 'Collector not found' });
  res.json({ message: `Collector ${status}` });
}));

// Reset a collector's password
router.post('/collectors/:loginId/password', withLid(async (req, res) => {
  const { new_password } = req.body;
  if (!new_password || new_password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  const hash = await bcrypt.hash(new_password, 10);
  const [result] = await pool.execute(
    `UPDATE login l JOIN collector c ON c.login_id = l.login_id
     SET l.password_hash = ?
     WHERE l.login_id = ? AND c.lid = ? AND l.role = 'Collector'`,
    [hash, req.params.loginId, req.lid]
  );
  if (result.affectedRows === 0)
    return res.status(404).json({ error: 'Collector not found' });
  res.json({ message: 'Password reset' });
}));

module.exports = router;

