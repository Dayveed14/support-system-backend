// Creates (or resets the password of) the platform owner account.
// Usage: npm run create-super-admin -- "Your Name" you@example.com "a-strong-password"
import bcrypt from 'bcryptjs';
import pool from '../src/config/database.js';
import { env } from '../src/config/env.js';
import * as userModel from '../src/models/user.model.js';
import { EMAIL_RE } from '../src/utils/validate.js';

const [name, rawEmail, password] = process.argv.slice(2);
const email = (rawEmail || '').trim().toLowerCase();
if (!name || !EMAIL_RE.test(email) || !password || password.length < 12 || password.length > 72) {
  console.error('Usage: npm run create-super-admin -- "Full Name" email@example.com "password (12-72 characters)"');
  process.exit(1);
}

try {
  const hash = await bcrypt.hash(password, env.bcryptSaltRounds);
  const existing = await userModel.findByEmailForLogin(email);
  if (existing && existing.role !== 'super_admin') {
    console.error('That email already belongs to an organization user. Use a different email for the platform owner.');
    process.exit(1);
  }
  if (existing) {
    await pool.execute("UPDATE users SET password_hash = ?, name = ?, is_active = 1 WHERE id = ? AND role = 'super_admin'", [hash, name, existing.id]);
    console.log(`Updated platform admin ${email}.`);
  } else {
    await userModel.createSuperAdmin({ name, email, passwordHash: hash });
    console.log(`Created platform admin ${email}.`);
  }
} finally {
  await pool.end();
}
