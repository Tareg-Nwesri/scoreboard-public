import { Fragment, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { post, put, del } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { Page, ErrorLine } from '../../components/Field.jsx';

const empty = { name: '', minPoints: 0, maxPoints: 5 };
const DESC = { single: 'descSingle', shared: 'descShared', separate: 'descSeparate' };

export default function Criteria() {
  const { event, reloadEvent } = useOutletContext();
  const { t } = useI18n();
  const [form, setForm] = useState(empty);
  const [previewId, setPreviewId] = useState(null);
  const [err, setErr] = useState(null);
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
  const saveMode = (patch) => run(() => put(`/events/${event.id}`, patch));
  const add = (e) => {
    e.preventDefault();
    run(async () => {
      await post(`/events/${event.id}/criteria`, { name: form.name, minPoints: Number(form.minPoints), maxPoints: Number(form.maxPoints), sortOrder: event.criteria.length });
      setForm(empty);
    });
  };
  // Inline edit: saved when the field loses focus and the value changed.
  const saveField = (c, key, raw) => {
    const value = key === 'name' ? raw.trim() : Number(raw);
    if (value === c[key] || value === '') return;
    run(() => put(`/events/${event.id}/criteria/${c.id}`, { name: c.name, minPoints: c.minPoints, maxPoints: c.maxPoints, sortOrder: c.sortOrder, [key]: value }));
  };
  const remove = (c) => confirm(`${t('app.delete')}: ${c.name}?`) && run(() => del(`/events/${event.id}/criteria/${c.id}`));
  const preview = event.criteria.find((c) => c.id === previewId) ?? event.criteria[0];

  return (
    <Page title={t('criteria.titleLong')}>
      <section className="card stack">
        <h2 style={{ margin: 0, fontSize: 17 }}>{t('criteria.who')}</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12 }}>
          {['single', 'shared', 'separate'].map((m) => {
            const on = event.scorerMode === m;
            return (
              <button key={m} type="button" aria-pressed={on} onClick={() => !on && saveMode({ scorerMode: m })} style={{ textAlign: 'start', padding: '16px 18px', border: on ? '2px solid var(--ink)' : '1px solid var(--line-2)', background: on ? '#f2f3f5' : '#fff', fontWeight: 400, display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
                <span className="h" style={{ fontSize: 21 }}>{t(`modes.${m}`)}</span>
                <span className="small muted">{t(`criteria.${DESC[m]}`)}</span>
              </button>
            );
          })}
        </div>
        {event.scorerMode === 'separate' && (
          <div role="radiogroup" className="row" style={{ gap: 18 }}>
            <b>{t('criteria.combineBy')}</b>
            {['sum', 'average', 'none'].map((m) => (
              <label key={m} className="check" style={{ minBlockSize: 0 }}>
                <input type="radio" name="combine" checked={event.combineMethod === m} onChange={() => saveMode({ combineMethod: m })} />{t(`modes.${m}`)}
              </label>
            ))}
          </div>
        )}
        <div className="row" style={{ gap: 18 }}>
          <b>{t('criteria.pointsType')}:</b>
          {['criteria', 'counter'].map((m) => (
            <label key={m} className="check" style={{ minBlockSize: 0 }}>
              <input type="radio" name="points" checked={event.pointsMode === m} onChange={() => saveMode({ pointsMode: m })} />{t(`modes.${m}`)}
            </label>
          ))}
        </div>
      </section>

      {event.pointsMode === 'counter' ? (
        <div className="card muted">{t('criteria.counterNote')}</div>
      ) : (
        <div className="split">
          <section className="split-main card stack">
            <h2 style={{ margin: 0, fontSize: 17 }}>{t('criteria.list')}</h2>
            <div className="scroll-x">
              <table className="tbl">
                <thead><tr><th>{t('criteria.name')}</th><th>{t('criteria.min')}</th><th>{t('criteria.max')}</th><th /></tr></thead>
                <tbody>
                  {event.criteria.map((c) => (
                    <Fragment key={`${c.id}:${c.name}:${c.minPoints}:${c.maxPoints}`}>
                    <tr onFocus={() => setPreviewId(c.id)} style={{ background: preview?.id === c.id ? '#fafbfc' : undefined }}>
                      <td><input className="in" aria-label={t('criteria.name')} defaultValue={c.name} maxLength={40} onBlur={(e) => saveField(c, 'name', e.target.value)} /></td>
                      <td style={{ inlineSize: 100 }}><input className="in" aria-label={t('criteria.min')} type="number" min="0" dir="ltr" defaultValue={c.minPoints} onBlur={(e) => saveField(c, 'minPoints', e.target.value)} /></td>
                      <td style={{ inlineSize: 100 }}><input className="in" aria-label={t('criteria.max')} type="number" min="1" dir="ltr" defaultValue={c.maxPoints} onBlur={(e) => saveField(c, 'maxPoints', e.target.value)} /></td>
                      <td style={{ inlineSize: 80, textAlign: 'end' }}><button type="button" className="btn-ghost btn-sm" onClick={() => remove(c)}>{t('app.delete')}</button></td>
                    </tr>
                    <tr onFocus={() => setPreviewId(c.id)} style={{ background: preview?.id === c.id ? '#fafbfc' : undefined }}>
                      <td colSpan={4} style={{ paddingBlockStart: 0 }}>
                        <QuickAdds c={c} t={t} onSave={(quickAdds) => run(() => put(`/events/${event.id}/criteria/${c.id}`, { name: c.name, minPoints: c.minPoints, maxPoints: c.maxPoints, sortOrder: c.sortOrder, quickAdds }))} />
                      </td>
                    </tr>
                    </Fragment>
                  ))}
                  <tr>
                    <td><input className="in" form="add-crit" placeholder={t('criteria.name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required maxLength={40} /></td>
                    <td><input className="in" form="add-crit" type="number" min="0" dir="ltr" value={form.minPoints} onChange={(e) => setForm({ ...form, minPoints: e.target.value })} required /></td>
                    <td><input className="in" form="add-crit" type="number" min="1" dir="ltr" value={form.maxPoints} onChange={(e) => setForm({ ...form, maxPoints: e.target.value })} required /></td>
                    <td style={{ textAlign: 'end', whiteSpace: 'nowrap' }}><button className="btn btn-sm" form="add-crit">{t('criteria.add')}</button></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <form id="add-crit" onSubmit={add} hidden />
            {event.criteria.length === 0 && <div className="muted">{t('criteria.empty')}</div>}
            <ErrorLine error={err} t={t} />
          </section>
          <aside className="split-side card stack" style={{ borderBlockStart: 0 }}>
            <h2 style={{ fontSize: 17 }}>{t('criteria.preview')}</h2>
            {preview && <PhonePreview c={preview} t={t} />}
            <div className="small muted">{t('criteria.previewNote')}</div>
          </aside>
        </div>
      )}
    </Page>
  );
}

// Quick-add buttons of one criterion: chips with ×, and a small row to add one (name + points).
function QuickAdds({ c, t, onSave }) {
  const list = c.quickAdds ?? [];
  const [label, setLabel] = useState('');
  const [points, setPoints] = useState('');
  const n = Number(points);
  const ok = points !== '' && Number.isInteger(n) && n !== 0 && list.length < 6;
  const add = () => {
    if (!ok) return;
    onSave([...list, { label: label.trim(), points: n }]);
    setLabel('');
    setPoints('');
  };
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <span className="small" style={{ fontWeight: 600 }}>{t('criteria.quick')}</span>
      {list.length === 0 && <span className="small muted">{t('criteria.quickNone')}</span>}
      {list.map((q, i) => (
        <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid var(--line-2)', background: '#fff', padding: '2px 4px 2px 10px', fontSize: 14 }}>
          <b><bdi dir="ltr">{q.points > 0 ? "+" : ""}{q.points}</bdi></b> <bdi>{q.label}</bdi>
          <button type="button" className="btn-ghost btn-sm" aria-label={`${t('app.delete')} ${q.label}`} onClick={() => onSave(list.filter((_, j) => j !== i))} style={{ minBlockSize: 28, padding: '0 8px' }}>×</button>
        </span>
      ))}
      {list.length < 6 && (
        <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <input className="in" style={{ inlineSize: 130 }} placeholder={t('criteria.quickLabel')} value={label} maxLength={24} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
          <input className="in" style={{ inlineSize: 80 }} type="number" dir="ltr" placeholder="+5" value={points} onChange={(e) => setPoints(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} aria-label={t('criteria.quickPoints')} />
          <button type="button" className="btn-ghost btn-sm" disabled={!ok} onClick={add}>{t('criteria.quickAdd')}</button>
        </span>
      )}
    </div>
  );
}

function PhonePreview({ c, t }) {
  const values = [];
  for (let v = c.minPoints; v <= c.maxPoints && values.length < 11; v++) values.push(v);
  const pick = values[Math.floor(values.length * 0.7)];
  return (
    <div style={{ background: '#f2f3f5', padding: 12 }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBlockEnd: 10 }}>
        <span className="h" style={{ fontSize: 18 }}><bdi>{c.name}</bdi></span>
        <span className="small muted">{t('criteria.range', { min: c.minPoints, max: c.maxPoints })}</span>
      </div>
      <div dir="ltr" style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(values.length, 6)},1fr)`, gap: 4 }}>
        {values.map((v) => (
          <span key={v} className="num" style={{ blockSize: 46, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, background: v === pick ? 'var(--red)' : '#fff', color: v === pick ? '#fff' : 'var(--ink)', border: v === pick ? 0 : '1px solid var(--line-2)' }}>{v}</span>
        ))}
      </div>
      {c.quickAdds?.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(c.quickAdds.length, 3)},1fr)`, gap: 6, marginBlockStart: 8 }}>
          {c.quickAdds.map((q, i) => (
            <span key={i} style={{ border: '2px solid var(--red)', background: '#fff', textAlign: 'center', padding: '4px 2px', lineHeight: 1.2 }}>
              <span className="num" dir="ltr" style={{ display: 'block', fontSize: 18, color: 'var(--red)' }}>{q.points > 0 ? '+' : ''}{q.points}</span>
              <span style={{ fontSize: 12, fontWeight: 600 }}><bdi>{q.label}</bdi></span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
