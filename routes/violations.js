// Violation reports: anyone can submit, the Local Body reviews them
const express = require('express');
const crypto = require('crypto');
const pool = require('../db');

const fail = (res, e) => {
  console.error(e);
  res.status(500).json({ error: 'Server error' });
};

// ---------- Public (no login) ----------
const open = express.Router();

// At most 5 reports per device address every 10 minutes
const recent = new Map();
function limit(req, res, next) {
  const now = Date.now();
  const times = (recent.get(req.ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (times.length >= 15)
    return res.status(429).json({ error: 'Too many reports. Try again later.' });
  times.push(now);
  recent.set(req.ip, times);
  next();
}

// The larger body limit is for the photo
open.post('/', limit, express.json({ limit: '4mb' }), async (req, res) => {
  const body = req.body || {};
  const text = (k) => String(body[k] || '').trim();
  const [name, phone, type, location, description] =
    ['name', 'phone', 'type', 'location', 'description'].map(text);

  if (!name || !type || !location || !description || !/^\d{10}$/.test(phone))
    return res.status(400).json({ error: 'Please complete all required fields' });
  if (name.length > 100 || type.length > 60 || location.length > 255 || description.length > 1000)
    return res.status(400).json({ error: 'Text is too long' });

  let photo = null;
  if (body.photo) {
    photo = Buffer.from(String(body.photo), 'base64');
    const isJpeg = photo[0] === 0xff && photo[1] === 0xd8;
    const isPng = photo[0] === 0x89 && photo[1] === 0x50;
    if ((!isJpeg && !isPng) || photo.length > 2 * 1024 * 1024)
      return res.status(400).json({ error: 'Use a JPG or PNG photo under 2 MB' });
  }

  const code = crypto.randomBytes(16).toString('hex');
  try {
    const [result] = await pool.execute(
      `INSERT INTO hb_violation
         (tracking_code, reporter_name, phone, type, location, description, photo)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [code, name, phone, type, location, description, photo]
    );
    res.status(201).json({ id: result.insertId, code });
  } catch (e) {
    fail(res, e);
  }
});

// Status of the reports this phone submitted, looked up by their secret codes
open.post('/status', express.json(), async (req, res) => {
  const codes = req.body && req.body.codes;
  if (!Array.isArray(codes) || codes.length > 50 || codes.some((c) => typeof c !== 'string'))
    return res.status(400).json({ error: 'Invalid request' });
  if (codes.length === 0) return res.json([]);

  try {
    const [rows] = await pool.execute(
      `SELECT id, type, status FROM hb_violation
       WHERE tracking_code IN (${codes.map(() => '?').join(',')})
       ORDER BY id DESC`,
      codes
    );
    res.json(rows);
  } catch (e) {
    fail(res, e);
  }
});

// ---------- Local Body ----------
const localbody = express.Router();

localbody.get('/', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      `SELECT id, reporter_name, phone, type, location, description, status,
              created_at, photo IS NOT NULL AS has_photo
       FROM hb_violation ORDER BY id DESC LIMIT 200`
    );
    res.json(rows);
  } catch (e) {
    fail(res, e);
  }
});

localbody.get('/:id/photo', async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT photo FROM hb_violation WHERE id = ?',
      [req.params.id]
    );
    const photo = rows[0] && rows[0].photo;
    if (!photo) return res.status(404).json({ error: 'No photo' });
    res.type(photo[0] === 0x89 ? 'image/png' : 'image/jpeg').send(photo);
  } catch (e) {
    fail(res, e);
  }
});

localbody.post('/:id/status', async (req, res) => {
  const { status } = req.body;
  if (!['Under Review', 'Resolved', 'Rejected'].includes(status))
    return res.status(400).json({ error: 'Invalid request' });

  try {
    const [result] = await pool.execute(
      'UPDATE hb_violation SET status = ? WHERE id = ?',
      [status, req.params.id]
    );
    if (result.affectedRows === 0)
      return res.status(404).json({ error: 'Report not found' });
    res.json({ message: `Marked ${status}` });
  } catch (e) {
    fail(res, e);
  }
});

module.exports = { open, localbody };
