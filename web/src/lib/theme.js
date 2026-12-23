export function themeOf(event) {
  return {
    a: event?.theme?.teamA || '#d7263d',
    b: event?.theme?.teamB || '#1b6fe0',
    c: event?.theme?.centre || '#111318',
  };
}
