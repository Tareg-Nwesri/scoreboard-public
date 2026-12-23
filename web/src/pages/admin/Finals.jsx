// Finals (/admin/finals): pick how many teams go through and their order (from the day's
// leaderboard, by hand, or at random), then the knockout bracket fills itself in as fights end.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { get, post, put, del } from '../../lib/api.js';
import { useI18n } from '../../i18n.js';
import { useToast } from '../../hooks/useToast.js';
import { sendAction } from '../../lib/actions.js';
import { formatNumber } from '../../lib/format.js';
import { Page } from '../../components/Field.jsx';
import Logo from '../../components/Logo.jsx';
import BracketTree from '../../components/BracketTree.jsx';
import { themeOf } from '../../lib/theme.js';

const SIZES = [2, 4, 8, 16, 32];
const sizeFor = (n) => SIZES.find((s) => s >= n) ?? 32;

function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const r = new Uint32Array(1);
    crypto.getRandomValues(r);
    const j = r[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export default function Finals() {
  const { event, socket, reloadEvent } = useOutletContext();
  const { t } = useI18n();
  const nav = useNavigate();
  const [toast, showToast] = useToast();
  const [bracket, setBracket] = useState(undefined); // undefined = loading, null = none yet
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const eventId = event?.id;

  const load = useCallback(
    () => eventId && get(`/events/${eventId}/brackets/latest`).then((r) => setBracket(r.bracket)).catch((e) => showToast(t(`errors.${e.code}`))),
    [eventId, showToast, t],
  );
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (!socket || !eventId) return undefined;
    const refresh = () => load();
    const evs = ['bracket:changed', 'leaderboard:changed', 'screen:changed'];
    for (const e of evs) socket.on(e, refresh);
    return () => evs.forEach((e) => socket.off(e, refresh));
  }, [socket, eventId, load]);

  if (!event || bracket === undefined) return <p className="muted">{t('app.loading')}</p>;

  if (!bracket || editing) {
    return (
      <Page title={t('finals.title')}>
        <Setup event={event} bracket={bracket} t={t} showToast={showToast}
          onDone={(b) => { setBracket(b); setEditing(false); }}
          onCancel={bracket ? () => setEditing(false) : null} />
        {toast && <div className="toast" role="alert">{toast}</div>}
      </Page>
    );
  }

  const sel = selected && findSlot(bracket, selected);
  const show = async () => {
    setBusy(true);
    try {
      const ack = await sendAction(socket, 'match:show', { matchId: sel.match.id });
      if (!ack?.ok) return showToast(ack?.error?.message ?? t(`errors.${ack?.error?.code}`));
      await reloadEvent();
      nav('/admin');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!window.confirm(t('finals.deleteQ'))) return;
    try {
      await del(`/events/${eventId}/brackets/${bracket.id}`);
      setBracket(null);
    } catch (e) {
      showToast(t(`errors.${e.code}`));
    }
  };
  const base = window.location.origin;

  return (
    <Page
      title={bracket.name || t('finals.title')}
      actions={!bracket.started && (
        <div className="row">
          <button type="button" className="btn-ghost" onClick={() => setEditing(true)}>{t('finals.edit')}</button>
          <button type="button" className="btn-ghost" onClick={remove}>{t('finals.delete')}</button>
        </div>
      )}
    >
      <div className="card small" style={{ maxInlineSize: 900 }}>
        {t('finals.howTo')}
        <div style={{ marginBlockStart: 6 }}>{t('finals.obsLink')}: <code dir="ltr" style={{ userSelect: 'all' }}>{base}/overlay/current/bracket</code></div>
        <div>{t('finals.pageLink')}: <code dir="ltr" style={{ userSelect: 'all' }}>{base}/bracket/{event.slug}</code></div>
      </div>
      <div style={{ overflowX: 'auto', paddingBlock: 8 }}>
        <BracketTree bracket={bracket} event={event} selectedId={sel?.match?.id} onSelect={(s) => setSelected(s.match.id)} />
      </div>
      {sel && (
        <div className="card row" style={{ maxInlineSize: 900, alignItems: 'center' }}>
          <div className="grow">
            <b>{sel.label}</b> · {t('finals.fightNo', { n: formatNumber(sel.match.orderNo, event.digits) })}: <bdi>{sel.teamA?.name}</bdi> {t('finals.vs')} <bdi>{sel.teamB?.name}</bdi>
          </div>
          {sel.match.status === 'scheduled' && <button type="button" className="btn" disabled={busy} onClick={show}>{t('matches.show')}</button>}
          {sel.match.status !== 'scheduled' && sel.match.status !== 'finished' && <button type="button" className="btn" onClick={() => nav('/admin')}>{t('finals.goLive')}</button>}
        </div>
      )}
      {sel && ['scheduled', 'on_screen', 'finished'].includes(sel.match.status) && (
        <QuickResult key={`${sel.match.id}:${sel.match.status}`} slot={sel} event={event} socket={socket} t={t} showToast={showToast} onSaved={load} />
      )}
      {toast && <div className="toast" role="alert">{toast}</div>}
    </Page>
  );
}

