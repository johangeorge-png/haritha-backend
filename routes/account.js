const router = require('express').Router();
const bcrypt = require('bcrypt'); // use 'bcryptjs' if you switched to it
const pool = require('../db');

// POST /api/account/change-password  (any logged-in user)
router.post('/change-password', async (req, res) => {
  const { current_password, new_password } = req.body;

  if (!current_password || !new_password)
    return res.status(400).json({ error: 'Enter your current and new password' });
  if (new_password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });

  try {
    const [rows] = await pool.execute(
      'SELECT password_hash FROM login WHERE login_id = ?',
      [req.user.login_id]
    );
    const user = rows[0];
    if (!user || !(await bcrypt.compare(current_password, user.password_hash)))
      return res.status(400).json({ error: 'Current password is incorrect' });

    const hash = await bcrypt.hash(new_password, 10);
    await pool.execute('UPDATE login SET password_hash = ? WHERE login_id = ?', [
      hash,
      req.user.login_id,
    ]);
    res.json({ message: 'Password changed' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;