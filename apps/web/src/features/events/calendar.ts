import type { EventItem } from './types.ts';

const escape = (value: string) =>
  value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
const stamp = (value: string) =>
  new Date(value)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
export function calendarText(event: EventItem) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kokom//Events//EN',
    'BEGIN:VEVENT',
    `UID:${escape(event.id)}@kokom`,
    `DTSTAMP:${stamp(event.updatedAt)}`,
    `DTSTART:${stamp(event.startsAt)}`,
    `SUMMARY:${escape(event.title)}`,
    `DESCRIPTION:${escape(event.description ?? '')}`,
    `LOCATION:${escape(event.place ?? '')}`,
    ...(event.canceledAt ? ['STATUS:CANCELLED'] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  // Fold UTF-8 content lines at 75 octets, without splitting Unicode characters.
  return (
    lines
      .map((line) => {
        let result = '',
          width = 0;
        for (const char of line) {
          const size = new TextEncoder().encode(char).length;
          if (width + size > 75) {
            result += '\r\n ';
            width = 1;
          }
          result += char;
          width += size;
        }
        return result;
      })
      .join('\r\n') + '\r\n'
  );
}
export function downloadCalendar(event: EventItem) {
  const url = URL.createObjectURL(
    new Blob([calendarText(event)], { type: 'text/calendar;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'kokom-event.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
