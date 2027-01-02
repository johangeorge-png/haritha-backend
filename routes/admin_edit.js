// Admin: view and edit the details of any account
const router = require('express').Router();
const pool = require('../db');

// The profile table of each role
const TABLES = {
  Citizen: 'user',
  Institution: 'commercial_user',
  Collector: 'collector',
  'Local Body': 'local_body',
};

// Choices for columns that the app shows as a drop-down
const OPTIONS = {
  body_type: ['Grama Panchayat', 'Municipality', 'Corporation'],
  business_type: ['Shop', 'Hotel / Restaurant', 'School', 'College', 'Office',
    'Hospital', 'Other'],
};

const PHONE_TABLES = ['user', 'commercial_user', 'collector', 'local_body'];
const EMAIL_TABLES = ['user', 'commercial_user', 'local_body'];

class BadRequest extends Error {}

// The columns of a profile table that may be edited (ids and dates are not)
async function editableColumns(table) {
  const [cols] = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
  return cols.filter(
    (c) =>
      c.Key !== 'PRI' &&
      !['login_id', 'lid'].includes(c.Field) &&
      !/auto_increment|GENERATED/i.test(c.Extra) &&
      !/^(timestamp|datetime)/i.test(c.Type)
  );
}

async function findAccount(loginId) {
  const [rows] = await pool.execute(
    'SELECT login_id, username, role, account_status FROM login WHERE login_id = ?',
    [loginId]
  );
  const account = rows[0];
  return account && TABLES[account.role] ? account : null;
}

async function profileOf(table, loginId) {
  const [rows] = await pool.query(
    `SELECT * FROM \`${table}\` WHERE login_id = ?`,
    [loginId]
  );
  return rows[0] || null;
}

async function wardOfCollector(loginId) {
  const [rows] = await pool.execute(
    'SELECT ward_no FROM hb_collector_ward WHERE collector_login_id = ?',
    [loginId]
  );
  return rows[0] ? rows[0].ward_no : '';
}

const asText = (v) => (v === null || v === undefined ? '' : String(v));

// GET /api/admin/accounts/:loginId
router.get('/accounts/:loginId', async (req, res) => {
  try {
    const account = await findAccount(req.params.loginId);
    if (!account) return res.status(404).json({ error: 'Account not found' });

    const table = TABLES[account.role];
    const profile = await profileOf(table, account.login_id);
    if (!profile) return res.status(404).json({ error: 'Profile not found' });

    const fields = (await editableColumns(table)).map((c) => {
      const choices = /^enum\((.*)\)$/i.exec(c.Type);
      return {
        key: c.Field,
        value: asText(profile[c.Field]),
        required: c.Null === 'NO',
        number: /^(tiny|small|medium|big)?int/i.test(c.Type),
        options: choices
          ? choices[1].split(',').map((o) => o.slice(1, -1))
          : OPTIONS[c.Field] || null,
      };
    });

    if (account.role === 'Collector') {
      fields.push({
        key: 'assigned_ward',
        value: asText(await wardOfCollector(account.login_id)),
        required: false,
        number: false,
        options: null,
      });
    }
    res.json({ ...account, fields });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Is this phone number or email already used by another account?
async function usedByOther(tables, condition, value, loginId) {
  const sql = tables
    .map((t) => `SELECT login_id FROM \`${t}\` WHERE ${condition} AND login_id <> ?`)
    .join(' UNION ');
  const [rows] = await pool.execute(sql, tables.flatMap(() => [value, loginId]));
  return rows.length > 0;
}

// Checks one new value and returns what to save
async function clean(column, text, loginId) {
  const name = column.Field.replace(/_/g, ' ');
  if (text === '') {
    if (column.Null === 'NO') {
      // Text columns may be empty only if the database gives that as default
      if (column.Default === '') return '';
      throw new BadRequest(`Enter the ${name}`);
    }
    return null;
  }

  const size = /^(?:var)?char\((\d+)\)/i.exec(column.Type);
  if (size && text.length > Number(size[1]))
    throw new BadRequest(`The ${name} is too long`);
  if (/^(tiny|small|medium|big)?int/i.test(column.Type) && !/^\d{1,9}$/.test(text))
    throw new BadRequest(`The ${name} must be a number`);
  if (column.Field === 'body_type' && !OPTIONS.body_type.includes(text))
    throw new BadRequest('Choose a valid body type');

  if (column.Field === 'phone') {
    const phone = text.replace(/[\s-]/g, '');
    if (!/^\+?\d{10,13}$/.test(phone))
      throw new BadRequest('Enter a valid phone number');
    const digits = "RIGHT(REPLACE(REPLACE(phone, ' ', ''), '-', ''), 10) = ?";
    if (await usedByOther(PHONE_TABLES, digits, phone.slice(-10), loginId))
      throw new BadRequest('Phone number already registered');
    return phone;
  }
  if (column.Field === 'email') {
    if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(text))
      throw new BadRequest('Enter a valid email address');
    if (await usedByOther(EMAIL_TABLES, 'email = ?', text, loginId))
      throw new BadRequest('Email already registered');
  }
  return text;
}

// PUT /api/admin/accounts/:loginId  { username, fields: { phone: '...', ... } }
router.put('/accounts/:loginId', async (req, res) => {
  const { username, fields } = req.body || {};
  if (typeof username !== 'string' || !username.trim() ||
      !fields || typeof fields !== 'object')
    return res.status(400).json({ error: 'Invalid request' });

  let conn;
  try {
    const account = await findAccount(req.params.loginId);
    if (!account) return res.status(404).json({ error: 'Account not found' });
    const loginId = account.login_id;
    const table = TABLES[account.role];
    const profile = await profileOf(table, loginId);
    if (!profile) return res.status(404).json({ error: 'Profile not found' });

    // Only changed values are checked and saved, so that an old mistake in one
    // field does not stop the admin from correcting another
    const changes = [];
    for (const column of await editableColumns(table)) {
      if (!Object.hasOwn(fields, column.Field)) continue;
      const text = asText(fields[column.Field]).trim();
      if (text === asText(profile[column.Field]).trim()) continue;
      changes.push([column.Field, await clean(column, text, loginId)]);
    }

    const ward = account.role === 'Collector'
      ? asText(fields.assigned_ward).trim()
      : '';
    if (ward.length > 20) throw new BadRequest('The ward is too long');

    conn = await pool.getConnection();
    await conn.beginTransaction();
    await conn.execute('UPDATE login SET username = ? WHERE login_id = ?', [
      username.trim(),
      loginId,
    ]);
    if (changes.length) {
      // Column names come from the database itself, never from the request
      const set = changes.map(([key]) => `\`${key}\` = ?`).join(', ');
      await conn.execute(`UPDATE \`${table}\` SET ${set} WHERE login_id = ?`, [
        ...changes.map(([, value]) => value),
        loginId,
      ]);
    }
    if (ward) {
      await conn.execute(
        `INSERT INTO hb_collector_ward (collector_login_id, ward_no) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE ward_no = ?`,
        [loginId, ward, ward]
      );
    }
    await conn.commit();
    res.json({ message: 'Details saved' });
  } catch (e) {
    if (conn) await conn.rollback();
    if (e instanceof BadRequest)
      return res.status(400).json({ error: e.message });
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ error: 'Username already taken' });
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  } finally {
    if (conn) conn.release();
  }
});

module.exports = router;