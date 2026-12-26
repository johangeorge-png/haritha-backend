// Problems reported by collectors, handled by their Local Body
const express = require('express');
const pool = require('../db');

const fail = (res, e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error' });
};

// ---------- Collector: report and view own issues ----------
const collector = express.Router();

collector.get('/', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT id, subject, household, description, status, created_at
       FROM hb_issue WHERE collector_login_id = ?
       ORDER BY id DESC LIMIT 200`,
      [req.user.login_id]
    );
    res.json(rows);
  } catch (e) {
    fail(res, e);
  }
});

collector.post('/', async (req, res) => {
  const subject = String(req.body.subject || '').trim();
  const household = String(req.body.household || '').trim() || 'General';
  const description = String(req.body.description || '').trim();

  if (!subject || !description)
    return res.status(400).json({ error: 'Choose a type and describe the issue' });
  if (subject.length > 100 || household.length > 100 || description.length > 1000)
    return res.status(400).json({ error: 'Text is too long' });

  try {
    await pool.execute(
      `INSERT INTO hb_issue (collector_login_id, subject, household, description)
       VALUES (?, ?, ?, ?)`,
      [req.user.login_id, subject, household, description]
    );
    res.status(201).json({ message: 'Issue reported' });
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Local Body: issues from its own collectors ----------
const localbody = express.Router();

const OWN = `
  JOIN collector c ON c.login_id = i.collector_login_id
  JOIN local_body lb ON lb.lid = c.lid AND lb.login_id = ?`;

localbody.get('/', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT i.id, i.subject, i.household, i.description, i.status,
              i.created_at, c.worker_name, c.phone
       FROM hb_issue i ${OWN}
       ORDER BY i.id DESC LIMIT 200`,
      [req.user.login_id]
    );
    res.json(rows);
  } catch (e) {
    fail(res, e);
  }
});

localbody.post('/:id/status', async (req, res) => {
  const { status } = req.body;
  if (!['Open', 'In Progress', 'Resolved'].includes(status))
    return res.status(400).json({ error: 'Invalid request' });

  try {
    const [result] = await pool.execute(
      `UPDATE hb_issue i ${OWN} SET i.status = ? WHERE i.id = ?`,
      [req.user.login_id, status, req.params.id]
    );
    if (result.affectedRows === 0)
      return res.status(404).json({ error: 'Issue not found' });
    res.json({ message: `Marked ${status}` });
  } catch (e) {
    fail(res, e);
  }
});

module.exports = { collector, localbody };
