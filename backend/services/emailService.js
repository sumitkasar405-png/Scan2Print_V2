const nodemailer = require('nodemailer');

function getTransport() {
  if (!process.env.SMTP_HOST) return null;
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}

async function sendPasswordReset({ to, name, resetUrl }) {
  const transport = getTransport();
  if (!transport) return false;
  await transport.sendMail({
    from: process.env.MAIL_FROM || 'Scan2Print <no-reply@scan2print.local>', to,
    subject: 'Reset your Scan2Print password',
    text: `Hello ${name}, reset your Scan2Print password using this link: ${resetUrl}. It expires in 30 minutes.`,
  });
  return true;
}

module.exports = { sendPasswordReset };
