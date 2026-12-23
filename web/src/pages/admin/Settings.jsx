import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { get, put, post } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { Field, Page, ErrorLine } from '../../components/Field.jsx';
import LogoUpload from '../../components/LogoUpload.jsx';

export default function Settings() {
  const { event, reloadEvent, reloadEvents } = useOutletContext();
  const { t } = useI18n();
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [pw, setPw] = useState({ current: '', next: '' });

  useEffect(() => {
    if (event) {
      setForm({
        name: event.name, slug: event.slug, logoPath: event.logoPath, language: event.language, digits: event.digits,
        minutes: event.timerDefaultMs / 60000, showLiveScores: event.showLiveScores, showViewerCount: event.showViewerCount,
        theme: { teamA: event.theme?.teamA ?? '#d7263d', teamB: event.theme?.teamB ?? '#1b6fe0', centre: event.theme?.centre ?? '#111318' },
      });
    }
  }, [event]);
  if (!event || !form) return <p className="muted">{t('app.loading')}</p>;

  const save = async (e) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const { minutes, ...rest } = form;
      await put(`/events/${event.id}`, { ...rest, timerDefaultMs: Math.round(Number(minutes) * 60000) });
      await reloadEvent();
      await reloadEvents();
      setMsg(t('app.saved'));
    } catch (ex) {
      setErr(ex);
    }
  };
  const changePw = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      await post('/auth/password', pw);
      setPw({ current: '', next: '' });
      setMsg(t('app.saved'));
    } catch (ex) {
      setErr(ex);
    }
  };
  const theme = (k, v) => setForm({ ...form, theme: { ...form.theme, [k]: v } });

  return (
    <Page title={t('settings.title')} actions={<a className="btn-ghost" href={`/api/events/${event.id}/results.csv`} style={{ padding: '10px 16px', textDecoration: 'none', border: '1px solid var(--line-2)', background: '#fff', fontWeight: 600 }}>{t('settings.export')}</a>}>
      <OnAir event={event} t={t} />
      <form className="card stack" onSubmit={save} style={{ maxInlineSize: 720 }}>
        <Field label={t('settings.name')}><input className="in" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={120} /></Field>
        <Field label={t('settings.slug')}><input className="in" dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} pattern="[a-z0-9-]{2,40}" required /></Field>
        <Field label={t('settings.logo')}><LogoUpload value={form.logoPath} text="" onChange={(logoPath) => setForm({ ...form, logoPath })} /></Field>
        <div className="row">
          <Field label={t('settings.language')} style={{ flex: '1 1 200px' }}>
            <select className="in" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}><option value="ar">العربية</option><option value="en">English</option></select>
          </Field>
          <Field label={t('settings.digits')} style={{ flex: '1 1 200px' }}>
            <select className="in" value={form.digits} onChange={(e) => setForm({ ...form, digits: e.target.value })}><option value="latin">{t('settings.latin')}</option><option value="arabic">{t('settings.arabic')}</option></select>
          </Field>
          <Field label={t('settings.timer')} style={{ flex: '1 1 200px' }}><input className="in" type="number" step="0.5" min="0.5" max="60" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} required /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={form.showLiveScores} onChange={(e) => setForm({ ...form, showLiveScores: e.target.checked })} />{t('settings.liveScores')}</label>
        <label className="check"><input type="checkbox" checked={form.showViewerCount} onChange={(e) => setForm({ ...form, showViewerCount: e.target.checked })} />{t('settings.viewerCount')}</label>
        <div className="row">
          <span style={{ fontWeight: 600 }}>{t('settings.theme')}</span>
          <Field label={t('settings.teamA')}><input className="in" type="color" value={form.theme.teamA} onChange={(e) => theme('teamA', e.target.value)} style={{ inlineSize: 80, padding: 2 }} /></Field>
          <Field label={t('settings.centre')}><input className="in" type="color" value={form.theme.centre} onChange={(e) => theme('centre', e.target.value)} style={{ inlineSize: 80, padding: 2 }} /></Field>
          <Field label={t('settings.teamB')}><input className="in" type="color" value={form.theme.teamB} onChange={(e) => theme('teamB', e.target.value)} style={{ inlineSize: 80, padding: 2 }} /></Field>
        </div>
        <div className="row"><button className="btn">{t('app.save')}</button>{msg && <span style={{ color: 'var(--ok)', fontWeight: 600 }}>{msg}</span>}</div>
        <ErrorLine error={err} t={t} />
      </form>
      <form className="card stack" onSubmit={changePw} style={{ maxInlineSize: 720 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>{t('settings.password')}</h2>
        <div className="row">
          <Field label={t('settings.current')} style={{ flex: '1 1 220px' }}><input className="in" type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} required /></Field>
          <Field label={t('settings.next')} style={{ flex: '1 1 220px' }}><input className="in" type="password" autoComplete="new-password" minLength={8} value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} required /></Field>
        </div>
        <div><button className="btn">{t('app.save')}</button></div>
      </form>
      <BackupCopy t={t} />
    </Page>
  );
}

