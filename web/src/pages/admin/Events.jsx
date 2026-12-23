import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { post } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { Field, Page, ErrorLine } from '../../components/Field.jsx';

export default function Events() {
  const { events, eventId, setEventId, reloadEvents } = useOutletContext();
  const { t } = useI18n();
  const [form, setForm] = useState({ name: '', slug: '' });
  const [err, setErr] = useState(null);
  const create = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      const ev = await post('/events', form);
      await reloadEvents();
      setEventId(ev.id);
    } catch (ex) {
      setErr(ex);
    }
  };
  return (
    <Page title={t('events.title')}>
      <form className="card row" onSubmit={create} style={{ alignItems: 'flex-end' }}>
        <Field label={t('events.name')} style={{ flex: '2 1 240px' }}><input className="in" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={120} /></Field>
        <Field label={t('events.slug')} style={{ flex: '1 1 200px' }}><input className="in" dir="ltr" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })} pattern="[a-z0-9-]{2,40}" required /></Field>
        <button className="btn">{t('events.new')}</button>
        <ErrorLine error={err} t={t} />
      </form>
      <section className="card">
        {events.length === 0 && <div className="muted">{t('events.empty')}</div>}
        <table className="tbl">
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td style={{ fontWeight: 600 }}><bdi>{e.name}</bdi></td>
                <td dir="ltr" className="muted" style={{ textAlign: 'end' }}>/{e.slug}</td>
                <td style={{ textAlign: 'end' }}>{e.id === eventId ? <span className="pill">{t('events.current')}</span> : <button type="button" className="btn-ghost btn-sm" onClick={() => setEventId(e.id)}>{t('events.open')}</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </Page>
  );
}
