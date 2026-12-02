import Link from "next/link";
import { ActionIcon, type ActionIconKind } from "./action-icon";
import styles from "./participation-card.module.css";
import { isPrivateRoute } from "@/lib/public-routing";

export type ParticipationPath = { marker: string; icon?: ActionIconKind; title: string; copy: string; action: string; href: string };
/** Only reviewed in-site routes and explicit secure contact destinations may navigate. */
function isSafeParticipationHref(href: unknown): href is string {
  if (typeof href !== "string" || !href || href.length > 2048 || href !== href.trim() || /[\u0000-\u001f\u007f]/.test(href)) return false;
  if (href.startsWith("/")) return /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(href) && !isPrivateRoute(href);
  if (/^mailto:/i.test(href)) {
    const mail = /^mailto:([^?#]+)(?:\?[^#]*)?$/i.exec(href);
    // Enforce an addressed email and reject encoded CR/LF even when nested.
    const address = mail?.[1];
    return typeof address === "string" && /^[^@\s:/?#\\]+@[a-z0-9.-]+$/i.test(address) &&
      !/%(?:25)*0[ad]/i.test(href);
  }
  if (/^tel:/i.test(href)) return /^tel:\+?[0-9][0-9().-]*$/i.test(href);
  if (!/^https:\/\//i.test(href)) return false;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" && Boolean(parsed.hostname) && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

const supportedIcons = new Set<ActionIconKind>([
  "arrow", "work", "support", "assistance", "volunteer", "contact", "phone", "message", "education", "calendar",
]);

export function ParticipationCards({ paths }: { paths: readonly ParticipationPath[] }) {
  if (!Array.isArray(paths)) return null;
  const reviewed = paths.filter(path =>
    path != null && typeof path === "object" && !Array.isArray(path) &&
    ["marker", "title", "copy", "action", "href"].every(field => Object.hasOwn(path, field)) &&
    (!("icon" in path) || Object.hasOwn(path, "icon")) &&
    [path.marker, path.title, path.copy, path.action].every(field => typeof field === "string") &&
    (path.icon == null || supportedIcons.has(path.icon)) &&
    isSafeParticipationHref(path.href),
  );
  return <div className={`v2-intent-grid ${styles.grid}`}>{reviewed.map(path => {
    const content = <><span className={styles.marker} aria-hidden="true">{path.icon ? <ActionIcon kind={path.icon} /> : path.marker}</span><div className={styles.copy}><h3>{path.title}</h3><p>{path.copy}</p></div><span className={styles.action}>{path.action}<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round"/></svg></span></>;
    const className = `v2-intent-card ${styles.card}`;
    // No custom aria-label: a label that differed from the visible title, description and action failed WCAG 2.5.3
    // (axe label-content-name-mismatch, 11 cards). The name now comes from the visible content; only the new-tab note is added.
    const external = /^https:\/\//i.test(path.href);
    const protocolAction = /^(?:mailto:|tel:)/i.test(path.href);
    if (external) return <a className={className} data-contact-kind={path.marker} href={path.href} key={path.marker} target="_blank" rel="noopener noreferrer">{content}<span className="sr-only"> (opens in a new tab)</span></a>;
    if (protocolAction) return <a className={className} data-contact-kind={path.marker} href={path.href} key={path.marker}>{content}</a>;
    return <Link className={className} data-contact-kind={path.marker} href={path.href} key={path.marker}>{content}</Link>;
  })}</div>;
}
