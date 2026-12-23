// CSV team import: choose a file, see what happens to every row (server dry run), then confirm.
import { useRef, useState } from 'react';
import { post } from '../lib/api.js';
import { parseCsv } from '../lib/csv.js';
import { useI18n } from '../i18n.js';
import { ErrorLine } from './Field.jsx';

const TONE = {
  add: { background: 'var(--ok)', color: '#fff' },
  update: { background: 'var(--blue)', color: '#fff' },
  same: { background: 'var(--line)', color: 'var(--muted)' },
  skip: { background: 'var(--line)', color: 'var(--muted)' },
  error: { background: 'var(--red)', color: '#fff' },
};
const EXTRA = ['category', 'tier', 'department', 'city', 'location', 'robots', 'members_count'];
// Column names that mean "team name" / "id" in the exports we know (team platform, entries list).
const NAME_COLS = ['name', 'team', 'team_name', 'الفريق', 'اسم الفريق', 'الاسم'];
const SLUG_COLS = ['slug', 'team_slug', 'id', 'code'];
const STATUS_COLS = ['status', 'الحالة'];
const first = (row, cols) => { for (const c of cols) if (row[c] != null && row[c] !== '') return row[c]; return ''; };

// No slug in the file: make a stable one from the name. Latin -> "mks-tiger"; Arabic letters are kept
// ("كاتانا-روبوتكس"), so the same team in the next export matches again.
export function slugFrom(name) {
  return name.normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0640]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

// Brings any known export to { line, name, slug, status, ...the rest for the preview }.
function normalize(rows, header) {
  const hasSlug = SLUG_COLS.some((c) => header.includes(c));
  return rows.map((r) => {
    const name = first(r, NAME_COLS);
    return { ...r, name, slug: hasSlug ? first(r, SLUG_COLS) : (name ? slugFrom(name) : ''), status: first(r, STATUS_COLS), keyFromName: !hasSlug };
  });
}

export default function TeamImport({ eventId, onClose, onDone }) {
  const { t } = useI18n();
  const input = useRef(null);
  const [file, setFile] = useState(null); // { name, rows }
  const [plan, setPlan] = useState(null);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);

  const preview = async (rows, inactive = includeInactive) => {
    setErr(null);
    setBusy(true);
    try {
      setPlan(await post(`/events/${eventId}/teams/import`, { rows: slim(rows), dryRun: true, includeInactive: inactive }));
    } catch (ex) {
      setErr(ex);
    } finally {
      setBusy(false);
    }
  };
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setMsg(null);
    setPlan(null);
    if (/\.xlsx?$/i.test(f.name)) return setMsg(t('import.xlsx'));
    const parsed = parseCsv(await f.text());
    if (!NAME_COLS.some((c) => parsed.header.includes(c))) return setMsg(t('import.noName'));
    if (!parsed.rows.length) return setMsg(t('import.empty'));
    const rows = normalize(parsed.rows, parsed.header);
    setFile({ name: f.name, rows });
    preview(rows);
  };
  const apply = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await post(`/events/${eventId}/teams/import`, { rows: slim(file.rows), dryRun: false, includeInactive });
      onDone(t('import.done', { add: r.summary.add, update: r.summary.update }));
    } catch (ex) {
      setErr(ex);
      setBusy(false);
    }
  };
  const extra = (line) => {
    const row = file?.rows.find((r) => r.line === line);
    return row ? EXTRA.map((k) => row[k]).filter(Boolean).join(' · ') : '';
  };
  const toDo = plan ? plan.summary.add + plan.summary.update : 0;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,19,24,.55)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 40, padding: '40px 16px', overflowY: 'auto' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={t('import.title')} className="card stack" style={{ inlineSize: '100%', maxInlineSize: 900, borderBlockStart: '4px solid var(--ink)', padding: 20 }} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 className="h" style={{ margin: 0, fontSize: 24 }}>{t('import.title')}</h2>
          <button type="button" className="btn-ghost btn-sm" onClick={onClose}>{t('app.close')}</button>
        </div>
        <div className="small muted">{t('import.help')}</div>

        <div className="row">
          <button type="button" className={file ? 'btn-ghost' : 'btn'} onClick={() => input.current.click()}>{file ? t('import.other') : t('import.pick')}</button>
          {file && <span className="small" dir="ltr"><b>{file.name}</b></span>}
          <input ref={input} type="file" accept=".csv,text/csv,.xlsx,.xls" hidden onChange={pick} />
          {file && (
            <label className="check" style={{ marginInlineStart: 'auto' }}>
              <input type="checkbox" checked={includeInactive} onChange={(e) => { setIncludeInactive(e.target.checked); preview(file.rows, e.target.checked); }} />
              {t('import.includeInactive')}
            </label>
          )}
        </div>
        {msg && <div className="err" role="alert">{msg}</div>}
        <ErrorLine error={err} t={t} />

        {plan && (
          <>
            <div className="row" style={{ gap: 8 }}>
              {['add', 'update', 'same', 'skip', 'error'].filter((a) => plan.summary[a] > 0).map((a) => (
                <span key={a} className="pill" style={{ ...TONE[a], fontSize: 14, padding: '4px 10px' }}>{t(`import.${a}`)}: {plan.summary[a]}</span>
              ))}
            </div>
            <div className="scroll-x" style={{ maxBlockSize: 420, overflowY: 'auto', border: '1px solid var(--line)' }}>
              <table className="tbl">
                <thead><tr><th>{t('import.line')}</th><th>{t('import.name')}</th><th>{t('import.slug')}</th><th>{t('import.details')}</th><th>{t('import.result')}</th></tr></thead>
                <tbody>
                  {plan.rows.map((r) => (
                    <tr key={r.line} style={{ opacity: r.action === 'skip' || r.action === 'same' ? 0.6 : 1 }}>
                      <td className="code">{r.line}</td>
                      <td style={{ fontWeight: 700 }}><bdi>{r.name || '—'}</bdi>{r.oldName && <div className="small muted" style={{ fontWeight: 400 }}>{t('import.was', { name: r.oldName })}</div>}</td>
                      <td dir="ltr" className="small muted" style={{ textAlign: 'start' }}>{r.slug}</td>
                      <td className="small muted"><bdi>{extra(r.line)}</bdi></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <span className="pill" style={TONE[r.action]}>{t(`import.${r.action}`)}</span>
                        {r.reason && <span className="small" style={{ marginInlineStart: 6, color: r.action === 'error' ? 'var(--red-ink)' : 'var(--muted)' }}>{t(`import.r${r.reason}`)}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              {toDo === 0 && <span className="small muted">{t('import.nothing')}</span>}
              <button type="button" className="btn-ghost" onClick={onClose}>{t('app.cancel')}</button>
              <button type="button" className="btn" disabled={busy || toDo === 0} onClick={apply}>{t('import.confirm', { n: toDo })}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Only the columns the server uses travel; the rest stays in the browser for the preview.
const slim = (rows) => rows.map(({ line, name, slug, status, keyFromName }) => ({ line, name, slug, status, keyFromName }));
