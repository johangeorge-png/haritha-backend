const nodemailer = require('nodemailer');
 
const transport = process.env.SMTP_USER
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    })
  : null;
 
async function sendResetCode(to, code) {
  if (!transport) {
    // For testing on your own PC only
    if (process.env.RESET_CODE_TO_CONSOLE === 'true') {
      console.log(`Password reset code for ${to}: ${code}`);
      return;
    }
    throw new Error('Email is not set up: add SMTP_USER and SMTP_PASS to .env');
  }
  await transport.sendMail({
    from: `"Haritha Bin" <${process.env.SMTP_USER}>`,
    to,
    subject: 'Your Haritha Bin password reset code',
    text: `Your password reset code is ${code}. It expires in 15 minutes.\n\n` +
      'If you did not ask for this, ignore this email. Your password has not changed.',
  });
}
 
module.exports = { sendResetCode };
 