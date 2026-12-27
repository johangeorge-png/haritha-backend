// Collector wards: set by the Local Body, used by the Collector
const express = require('express');
const pool = require('../db');

const fail = (res, e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error' });
};

// ---------- Collector ----------
const collector = express.Router();

async function wardOf(loginId) {
  const [rows] = await pool.execute(
    'SELECT ward_no FROM hb_collector_ward WHERE collector_login_id = ?',
    [loginId]
  );
  return rows[0] ? rows[0].ward_no : null;
}

// My name and ward, and the approved households in that ward
collector.get('/households', async (req, res) => {
  try {
    const [me] = await pool.execute(
      'SELECT worker_name FROM collector WHERE login_id = ?',
      [req.user.login_id]
    );
    const ward = await wardOf(req.user.login_id);
    let households = [];
    if (ward !== null) {
      [households] = await pool.execute(
        `SELECT l.login_id, u.full_name, u.house_number, u.address, u.phone
         FROM \`user\` u
         JOIN login l ON l.login_id = u.login_id
         WHERE l.role = 'Citizen' AND l.account_status = 'Active'
           AND TRIM(u.ward_no) = ?
         ORDER BY u.house_number, u.full_name`,
        [ward]
      );
    }
    res.json({
      collector_id: req.user.login_id,
      name: me[0] ? me[0].worker_name : null,
      ward,
      households,
    });
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Local Body: wards of its own collectors ----------
const localbody = express.Router();

const OWN = `
  FROM collector c
  JOIN local_body lb ON lb.lid = c.lid AND lb.login_id = ?`;

localbody.get('/', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT c.login_id, w.ward_no ${OWN}
       JOIN hb_collector_ward w ON w.collector_login_id = c.login_id`,
      [req.user.login_id]
    );
    res.json(rows);
  } catch (e) {
    fail(res, e);
  }
});

localbody.put('/:loginId', async (req, res) => {
  const ward = String(req.body.ward_no || '').trim();
  if (!ward || ward.length > 20)
    return res.status(400).json({ error: 'Enter a ward number' });

  try {
    const [mine] = await pool.execute(
      `SELECT c.login_id ${OWN} WHERE c.login_id = ?`,
      [req.user.login_id, req.params.loginId]
    );
    if (!mine[0]) return res.status(404).json({ error: 'Collector not found' });

    await pool.execute(
      `INSERT INTO hb_collector_ward (collector_login_id, ward_no) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE ward_no = ?`,
      [mine[0].login_id, ward, ward]
    );
    res.json({ message: 'Ward assigned' });
  } catch (e) {
    fail(res, e);
  }
});

module.exports = { collector, localbody };
