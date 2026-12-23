import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { post, put, del } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { Field, Page, ErrorLine, Split } from '../../components/Field.jsx';
import LogoUpload from '../../components/LogoUpload.jsx';
import Logo from '../../components/Logo.jsx';
import TeamImport from '../../components/TeamImport.jsx';
import { useToast } from '../../hooks/useToast.js';

const SWATCHES = ['#d7263d', '#1b6fe0', '#dd6b10', '#1f7a43', '#6f42c1', '#c2367a', '#4b5260', '#111318', '#0f8b8d'];
const empty = { name: '', shortName: '', color: '#d7263d', logoPath: null, sortOrder: 0 };

export default function Teams() {
  const { event, reloadEvent } = useOutletContext();
  const { t, lang } = useI18n();
  const [form, setForm] = useState(empty);
  const [editId, setEditId] = useState(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState(null);
  const [importing, setImporting] = useState(false);
  const [toast, showToast] = useToast();
  if (!event) return <p className="muted">{t('app.loading')}</p>;

  const save = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      const body = { ...form, sortOrder: Number(form.sortOrder) || 0 };
      if (editId) await put(`/events/${event.id}/teams/${editId}`, body);
      else await post(`/events/${event.id}/teams`, { ...body, sortOrder: event.teams.length });
      setForm(empty);
      setEditId(null);
      await reloadEvent();
    } catch (ex) {
      setErr(ex);
    }
  };
  const edit = (tm) => {
    setEditId(tm.id);
    setForm({ name: tm.name, shortName: tm.shortName, color: tm.color, logoPath: tm.logoPath, sortOrder: tm.sortOrder });
  };
  const remove = async (tm) => {
    if (!confirm(`${t('app.delete')}: ${tm.name}?`)) return;
    try {
      await del(`/events/${event.id}/teams/${tm.id}`);
      if (editId === tm.id) { setEditId(null); setForm(empty); }
      await reloadEvent();
    } catch (ex) {
      setErr(ex);
    }
  };
  const shown = event.teams.filter((tm) => !q || tm.name.includes(q) || tm.shortName.toLowerCase().includes(q.toLowerCase()));
  const rtl = lang === 'ar';

  const main = (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 className="h" style={{ margin: 0, fontSize: 30 }}>{t('teams.title')} <span className="muted" style={{ fontSize: 18 }}>({event.teams.length})</span></h1>
        <div className="row" style={{ gap: 8 }}>
          <input className="in search" type="search" placeholder={t('teams.search')} value={q} onChange={(e) => setQ(e.target.value)} />
          <button type="button" className="btn-ghost" onClick={() => setImporting(true)}>{t('import.button')}</button>
        </div>
      </div>
      {event.teams.length === 0 && <div className="card muted">{t('teams.empty')}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 12 }}>
        {shown.map((tm) => (
          <div key={tm.id} className="card" style={{ borderBlockStart: `5px solid ${tm.color}`, outline: editId === tm.id ? '2px solid var(--ink)' : 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Logo url={tm.logoUrl} text={tm.shortName} size={52} color="#fff" style={{ background: tm.logoUrl ? '#fff' : tm.color }} />
              <div style={{ minInlineSize: 0 }}>
                <div className="h" style={{ fontSize: 20, lineHeight: 1.2 }}><bdi>{tm.name}</bdi></div>
                <div className="small muted"><bdi>{tm.shortName}</bdi></div>
              </div>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 16 }}>
              <button type="button" className="link-btn" onClick={() => edit(tm)}>{t('app.edit')}</button>
              <button type="button" className="link-btn" style={{ color: 'var(--red-ink)' }} onClick={() => remove(tm)}>{t('app.delete')}</button>
            </div>
          </div>
        ))}
      </div>
    </>
  );

  const side = (
    <form className="stack" onSubmit={save}>
      <h2>{editId ? t('teams.editing') : t('teams.add')}</h2>
      <Field label={t('teams.logo')}><LogoUpload value={form.logoPath} text={form.shortName} onChange={(logoPath) => setForm({ ...form, logoPath })} /></Field>
      <Field label={t('teams.nameAr')}><input className="in" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={60} /></Field>
      <Field label={t('teams.short')}><input className="in" dir="ltr" style={{ maxInlineSize: 140 }} value={form.shortName} onChange={(e) => setForm({ ...form, shortName: e.target.value.toUpperCase() })} required maxLength={6} /></Field>
      <div className="lbl">
        {t('teams.color')}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          {SWATCHES.map((c) => (
            <button key={c} type="button" className="swatch" aria-label={c} aria-pressed={form.color.toLowerCase() === c} style={{ background: c }} onClick={() => setForm({ ...form, color: c })} />
          ))}
          <input type="color" aria-label={t('teams.color')} value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} style={{ inlineSize: 40, blockSize: 40, padding: 0, border: '1px solid var(--line-2)' }} />
        </div>
      </div>
      {editId && <Field label={t('teams.order')}><input className="in" type="number" style={{ maxInlineSize: 140 }} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} /></Field>}
      <div className="lbl">
        {t('teams.preview')}
        <div style={{ display: 'flex', blockSize: 52 }}>
          <div className="h" style={{ flex: 1, minInlineSize: 0, background: form.color, color: '#fff', display: 'flex', alignItems: 'center', paddingInline: 12, fontSize: 20, overflow: 'hidden', whiteSpace: 'nowrap', clipPath: rtl ? 'polygon(0 0,100% 0,calc(100% - 12px) 100%,0 100%)' : 'polygon(0 0,100% 0,100% 100%,12px 100%)' }}>
            <bdi>{form.name || '—'}</bdi>
          </div>
          <div className="num" style={{ inlineSize: 64, background: 'var(--ink)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26 }}>0</div>
        </div>
      </div>
      <button className="btn" style={{ inlineSize: '100%' }}>{editId ? t('app.save') : t('teams.save')}</button>
      {editId && <button type="button" className="btn-ghost" onClick={() => { setEditId(null); setForm(empty); }}>{t('app.cancel')}</button>}
      <ErrorLine error={err} t={t} />
    </form>
  );

  return (
    <Page>
      <Split main={main} side={side} />
      {importing && <TeamImport eventId={event.id} onClose={() => setImporting(false)} onDone={async (m) => { setImporting(false); await reloadEvent(); showToast(m); }} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </Page>
  );
}
