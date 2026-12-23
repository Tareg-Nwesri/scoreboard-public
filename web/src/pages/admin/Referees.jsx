import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { post, put } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { Field, Page, ErrorLine, Split } from '../../components/Field.jsx';

export default function Referees() {
  const { event, reloadEvent, socket } = useOutletContext();
  const { t } = useI18n();
  const [form, setForm] = useState({ name: '', role: 'referee', isHead: false, canRun: false, locale: 'ar' });
  const [shown, setShown] = useState(null); // { id, name, link } shown once
  const [online, setOnline] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => {
    if (!socket) return undefined;
    socket.on('staff:presence', setOnline);
    return () => socket.off('staff:presence', setOnline);
  }, [socket]);
  if (!event) return <p className="muted">{t('app.loading')}</p>;

  const run = async (fn) => {
    setErr(null);
    try {
      await fn();
      await reloadEvent();
    } catch (ex) {
      setErr(ex);
    }
  };
  const add = (e) => {
    e.preventDefault();
    run(async () => {
      const s = await post(`/events/${event.id}/staff`, form);
      setShown({ id: s.id, name: s.name, link: s.link });
      setForm({ ...form, name: '', isHead: false, canRun: false });
    });
  };
  const newLink = (s) => {
    if (!confirm(t('referees.newLinkConfirm'))) return;
    run(async () => {
      const r = await post(`/events/${event.id}/staff/${s.id}/new-link`);
      setShown({ id: s.id, name: s.name, link: r.link });
    });
  };
  const isOnline = (s) => (online ? online.includes(s.id) : s.online);

  const nOnline = event.staff.filter((s) => s.isActive && isOnline(s)).length;
  const main = (
    <>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <h1 className="h" style={{ margin: 0, fontSize: 30 }}>{t('referees.title')}</h1>
        <span className="small muted">{t('referees.connected', { n: nOnline, m: event.staff.filter((s) => s.isActive).length })}</span>
      </div>
      <section className="card scroll-x" style={{ padding: 0 }}>
        <table className="tbl tbl-stack">
          <thead><tr><th>{t('referees.name')}</th><th>{t('referees.role')}</th><th>{t('referees.link')}</th><th>{t('referees.connection')}</th><th /></tr></thead>
          <tbody>
            {event.staff.map((s) => (
              <tr key={s.id} style={{ opacity: s.isActive ? 1 : 0.5, background: shown?.id === s.id ? '#f7f8fa' : undefined }}>
                <td style={{ fontWeight: 700 }}><bdi>{s.name}</bdi></td>
                <td>
                  {s.role === 'operator' ? t('referees.operator') : (
                    <label className="check" style={{ minBlockSize: 0, display: 'inline-flex' }} title={t('referees.head')}>
                      <input type="checkbox" checked={s.isHead} onChange={(e) => run(() => put(`/events/${event.id}/staff/${s.id}`, { isHead: e.target.checked }))} />
                      {s.isHead ? t('referees.head') : t('referees.referee')}
                    </label>
                  )}
                  {s.role === 'referee' && (
                    <label className="check" style={{ minBlockSize: 0, display: 'inline-flex', marginInlineStart: 12 }} title={t('referees.canRunHint')}>
                      <input type="checkbox" checked={!!s.canRun} onChange={(e) => run(() => put(`/events/${event.id}/staff/${s.id}`, { canRun: e.target.checked }))} />
                      {t('referees.canRun')}
                    </label>
                  )}
                </td>
                <td style={{ fontWeight: 700, color: s.isActive ? 'var(--ok)' : 'var(--muted)' }}>{s.isActive ? t('referees.activeLink') : t('referees.stopped')}</td>
                <td style={{ whiteSpace: 'nowrap' }}><span className="dot" style={{ borderRadius: '50%', background: isOnline(s) ? 'var(--ok-2)' : 'var(--red-ink)', marginInlineEnd: 6 }} />{isOnline(s) ? t('referees.online') : t('referees.offline')}</td>
                <td className="cell-actions" style={{ textAlign: 'end', whiteSpace: 'nowrap' }}>
                  <button type="button" className="btn-ghost btn-sm" onClick={() => newLink(s)}>{t('referees.newLink')}</button>{' '}
                  <button type="button" className="btn-ghost btn-sm" onClick={() => run(() => put(`/events/${event.id}/staff/${s.id}`, { isActive: !s.isActive }))}>{s.isActive ? t('referees.disable') : t('referees.enable')}</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <form className="card row" onSubmit={add} style={{ alignItems: 'flex-end' }}>
        <div style={{ flexBasis: '100%' }} className="small muted">{t('referees.add')}</div>
        <Field label={t('referees.name')} style={{ flex: '2 1 200px' }}><input className="in" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={60} /></Field>
        <Field label={t('referees.role')} style={{ flex: '1 1 150px' }}>
          <select className="in" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="referee">{t('referees.referee')}</option>
            <option value="operator">{t('referees.operator')}</option>
          </select>
        </Field>
        <Field label={t('referees.language')} style={{ flex: '0 1 120px' }}>
          <select className="in" value={form.locale} onChange={(e) => setForm({ ...form, locale: e.target.value })}>
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
        </Field>
        {form.role === 'referee' && <label className="check"><input type="checkbox" checked={form.isHead} onChange={(e) => setForm({ ...form, isHead: e.target.checked })} />{t('referees.head')}</label>}
        {form.role === 'referee' && <label className="check" title={t('referees.canRunHint')}><input type="checkbox" checked={form.canRun} onChange={(e) => setForm({ ...form, canRun: e.target.checked })} />{t('referees.canRun')}</label>}
        <button className="btn">{t('referees.new')}</button>
      </form>
      <ErrorLine error={err} t={t} />
    </>
  );

  const side = shown ? (
    <div className="stack" role="status">
      <h2>{t('referees.linkFor', { name: shown.name })}</h2>
      <div className="small muted">{t('referees.linkHint')}</div>
      <div dir="ltr" style={{ background: '#f2f3f5', padding: '10px 12px', fontSize: 14, wordBreak: 'break-all' }}>{shown.link}</div>
      <div className="small" style={{ color: 'var(--red-ink)', fontWeight: 600 }}>{t('referees.linkOnce')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button type="button" className="btn" onClick={() => navigator.clipboard?.writeText(shown.link)}>{t('app.copy')}</button>
        <button type="button" className="btn-ghost" onClick={() => setShown(null)}>{t('app.close')}</button>
      </div>
    </div>
  ) : (
    <div className="stack">
      <h2>{t('referees.linkSide')}</h2>
      <div className="small muted">{t('referees.noLink')}</div>
    </div>
  );

  return <Page><Split main={main} side={side} /></Page>;
}
