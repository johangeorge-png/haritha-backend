const router = require('express').Router();
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { rateLimit } = require('express-rate-limit');
const pool = require('../db');
const { sendResetCode } = require('../mailer');
const { findAccount, phoneDigits } = require('../find_account');
 
router.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again later' },
}));
 
const SENT_MESSAGE = 'If the account exists, a reset code has been sent';
const BAD_CODE = 'Invalid or expired code';
 
// No SMS service yet, so a phone code is only printed in this window
function showPhoneCode(phone, code) {
  if (process.env.RESET_CODE_TO_CONSOLE === 'true')
    console.log(`Password reset code for phone ${phone}: ${code}`);
  else console.log('Password reset: SMS is not set up, so no code was sent');
}
 
async function createAndSend(id) {
  const account = await findAccount(id);
  if (!account) return;
  const byPhone = Boolean(account.phone) && (phoneDigits(id) !== '' || !account.email);
  if (!byPhone && !account.email) return;
 
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const hash = await bcrypt.hash(code, 10);
 
  // At most one code a minute and 5 a day for each account.
  // MySQL applies these assignments in order, so sent_at is changed last.
  const allowed = `(sent_at <= NOW() - INTERVAL 60 SECOND AND
    (sent_count < 5 OR window_start <= NOW() - INTERVAL 1 DAY))`;
  await pool.execute(
    `INSERT IGNORE INTO hb_password_reset
       (login_id, code_hash, expires_at, sent_at, window_start, sent_count)
     VALUES (?, NULL, NOW(), NOW() - INTERVAL 2 MINUTE, NOW(), 0)`,
    [account.login_id]
  );
  const [result] = await pool.execute(
    `UPDATE hb_password_reset SET
       code_hash = ?,
       expires_at = NOW() + INTERVAL 15 MINUTE,
       attempts = 0,
       sent_count = IF(window_start <= NOW() - INTERVAL 1 DAY, 1, sent_count + 1),
       window_start = IF(window_start <= NOW() - INTERVAL 1 DAY, NOW(), window_start),
       sent_at = NOW()
     WHERE login_id = ? AND ${allowed}`,
    [hash, account.login_id]
  );
  if (result.affectedRows !== 1) return;
  if (byPhone) showPhoneCode(account.phone, code);
  else await sendResetCode(account.email, code);
}
 
// POST /api/password/forgot  { username }
router.post('/forgot', (req, res) => {
  const { username } = req.body || {};
  if (typeof username !== 'string' || !username.trim())
    return res.status(400).json({ error: 'Enter your User ID, email or phone number' });
 
  // Answer first, so the reply and its timing do not reveal which accounts exist
  res.json({ message: SENT_MESSAGE });
  createAndSend(username.trim()).catch((e) => console.error(e));
});
 
// POST /api/password/reset  { username, code, new_password }
router.post('/reset', async (req, res) => {
  const { username, code, new_password } = req.body || {};
  if (![username, code, new_password].every((v) => typeof v === 'string' && v))
    return res.status(400).json({ error: 'Enter the code and a new password' });
  if (new_password.length < 6)
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
 
  try {
    const account = await findAccount(username.trim());
    if (!account) return res.status(400).json({ error: BAD_CODE });
    const loginId = account.login_id;
 
    // Count the attempt before checking the code (5 tries for each code)
    const [counted] = await pool.execute(
      `UPDATE hb_password_reset SET attempts = attempts + 1
       WHERE login_id = ? AND code_hash IS NOT NULL
         AND expires_at > NOW() AND attempts < 5`,
      [loginId]
    );
    if (counted.affectedRows === 0) return res.status(400).json({ error: BAD_CODE });
 
    const [rows] = await pool.execute(
      'SELECT code_hash FROM hb_password_reset WHERE login_id = ?',
      [loginId]
    );
    const codeHash = rows[0] && rows[0].code_hash;
    if (!codeHash || !(await bcrypt.compare(code.trim(), codeHash)))
      return res.status(400).json({ error: BAD_CODE });
 
    const hash = await bcrypt.hash(new_password, 10);
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      // Use up the code, so that it works only once
      const [used] = await conn.execute(
        'UPDATE hb_password_reset SET code_hash = NULL WHERE login_id = ? AND code_hash = ?',
        [loginId, codeHash]
      );
      if (used.affectedRows === 0) {
        await conn.rollback();
        return res.status(400).json({ error: BAD_CODE });
      }
      await conn.execute('UPDATE login SET password_hash = ? WHERE login_id = ?', [
        hash,
        loginId,
      ]);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    res.json({ message: 'Password reset. Please log in' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});
 
module.exports = router;
 