// Type the result in directly: both teams' points and who won. Also corrects a saved result.
function QuickResult({ slot: s, event, socket, t, showToast, onSaved }) {
  const th = themeOf(event);
  const m = s.match;
  const [pa, setPa] = useState(m.totals ? String(m.totals[0]) : '');
  const [pb, setPb] = useState(m.totals ? String(m.totals[1]) : '');
  const [winner, setWinner] = useState(m.winnerTeamId ?? null);
  const [picked, setPicked] = useState(m.winnerTeamId != null);
  const [busy, setBusy] = useState(false);
  const a = Number(pa);
  const b = Number(pb);
  const valid = pa !== '' && pb !== '' && a >= 0 && b >= 0;
  // Until the winner is chosen by hand, it follows the points.
  const shown = picked ? winner : valid && a !== b ? (a > b ? s.teamA.id : s.teamB.id) : null;
  const save = async () => {
    setBusy(true);
    try {
      const ack = await sendAction(socket, 'match:quickResult', { matchId: m.id, pointsA: a, pointsB: b, winnerTeamId: shown });
      if (!ack?.ok) return showToast(ack?.error?.message ?? t(`errors.${ack?.error?.code}`));
      showToast(t('finals.resultSaved'));
      onSaved();
    } finally {
      setBusy(false);
    }
  };
  const side = (team, val, setVal, color) => (
    <div className="stack" style={{ flex: '1 1 220px', gap: 6 }}>
      <label className="stack" style={{ gap: 4 }}>
        <span style={{ fontWeight: 700, color }}><bdi>{team.name}</bdi> · {t('finals.points')}</span>
        <input className="in num" type="number" inputMode="decimal" min="0" step="any" dir="ltr" value={val} onChange={(e) => setVal(e.target.value)} style={{ fontSize: 22, textAlign: 'center' }} />
      </label>
      <button type="button" aria-pressed={shown === team.id} onClick={() => { setWinner(team.id); setPicked(true); }}
        style={{ minBlockSize: 46, border: `2px solid ${color}`, background: shown === team.id ? color : '#fff', color: shown === team.id ? '#fff' : 'var(--ink)', fontWeight: 700 }}>
        {shown === team.id ? `✓ ${t('finals.won')}` : t('finals.pickWon')}
      </button>
    </div>
  );
  return (
    <section className="card stack" style={{ maxInlineSize: 900 }}>
      <h2 style={{ margin: 0, fontSize: 16 }}>{m.status === 'finished' ? t('finals.fixResult') : t('finals.typeResult')}</h2>
      <div className="small muted">{t('finals.typeHelp')}</div>
      <div className="row" style={{ alignItems: 'stretch' }}>
        {side(s.teamA, pa, setPa, th.a)}
        {side(s.teamB, pb, setPb, th.b)}
      </div>
      <div><button type="button" className="btn" disabled={busy || !valid || shown == null} onClick={save}>{t('finals.saveResult')}</button></div>
    </section>
  );
}

function findSlot(b, matchId) {
  for (const r of b.rounds) for (const s of r.slots) if (s.match?.id === matchId) return s;
  if (b.third?.match?.id === matchId) return b.third;
  return null;
}

