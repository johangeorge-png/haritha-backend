const pool = require('./db');

const CONTACTS = `
  SELECT l.login_id,
         COALESCE(u.email, cu.email, lb.email) AS email,
         COALESCE(u.phone, cu.phone, c.phone, lb.phone) AS phone
  FROM login l
  LEFT JOIN \`user\` u ON u.login_id = l.login_id
  LEFT JOIN commercial_user cu ON cu.login_id = l.login_id
  LEFT JOIN collector c ON c.login_id = l.login_id
  LEFT JOIN local_body lb ON lb.login_id = l.login_id`;

// The last 10 digits of a phone number, or '' if the text is not a phone number
function phoneDigits(text) {
  if (!/^\+?[\d\s-]+$/.test(text)) return '';
  const digits = text.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

// Finds an account by User ID first, then by email or phone number
async function findAccount(id) {
  let [rows] = await pool.execute(`${CONTACTS} WHERE l.username = ?`, [id]);
  if (rows.length === 0 && id.includes('@')) {
    [rows] = await pool.execute(
      `${CONTACTS} WHERE COALESCE(u.email, cu.email, lb.email) = ?`,
      [id]
    );
  } else if (rows.length === 0 && phoneDigits(id)) {
    [rows] = await pool.execute(
      `${CONTACTS} WHERE RIGHT(REPLACE(REPLACE(
         COALESCE(u.phone, cu.phone, c.phone, lb.phone), ' ', ''), '-', ''), 10) = ?`,
      [phoneDigits(id)]
    );
  }
  if (rows.length > 1) {
    console.log('More than one account has this email or phone. Use the User ID');
    return null;
  }
  return rows[0] || null;
}

module.exports = { findAccount, phoneDigits };