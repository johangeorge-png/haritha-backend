const router = require('express').Router();
const bcrypt = require('bcrypt');   // or 'bcryptjs' if you switched
const pool = require('../db');
const jwt = require('jsonwebtoken');
const { findAccount } = require('../find_account');

router.post('/login', async (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password || !role)
    return res.status(400).json({ error: 'Enter username, password and role' });

  try {
    // The login box takes a User ID, email or phone number
    const account = await findAccount(String(username).trim());
    const [rows] = await pool.execute(
      'SELECT login_id, password_hash, role, account_status FROM login WHERE login_id = ?',
      [account ? account.login_id : 0]
    );
    const user = rows[0];

    // same message for "no user" and "wrong password"
    if (!user || !(await bcrypt.compare(password, user.password_hash)))
      return res.status(401).json({ error: 'Invalid username or password' });

    if (user.role !== role)
      return res.status(403).json({ error: `This account is not a ${role}` });

    if (user.account_status !== 'Active')
      return res.status(403).json({ error: `Account is ${user.account_status}` });

   const token = jwt.sign(
  { login_id: user.login_id, role: user.role },
  process.env.JWT_SECRET,
  { expiresIn: '7d' }
);
res.json({ token, login_id: user.login_id, role: user.role });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;