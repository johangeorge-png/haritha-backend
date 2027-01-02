const router = require('express').Router();
const pool = require('../db');

// Name / phone / ward from whichever profile table the account belongs to
const PROFILE_JOINS = `
  LEFT JOIN \`user\` u ON u.login_id = l.login_id
  LEFT JOIN commercial_user cu ON cu.login_id = l.login_id
  LEFT JOIN collector c ON c.login_id = l.login_id
  LEFT JOIN local_body lb ON lb.login_id = l.login_id`;

const NAME_EXPR = 'COALESCE(u.full_name, cu.business_name, c.worker_name, lb.body_name)';
const PHONE_EXPR = 'COALESCE(u.phone, cu.phone, c.phone, lb.phone)';

// ---------- Dashboard numbers ----------
router.get('/stats', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT role, account_status, COUNT(*) AS c
       FROM login GROUP BY role, account_status`
    );
    const sum = (fn) => rows.filter(fn).reduce((s, r) => s + Number(r.c), 0);
    // Ignores capital letters and extra spaces, as MySQL does when listing users
    const same = (a, b) => String(a).trim().toLowerCase() === b.toLowerCase();
    const active = (role) =>
      sum((r) => same(r.role, role) && same(r.account_status, 'Active'));

    res.json({
      households: active('Citizen'),
      commercial: active('Institution'),
      collectors: active('Collector'),
      localBodies: active('Local Body'),
      totalUsers: sum((r) => !same(r.role, 'Admin') && same(r.account_status, 'Active')),
      pending: sum((r) => same(r.account_status, 'Pending')),
      blocked: sum((r) => same(r.account_status, 'Blocked')),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- The logged-in admin's own details ----------
router.get('/profile', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT l.login_id, l.username, u.full_name AS name
       FROM login l
       LEFT JOIN \`user\` u ON u.login_id = l.login_id
       WHERE l.login_id = ?`,
      [req.user.login_id]
    );
    res.json(rows[0] || {});
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- Pending registrations ----------
router.get('/pending', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT l.login_id, l.username, l.role, l.created_at,
              ${NAME_EXPR} AS full_name,
              ${PHONE_EXPR} AS phone,
              COALESCE(u.ward_no, cu.ward_no) AS ward_no
       FROM login l ${PROFILE_JOINS}
       WHERE l.account_status = 'Pending'
       ORDER BY l.created_at DESC`
    );
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Approve or reject a pending account
router.post('/status', async (req, res) => {
  const { login_id, status } = req.body;
  if (!login_id || !['Active', 'Rejected'].includes(status))
    return res.status(400).json({ error: 'Invalid request' });

  try {
    const [result] = await pool.execute(
      `UPDATE login SET account_status = ?
       WHERE login_id = ? AND account_status = 'Pending'`,
      [status, login_id]
    );
    if (result.affectedRows === 0)
      return res.status(404).json({ error: 'Account not found or already processed' });
    res.json({ message: `Account ${status}` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// ---------- User management ----------
// GET /api/admin/users?role=Citizen&status=Active&q=anil
router.get('/users', async (req, res) => {
  const { role, status, q } = req.query;
  const where = ["l.role <> 'Admin'"];
  const params = [];

  if (role) { where.push('l.role = ?'); params.push(role); }
  if (status) { where.push('l.account_status = ?'); params.push(status); }
  if (q) {
    where.push(`(l.username LIKE ? OR ${NAME_EXPR} LIKE ? OR ${PHONE_EXPR} LIKE ?)`);
    const like = `%${q}%`;
    params.push(like, like, like);
  }

  try {
    const [rows] = await pool.execute(
      `SELECT l.login_id, l.username, l.role, l.account_status, l.created_at,
              ${NAME_EXPR} AS name, ${PHONE_EXPR} AS phone
       FROM login l ${PROFILE_JOINS}
       WHERE ${where.join(' AND ')}
       ORDER BY l.created_at DESC
       LIMIT 200`,
      params
    );
    res.json(rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Block or unblock an account (Admin accounts cannot be blocked)
router.post('/account-status', async (req, res) => {
  const { login_id, status } = req.body;
  if (!login_id || !['Active', 'Blocked'].includes(status))
    return res.status(400).json({ error: 'Invalid request' });

  try {
    const [result] = await pool.execute(
      `UPDATE login SET account_status = ?
       WHERE login_id = ? AND role <> 'Admin'
         AND account_status IN ('Active', 'Blocked')`,
      [status, login_id]
    );
    if (result.affectedRows === 0)
      return res.status(404).json({ error: 'Account not found or cannot be changed' });
    res.json({ message: `Account ${status}` });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// View and edit account details
router.use(require('./admin_edit'));

module.exports = router;