// The on-air event: OBS links with "current" and the OBS bridge follow it, so switching events
// needs no URL or config edits.
function OnAir({ event, t }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    get('/settings/on-air').then(setSt).catch(setErr);
  }, [event.id]);
  if (!st) return <ErrorLine error={err} t={t} />;
  const isThis = st.chosen && st.event?.id === event.id;
  const choose = async () => {
    setBusy(true);
    setErr(null);
    try {
      setSt(await put('/settings/on-air', { eventId: event.id }));
    } catch (ex) {
      setErr(ex);
    } finally {
      setBusy(false);
    }
  };
  const base = window.location.origin;
  const links = [['onAirBar', '/overlay/current?layout=bar'], ['onAirFull', '/overlay/current?layout=full'], ['onAirDraw', '/overlay/current/draw'], ['onAirBoard', '/overlay/current/board']];
  return (
    <section className="card stack" style={{ maxInlineSize: 720, borderInlineStart: `6px solid ${isThis ? 'var(--ok)' : 'var(--line-2)'}` }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>{t('settings.onAir')}</h2>
      {isThis ? (
        <div style={{ fontWeight: 700, color: 'var(--ok)' }}>{t('settings.onAirThis')}</div>
      ) : (
        <>
          <div>{st.chosen && st.event ? t('settings.onAirOther', { name: st.event.name }) : t('settings.onAirNone')}</div>
          <div><button type="button" className="btn" disabled={busy} onClick={choose}>{t('settings.onAirMake')}</button></div>
        </>
      )}
      <div className="small muted">{t('settings.onAirHelp')}</div>
      <div className="stack" style={{ gap: 4 }}>
        {links.map(([k, path]) => (
          <div key={k} className="small">{t(`settings.${k}`)}: <code dir="ltr" style={{ userSelect: 'all' }}>{base + path}</code></div>
        ))}
      </div>
      <ErrorLine error={err} t={t} />
    </section>
  );
}

// Status of the backup copy to the home server (set up in .env: BACKUP_DB_URL).
function BackupCopy({ t }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const load = () => get('/backup-copy').then(setSt).catch(() => {});
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, []);
  if (!st) return null;
  const when = (ms) => (ms ? new Date(ms).toLocaleString() : '—');
  const failing = st.lastErrorAt && (!st.lastOkAt || st.lastErrorAt > st.lastOkAt);
  const run = async () => {
    setBusy(true);
    try {
      setSt(await post('/backup-copy/run'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card stack" style={{ maxInlineSize: 720 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>{t('settings.backupCopy')}</h2>
      {!st.enabled ? <div className="small muted">{t('settings.backupOff')}</div> : (
        <>
          <div className="small">{t('settings.backupLast')}: <b dir="ltr">{when(st.lastOkAt)}</b>{st.lastOkAt ? ` · ${t('settings.backupRows', { n: st.rows })}` : ''}</div>
          {failing && <div className="err">{t('settings.backupFailing')} <span dir="ltr">({st.lastError})</span></div>}
          <div><button type="button" className="btn-ghost" disabled={busy} onClick={run}>{t('settings.backupNow')}</button></div>
        </>
      )}
    </section>
  );
}
