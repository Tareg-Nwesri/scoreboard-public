import { useI18n } from '../i18n.js';

const colors = { online: 'var(--ok-2)', reconnecting: '#f0b429', offline: 'var(--red)' };

export default function ConnectionBadge({ status, name, light = true }) {
  const { t } = useI18n();
  return (
    <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: light ? '#aab1bd' : 'var(--muted)' }}>
      <span style={{ inlineSize: 8, blockSize: 8, borderRadius: '50%', background: colors[status] }} />
      {name ? `${name} · ` : ''}
      {t(`conn.${status === 'offline' ? 'offline' : status}`).split('،')[0].split(',')[0]}
    </span>
  );
}

export function OfflineBanner({ status }) {
  const { t } = useI18n();
  if (status === 'online') return null;
  return (
    <div role="alert" style={{ background: status === 'offline' ? 'var(--red)' : '#f0b429', color: status === 'offline' ? '#fff' : 'var(--ink)', padding: '8px 16px', fontWeight: 600, fontSize: 14 }}>
      {t(`conn.${status}`)}
    </div>
  );
}
