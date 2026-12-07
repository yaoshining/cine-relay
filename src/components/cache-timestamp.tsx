const dateTime = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit",
});

export function CacheTimestamp({ value }: { value: string }) {
  // PostgreSQL can omit the minutes on a whole-hour UTC offset.
  const normalized = value.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(normalized);
  return Number.isFinite(date.getTime())
    ? <time dateTime={date.toISOString()} className="mono">{dateTime.format(date)}</time>
    : <span className="mono">{value}</span>;
}
