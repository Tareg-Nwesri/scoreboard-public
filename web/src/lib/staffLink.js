// Opening /r/<secret> or /op/<secret>: trade the secret for a session cookie, remember which
// staff member this tab is, and take the secret out of the address bar.
import { post } from './api.js';

export async function openStaffLink(secret, base) {
  if (secret) {
    const res = await post('/auth/link', { secret });
    sessionStorage.setItem('sb.staffId', String(res.staff.id));
    sessionStorage.setItem('sb.staff', JSON.stringify(res));
    history.replaceState(null, '', base);
    return res;
  }
  const saved = sessionStorage.getItem('sb.staff');
  if (!saved) return null;
  return JSON.parse(saved);
}
