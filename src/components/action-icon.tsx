export type ActionIconKind = "arrow" | "work" | "support" | "assistance" | "volunteer" | "contact" | "phone" | "message" | "education" | "calendar";

/** One bespoke family on a 24px grid: a fine 1.75 line over a tonal fill of the same colour, rounded joins, no library.
 * `tone` is the filled shape (drawn at low opacity); `line` is the stroke. Every icon is decorative (aria-hidden); the control that
 * contains it carries the accessible name. */
const icons: Record<ActionIconKind, { tone?: string; line: string }> = {
  arrow: { line: "M4.5 12h15m-5.5-5.5 5.5 5.5-5.5 5.5" },
  // A distribution parcel: the work Amaana does is packing and delivering.
  work: { tone: "M3.5 8.5 12 13l8.5-4.5L12 4Z", line: "M3.5 8.5 12 4l8.5 4.5v8L12 21l-8.5-4.5ZM3.5 8.5 12 13l8.5-4.5M12 13v8M7.8 6.3l8.4 4.5" },
  // A heart with a catchlight: care for a verified need.
  support: { tone: "M12 20.2C6.4 16 3.5 12.9 3.5 9.3A4.3 4.3 0 0 1 7.8 5c1.7 0 3.3.9 4.2 2.4C12.9 5.9 14.5 5 16.2 5a4.3 4.3 0 0 1 4.3 4.3c0 3.6-2.9 6.7-8.5 10.9Z", line: "M12 20.2C6.4 16 3.5 12.9 3.5 9.3A4.3 4.3 0 0 1 7.8 5c1.7 0 3.3.9 4.2 2.4C12.9 5.9 14.5 5 16.2 5a4.3 4.3 0 0 1 4.3 4.3c0 3.6-2.9 6.7-8.5 10.9ZM7 9.1c0-.9.7-1.6 1.6-1.6" },
  // A shield with a cross: private, protected help.
  assistance: { tone: "M12 3 4.5 5.8v5.6c0 4.6 3.1 8 7.5 9.6 4.4-1.6 7.5-5 7.5-9.6V5.8Z", line: "M12 3 4.5 5.8v5.6c0 4.6 3.1 8 7.5 9.6 4.4-1.6 7.5-5 7.5-9.6V5.8ZM12 8.6v5.8M9.1 11.5h5.8" },
  // Two people: time and skills given together.
  volunteer: { tone: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z", line: "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3.5 19.5v-1A4.5 4.5 0 0 1 8 14h2a4.5 4.5 0 0 1 4.5 4.5v1M15.5 5.3a3 3 0 0 1 0 5.4M18 14.3a4.5 4.5 0 0 1 2.5 4.2v1" },
  contact: { tone: "M4.5 5.5h15A1.5 1.5 0 0 1 21 7v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V7a1.5 1.5 0 0 1 1.5-1.5Z", line: "M4.5 5.5h15A1.5 1.5 0 0 1 21 7v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V7a1.5 1.5 0 0 1 1.5-1.5ZM3.5 7.5l8.5 6 8.5-6" },
  phone: { tone: "M6.6 3.5h2.6l1.4 4-1.9 1.4a11 11 0 0 0 5.4 5.4l1.4-1.9 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z", line: "M6.6 3.5h2.6l1.4 4-1.9 1.4a11 11 0 0 0 5.4 5.4l1.4-1.9 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z" },
  message: { tone: "M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5Z", line: "M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5ZM8 8.5h8M8 12h5" },
  // An open book: learning, Qur'an and school education.
  education: { tone: "M12 7c3-2 6-2.5 9-1.5v12c-3-1-6-.5-9 1.5Z", line: "M12 7c-3-2-6-2.5-9-1.5v12c3-1 6-.5 9 1.5 3-2 6-2.5 9-1.5v-12C18 4.5 15 5 12 7ZM12 7v12" },
  // A calendar with a tick: a private, chosen reminder.
  calendar: { tone: "M4 7a1.5 1.5 0 0 1 1.5-1.5h13A1.5 1.5 0 0 1 20 7v2.5H4Z", line: "M5.5 5.5h13A1.5 1.5 0 0 1 20 7v11.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5V7a1.5 1.5 0 0 1 1.5-1.5ZM4 9.5h16M8 3.5v4M16 3.5v4M9 15l2 2 4-4" },
};

export function ActionIcon({ kind = "arrow" }: { kind?: ActionIconKind }) {
  const icon = icons[kind];
  return (
    <svg className="af-action-icon" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {icon.tone ? <path d={icon.tone} fill="currentColor" fillOpacity=".16" stroke="none" /> : null}
      <path d={icon.line} />
    </svg>
  );
}
