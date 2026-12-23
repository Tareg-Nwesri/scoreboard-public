// Small form helpers shared by the setup pages.
export function Field({ label, children, style }) {
  return <label className="lbl" style={style}>{label}{children}</label>;
}

export function Page({ title, actions, children }) {
  return (
    <div className="stack" style={{ gap: 16 }}>
      {title && (
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h1 className="h" style={{ margin: 0, fontSize: 30 }}>{title}</h1>
          <div className="row">{actions}</div>
        </div>
      )}
      {children}
    </div>
  );
}

export function ErrorLine({ error, t }) {
  if (!error) return null;
  return <div className="err" role="alert">{t(`errors.${error.code ?? error}`)}{error.details?.fields ? ` (${[].concat(error.details.fields).join(', ')})` : ''}</div>;
}

// Mockup layout for setup pages: the list fills the main column, the add/edit form sits in a side panel.
export function Split({ main, side }) {
  return (
    <div className="split">
      <div className="split-main stack" style={{ gap: 16 }}>{main}</div>
      <aside className="split-side card stack">{side}</aside>
    </div>
  );
}

// Segmented filter buttons with counts (matches page).
export function Tabs({ items, value, onChange }) {
  return (
    <div role="group" className="row" style={{ gap: 8 }}>
      {items.map((it) => (
        <button key={it.id} type="button" aria-pressed={value === it.id} onClick={() => onChange(it.id)} className={value === it.id ? 'btn' : 'btn-ghost'} style={{ fontSize: 17 }}>
          {it.label} <span style={{ opacity: 0.6, marginInlineStart: 4 }}>{it.count}</span>
        </button>
      ))}
    </div>
  );
}
