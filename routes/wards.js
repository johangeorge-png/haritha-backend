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
      // Today's status of each household
      const [today] = await pool.execute(
        `SELECT s.household_login_id, s.status
         FROM hb_collection s
         WHERE s.collect_date = CURDATE()`
      );
      const byId = new Map(today.map((r) => [r.household_login_id, r.status]));
      households = households.map((h) => ({
        ...h,
        status: byId.get(h.login_id) || 'Pending',
      }));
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

// True if this household is approved and in the collector's ward
async function inMyWard(collectorId, householdId) {
  const ward = await wardOf(collectorId);
  if (ward === null) return false;
  const [rows] = await pool.execute(
    `SELECT l.login_id FROM \`user\` u
     JOIN login l ON l.login_id = u.login_id
     WHERE l.login_id = ? AND l.role = 'Citizen'
       AND l.account_status = 'Active' AND TRIM(u.ward_no) = ?`,
    [householdId, ward]
  );
  return rows.length > 0;
}

// Mark today's status of a household
collector.post('/status', async (req, res) => {
  const { household_id, status } = req.body;
  if (!Number.isInteger(household_id) ||
      !['Completed', 'Missed', 'Absent', 'Pending'].includes(status))
    return res.status(400).json({ error: 'Invalid request' });

  try {
    if (!(await inMyWard(req.user.login_id, household_id)))
      return res.status(404).json({ error: 'Household not in your ward' });

    await pool.execute(
      `INSERT INTO hb_collection
         (household_login_id, collect_date, status, collector_login_id)
       VALUES (?, CURDATE(), ?, ?)
       ON DUPLICATE KEY UPDATE status = ?, collector_login_id = ?`,
      [household_id, status, req.user.login_id, status, req.user.login_id]
    );
    res.json({ message: 'Status saved' });
  } catch (e) {
    fail(res, e);
  }
});

// Waste I have recorded, newest first
collector.get('/waste', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT w.wet_kg, w.dry_kg, w.ewaste_kg, w.created_at, u.full_name
       FROM hb_waste w
       LEFT JOIN \`user\` u ON u.login_id = w.household_login_id
       WHERE w.collector_login_id = ?
       ORDER BY w.id DESC LIMIT 500`,
      [req.user.login_id]
    );
    res.json(rows);
  } catch (e) {
    fail(res, e);
  }
});

collector.post('/waste', async (req, res) => {
  const { household_id } = req.body;
  const kg = [req.body.wet, req.body.dry, req.body.ewaste];
  if (!Number.isInteger(household_id) ||
      kg.some((n) => typeof n !== 'number' || n < 0 || n > 10000) ||
      kg[0] + kg[1] + kg[2] <= 0)
    return res.status(400).json({ error: 'Enter valid weights' });

  try {
    if (!(await inMyWard(req.user.login_id, household_id)))
      return res.status(404).json({ error: 'Household not in your ward' });

    await pool.execute(
      `INSERT INTO hb_waste
         (collector_login_id, household_login_id, wet_kg, dry_kg, ewaste_kg)
       VALUES (?, ?, ?, ?, ?)`,
      [req.user.login_id, household_id, ...kg]
    );
    res.status(201).json({ message: 'Waste recorded' });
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
