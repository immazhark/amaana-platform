import "server-only";
import sharp from "sharp";
import { MANAGED_IMAGE_PIXEL_LIMIT, MANAGED_IMAGE_WIDTHS } from "./managed-image-variants";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MAX_ACTIVE = 2;
// A gallery page asks for a dozen or more thumbnails at once and a cold render takes 0.7 to 3 s, so a shallow queue with a
// 5 s wait returned 503s the browser does not retry. Only MAX_ACTIVE renders hold image bytes; waiters are bare closures.
const MAX_WAITING = 32;
const WAIT_MS = 20_000;
let active = 0;
const waiting: Array<() => void> = [];

// Per process, bound concurrent source reads/decodes and the waiting queue.
// A timed-out request is removed, not left to start work later.
export async function withManagedImageSlot<T>(work: () => Promise<T>): Promise<T> {
  if (active < MAX_ACTIVE) active++;
  else {
    if (waiting.length >= MAX_WAITING) throw new Error("Managed image renderer busy");
    await new Promise<void>((resolve, reject) => {
      const enter = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => {
        const index = waiting.indexOf(enter);
        if (index >= 0) waiting.splice(index, 1);
        reject(new Error("Managed image renderer busy"));
      }, WAIT_MS);
      waiting.push(enter);
    });
  }
  try { return await work(); }
  finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export async function renderManagedImage(bytes: Uint8Array, contentType: string, width: number): Promise<Buffer> {
  const expected = { "image/jpeg": "jpeg", "image/png": "png", "image/webp": "webp" }[contentType as "image/jpeg" | "image/png" | "image/webp"];
  if (!expected || !(MANAGED_IMAGE_WIDTHS as readonly number[]).includes(width) || bytes.byteLength < 1 || bytes.byteLength > MAX_BYTES) {
    throw new Error("Invalid managed image rendition input");
  }
  const image = sharp(bytes, { limitInputPixels: MANAGED_IMAGE_PIXEL_LIMIT, failOn: "warning", animated: false });
  const metadata = await image.metadata();
  if (metadata.format !== expected || !metadata.width || !metadata.height || (metadata.pages ?? 1) !== 1 ||
      metadata.width > MANAGED_IMAGE_PIXEL_LIMIT / metadata.height) throw new Error("Invalid managed image rendition source");
  // No enlargement, no metadata, no persisted rendition or shared cache.
  const output = await image.rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).timeout({ seconds: 5 }).toBuffer();
  if (!output.length || output.length > MAX_OUTPUT_BYTES) throw new Error("Managed image rendition exceeds byte limit");
  return output;
}

// Rendered-bytes memo, per process. It holds only the output of an already-approved render: the route still checks
// publication and privacy approval in the database on every request before it reads this, so a withdrawn image is
// refused immediately. Objects are uuid-named and immutable; the TTL bounds any staleness anyway.
const RENDITION_TTL_MS = 10 * 60_000;
const RENDITION_MAX_BYTES = 32 * 1024 * 1024;
const renditions = new Map<string, { bytes: Buffer; expires: number }>();
let renditionBytes = 0;

export function cachedRendition(objectKey: string, width: number, now = Date.now()): Buffer | null {
  const key = `${width}:${objectKey}`;
  const entry = renditions.get(key);
  if (!entry) return null;
  renditions.delete(key);
  if (entry.expires <= now) { renditionBytes -= entry.bytes.byteLength; return null; }
  renditions.set(key, entry); // most recently used goes last
  return entry.bytes;
}

export function rememberRendition(objectKey: string, width: number, bytes: Buffer, now = Date.now()) {
  if (bytes.byteLength > MAX_OUTPUT_BYTES) return;
  const key = `${width}:${objectKey}`;
  const previous = renditions.get(key);
  if (previous) { renditionBytes -= previous.bytes.byteLength; renditions.delete(key); }
  renditions.set(key, { bytes, expires: now + RENDITION_TTL_MS });
  renditionBytes += bytes.byteLength;
  for (const [oldest, entry] of renditions) {
    if (renditionBytes <= RENDITION_MAX_BYTES) break;
    renditions.delete(oldest); renditionBytes -= entry.bytes.byteLength;
  }
}

export function clearRenditionCache() { renditions.clear(); renditionBytes = 0; }
