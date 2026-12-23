// Creates the first admin from ADMIN_USERNAME / ADMIN_PASSWORD, once.
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

export async function ensureAdmin(knex, { username, password }) {
  const any = await knex('admin_users').first();
  if (any) return null;
  const pass = password || crypto.randomBytes(9).toString('base64url');
  const t = Date.now();
  await knex('admin_users').insert({ username, password_hash: await bcrypt.hash(pass, 12), locale: 'ar', created_at: t, updated_at: t });
  return password ? { username } : { username, generatedPassword: pass };
}
