export function noteDateFormatter(locale: string, today = new Date()) {
  const options = { month: 'short', day: 'numeric' } as const;
  const recent = new Intl.DateTimeFormat(locale, options);
  const full = new Intl.DateTimeFormat(locale, { ...options, year: 'numeric' });
  return (date: Date) => (date.getFullYear() === today.getFullYear() ? recent : full).format(date);
}
