const router = require('express').Router();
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
 
module.exports = router;
 