// Seeding: how many teams, their order (seed 1 first), 3rd-place option.
function Setup({ event, bracket, t, showToast, onDone, onCancel }) {
  const teams = event.teams ?? [];
  const byId = useMemo(() => Object.fromEntries(teams.map((x) => [x.id, x])), [teams]);
  const [ranked, setRanked] = useState(null); // team ids in leaderboard order
  const [seeds, setSeeds] = useState(bracket?.seeds ?? null);
  const [count, setCount] = useState(bracket?.seeds?.length ?? Math.min(8, teams.length));
  const [third, setThird] = useState(bracket?.thirdPlace ?? false);
  const [name, setName] = useState(bracket?.name ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get(`/events/${event.id}/leaderboard`)
      .then((d) => setRanked(d.rows.map((r) => r.teamId).filter((id) => byId[id])))
      .catch(() => setRanked(teams.map((x) => x.id)));
  }, [event.id, byId, teams]);
  useEffect(() => {
    if (ranked && !seeds) setSeeds(ranked.slice(0, count));
  }, [ranked, seeds, count]);
  if (!ranked || !seeds) return <p className="muted">{t('app.loading')}</p>;
  if (teams.length < 2) return <div className="card muted">{t('finals.needTeams')}</div>;

  const changeCount = (n) => {
    setCount(n);
    // Keep the order chosen so far; fill up from the leaderboard.
    const keep = seeds.slice(0, n);
    for (const id of ranked) if (keep.length < n && !keep.includes(id)) keep.push(id);
    setSeeds(keep);
  };
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= seeds.length) return;
    const a = [...seeds];
    [a[i], a[j]] = [a[j], a[i]];
    setSeeds(a);
  };
  const replace = (i, id) => {
    const a = [...seeds];
    a[i] = Number(id);
    setSeeds(a);
  };
  const size = sizeFor(seeds.length);
  const byes = size - seeds.length;
  const save = async () => {
    setBusy(true);
    try {
      const body = { teamIds: seeds, thirdPlace: third, name: name.trim() || null };
      const r = bracket ? await put(`/events/${event.id}/brackets/${bracket.id}`, body) : await post(`/events/${event.id}/brackets`, body);
      onDone(r.bracket);
    } catch (e) {
      showToast(t(`errors.${e.code}`));
    } finally {
      setBusy(false);
    }
  };
  const others = teams.filter((x) => !seeds.includes(x.id));

  return (
    <div className="stack" style={{ maxInlineSize: 720 }}>
      <div className="card stack">
        <div className="small muted">{t('finals.setupHelp')}</div>
        <div className="row" style={{ alignItems: 'end' }}>
          <label className="stack" style={{ gap: 4, flex: '1 1 200px' }}>
            <span style={{ fontWeight: 600 }}>{t('finals.count')}</span>
            <select className="in" value={count} onChange={(e) => changeCount(Number(e.target.value))}>
              {Array.from({ length: Math.min(32, teams.length) - 1 }, (_, i) => i + 2).map((n) => (
                <option key={n} value={n}>{formatNumber(n, event.digits)}</option>
              ))}
            </select>
          </label>
          <label className="stack" style={{ gap: 4, flex: '2 1 260px' }}>
            <span style={{ fontWeight: 600 }}>{t('finals.name')}</span>
            <input className="in" value={name} maxLength={80} placeholder={t('finals.title')} onChange={(e) => setName(e.target.value)} />
          </label>
        </div>
        <div className="small" style={{ fontWeight: 600 }}>
          {byes ? t('finals.sizeByes', { size: formatNumber(size, event.digits), byes: formatNumber(byes, event.digits) }) : t('finals.size', { size: formatNumber(size, event.digits) })}
        </div>
        <label className="check"><input type="checkbox" checked={third} onChange={(e) => setThird(e.target.checked)} disabled={seeds.length < 4} />{t('finals.thirdOption')}</label>
        <div className="row">
          <button type="button" className="btn-ghost" onClick={() => setSeeds(ranked.slice(0, count))}>{t('finals.fromBoard')}</button>
          <button type="button" className="btn-ghost" onClick={() => setSeeds(shuffle(seeds))}>{t('finals.random')}</button>
        </div>
      </div>

      <ol className="card" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {seeds.map((id, i) => {
          const tm = byId[id];
          return (
            <li key={`${i}:${id}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBlockEnd: '1px solid var(--line)' }}>
              <span className="h" style={{ inlineSize: 30, textAlign: 'center', fontSize: 18 }}>{formatNumber(i + 1, event.digits)}</span>
              <Logo url={tm?.logoUrl} text={tm?.shortName} size={30} />
              <select className="in grow" value={id} onChange={(e) => replace(i, e.target.value)} aria-label={t('finals.seedN', { n: i + 1 })}>
                <option value={id}>{tm?.name}</option>
                {others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
              {i < byes && <span className="small" style={{ color: 'var(--ok)', fontWeight: 700, whiteSpace: 'nowrap' }}>{t('finals.getsBye')}</span>}
              <button type="button" className="btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('finals.up')}>▲</button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === seeds.length - 1} aria-label={t('finals.down')}>▼</button>
            </li>
          );
        })}
      </ol>

      <div className="row">
        <button type="button" className="btn" disabled={busy || new Set(seeds).size !== seeds.length} onClick={save}>{bracket ? t('app.save') : t('finals.create')}</button>
        {onCancel && <button type="button" className="btn-ghost" onClick={onCancel}>{t('app.cancel')}</button>}
      </div>
    </div>
  );
}
