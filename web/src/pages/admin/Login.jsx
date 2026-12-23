import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { post } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';

export default function Login() {
  const { t, lang, setLang } = useI18n();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const next = params.get('next') === '/admin/dock' ? '/admin/dock' : '/admin';
  const [form, setForm] = useState({ username: '', password: '' });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await post('/auth/login', form);
      nav(next, { replace: true });
    } catch (ex) {
      setErr(t(`errors.${ex.code}`));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ minBlockSize: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <form onSubmit={submit} className="card stack" style={{ inlineSize: '100%', maxInlineSize: 380, padding: 24 }}>
        <div style={{ display: 'flex', blockSize: 8 }}><div style={{ flex: 1, background: 'var(--red)' }} /><div style={{ flex: 1, background: 'var(--blue)' }} /></div>
        <h1 className="h" style={{ margin: '8px 0 0', fontSize: 26 }}>{t('login.title')}</h1>
        <label className="lbl">{t('login.username')}<input className="in" autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required /></label>
        <label className="lbl">{t('login.password')}<input className="in" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></label>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn" disabled={busy}>{t('login.submit')}</button>
        <button type="button" className="btn-ghost btn-sm" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} lang={lang === 'ar' ? 'en' : 'ar'}>{t('app.switchLang')}</button>
      </form>
    </div>
  );
}
