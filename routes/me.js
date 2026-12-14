const router = require('express').Router();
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

module.exports = router;