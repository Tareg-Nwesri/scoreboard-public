// Team or event logo; falls back to the short name on a white square.
export default function Logo({ url, text, size = 56, color = 'var(--ink)', style }) {
  return (
    <span className="logo-box" style={{ inlineSize: size, blockSize: size, color, ...style }} aria-hidden="true">
      {url ? <img src={url} alt="" /> : <span className="h" dir="ltr" style={{ fontSize: Math.round(size * 0.37) }}>{text}</span>}
    </span>
  );
}
