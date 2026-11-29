import { existsSync, readFileSync, readdirSync, statSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

/** Report static assets assigned by Next.js' App Router build manifest.
 *  These are uncompressed on-disk bytes, not network transferred bytes
 *  or measured Core Web Vitals. The totals include inherited route layouts.
 */
function normalizedStaticAsset(value) {
  if (typeof value !== "string") return null;
  // Reject empty segments before stripping _next/ or its leading slash.
  if (value.includes("//")) return null;
  const normalized = value.replace(/^\/?_next\//, "").replace(/^\//, "");
  if (!/^static\/[A-Za-z0-9_./-]+\.(?:js|css)$/.test(normalized)) return null;
  // Distinct manifest strings can resolve to the same on-disk file.
  // Reject dot and empty segments so one resource is never counted twice.
  if (normalized.split("/").some(segment => !segment || segment === "." || segment === "..")) return null;
  return normalized;
}

function measuredBytes(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Invalid ${label} size`);
  return value;
}

/** Route groups are filesystem-only segments, never public URL components. */
function publicLabelForAppPage(page) {
  const segments = page.slice(1, -"/page".length).split("/")
    .filter(segment => segment && !/^\([A-Za-z0-9_.-]+\)$/.test(segment));
  return segments.length ? "/" + segments.join("/") : "/";
}

export function summarizeAppRouteBundles(pages, byteSize) {
  if (!pages || typeof pages !== "object" || Array.isArray(pages)) {
    throw new Error("Next.js app build manifest has no valid pages map");
  }
  const routePages = Object.keys(pages).filter(key => key.endsWith("/page"));
  if (!routePages.length) throw new Error("No App Router page entries found in the build manifest");
  if (routePages.some(page => !validAppPage(page))) throw new Error("Unsafe App Router page path");
  if (routePages.some(page => !Array.isArray(pages[page]))) {
    throw new Error("Invalid App Router page asset list");
  }
  if (Object.entries(pages).some(([entry, assets]) =>
    entry.endsWith("/layout") && !Array.isArray(assets))) {
    throw new Error("Invalid App Router layout asset list");
  }
  // An invalid element type means the manifest is corrupt. Silently skipping
  // it would report fewer bytes than the page or inherited layout requires.
  if (routePages.some(page => pages[page].some(asset => typeof asset !== "string"))) {
    throw new Error("Invalid App Router page asset entry");
  }
  if (Object.entries(pages).some(([entry, assets]) =>
    entry.endsWith("/layout") && assets.some(asset => typeof asset !== "string"))) {
    throw new Error("Invalid App Router layout asset entry");
  }

  return routePages.map(page => {
    const parts = page.split("/").filter(Boolean);
    const inherited = ["/layout"];
    for (let index = 0; index < parts.length - 1; index += 1) {
      inherited.push(`/${parts.slice(0, index + 1).join("/")}/layout`);
    }
    const assets = new Set();
    for (const entry of [...inherited, page]) {
      if (entry.endsWith("/layout") && Object.hasOwn(pages, entry) && !Array.isArray(pages[entry])) {
        throw new Error("Invalid App Router layout asset list");
      }
      for (const raw of pages[entry] ?? []) {
        const normalized = normalizedStaticAsset(raw);
        // Legacy builds may list non-JS/CSS resources (for example fonts),
        // which are intentionally excluded. A malformed JS/CSS reference,
        // however, must fail closed instead of shrinking the reported bytes.
        if (!normalized && /\.(?:js|css)(?:[?#]|$)/iu.test(raw)) {
          throw new Error("Unsafe App Router bundle asset path");
        }
        if (normalized) assets.add(normalized);
      }
    }
    const resources = [...assets].map(asset => ({ asset, bytes: measuredBytes(byteSize(asset), "bundle") }));
    const jsBytes = measuredBytes(resources.filter(item => item.asset.endsWith(".js")).reduce((n, item) => n + item.bytes, 0), "JavaScript total");
    const cssBytes = measuredBytes(resources.filter(item => item.asset.endsWith(".css")).reduce((n, item) => n + item.bytes, 0), "CSS total");
    return {
      route: publicLabelForAppPage(page),
      entries: resources.length,
      jsBytes,
      cssBytes,
      totalBytes: measuredBytes(jsBytes + cssBytes, "route total"),
    };
  }).sort((a, b) => b.totalBytes - a.totalBytes || a.route.localeCompare(b.route));
}


/**
 * Without app-build-manifest.json, aggregate assets remain unattributed.
 * Separate client-reference evidence is reported independently for JS and CSS.
 */
export function summarizeUnattributedAppAssets(appPaths, assets) {
  if (!appPaths || typeof appPaths !== "object" || Array.isArray(appPaths)) {
    throw new Error("Next.js App Router path manifest is unavailable");
  }
  const appPageEntries = pageRouteEntries(appPaths)
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([appPath, route]) => ({ appPath, route }));
  const routes = [...new Set(appPageEntries.map(({ route }) => route))].sort();
  if (!routes.length) throw new Error("No App Router pages found in the path manifest");
  if (!Array.isArray(assets) || assets.some(asset => !asset || typeof asset.path !== "string" ||
      !Number.isSafeInteger(asset.bytes) || asset.bytes < 0)) {
    throw new Error("Invalid aggregate asset size or path");
  }
  if (assets.some(({ path }) => !path || path.startsWith("/") ||
      /[\\?#:\s\u0000-\u001F\u007F]/u.test(path) ||
      path.split("/").some(segment => !segment || segment === "." || segment === ".."))) {
    throw new Error("Invalid aggregate asset path");
  }
  if (new Set(assets.map(asset => asset.path)).size !== assets.length) {
    throw new Error("Duplicate aggregate asset path");
  }
  const jsBytes = measuredBytes(assets.filter(asset => asset.path.endsWith(".js")).reduce((sum, asset) => sum + asset.bytes, 0), "JavaScript total");
  const cssBytes = measuredBytes(assets.filter(asset => asset.path.endsWith(".css")).reduce((sum, asset) => sum + asset.bytes, 0), "CSS total");
  return {
    metric: "unattributed-uncompressed-build-assets",
    routeAttributionAvailable: false,
    routeCount: routes.length,
    routes,
    appPageEntries,
    aggregate: { jsBytes, cssBytes, totalBytes: measuredBytes(jsBytes + cssBytes, "aggregate total"), assetCount: assets.length },
  };
}

const isRecord = value => value !== null && typeof value === "object" && !Array.isArray(value);

// Public route labels from generated manifests are URL paths, not external
// locations, query strings or aliases for other directory levels.
function validPublicRoute(route) {
  if (typeof route !== "string" || !route.startsWith("/")) return false;
  // A second decoding layer could conceal separators or dot segments.
  if (/%25/i.test(route)) return false;
  // Inspect both forms: encoded separators or dot segments must not disguise
  // another directory level in an untrusted generated route manifest.
  let decoded;
  try { decoded = decodeURIComponent(route); }
  catch { return false; }
  // An encoded slash embedded within a segment must not invent a route level.
  if (decoded.split("/").length !== route.split("/").length) return false;
  return [route, decoded].every(value => value.startsWith("/") &&
    !value.includes("//") && !/[?#\\\s\u0000-\u001F\u007F]/u.test(value) &&
    !value.split("/").some(segment => segment === "." || segment === ".."));
}

function pageRouteEntries(appPaths) {
  const pages = Object.entries(appPaths).filter(([page]) => page.endsWith("/page"));
  if (pages.some(([page]) => !validAppPage(page))) throw new Error("Unsafe App Router page path");
  if (pages.some(([, route]) => !validPublicRoute(route))) {
    throw new Error("Invalid App Router page route");
  }
  return pages;
}

/** Parse the generated JSON assignment as data. Never execute build JavaScript. */
export function parseClientReferenceManifest(source, appPath) {
  const assignment = /^\s*globalThis\.__RSC_MANIFEST\s*=\s*globalThis\.__RSC_MANIFEST\s*\|\|\s*\{\s*\}\s*;\s*globalThis\.__RSC_MANIFEST\[("(?:\\.|[^"\\])*")\]\s*=\s*(\{[\s\S]*\})\s*;?\s*$/u.exec(source);
  if (!assignment) throw new Error("Unsupported client-reference JSON assignment");
  if (JSON.parse(assignment[1]) !== appPath) throw new Error("Client-reference page identity mismatch");
  const manifest = JSON.parse(assignment[2]);
  if (!isRecord(manifest.entryCSSFiles)) throw new Error("Client-reference CSS map is invalid");
  return manifest;
}

function validAppPage(page) {
  return /^\/[A-Za-z0-9_()[\].@/-]*page$/u.test(page) && page.endsWith("/page") &&
    !page.includes("//") && !page.split("/").some(segment => segment === "." || segment === "..");
}

/** Assigned on-disk CSS only: exclude sibling/error entries and unmeasured JS. */
export function summarizeClientReferenceCss(appPaths, readManifest, byteSize) {
  if (!isRecord(appPaths)) throw new Error("App Router path manifest is unavailable");
  const pages = pageRouteEntries(appPaths);
  if (!pages.length) throw new Error("No App Router page entries");
  const sizes = new Map();
  return pages.map(([page, route]) => {
    if (!validAppPage(page)) throw new Error("Unsafe App Router page path");
    const manifest = parseClientReferenceManifest(readManifest(page), page);
    // Validate the complete manifest before attributing a subset of its CSS.
    // An unrelated malformed entry must not yield a successful audit report.
    const cssByEntry = new Map();
    for (const [key, styles] of Object.entries(manifest.entryCSSFiles)) {
      if (!Array.isArray(styles)) throw new Error("Invalid client-reference CSS entries");
      const paths = styles.map(style => {
        if (!isRecord(style) || style.inlined !== false) throw new Error("Unsupported or inline CSS entry");
        const asset = normalizedStaticAsset(style.path);
        if (!asset || !asset.endsWith(".css")) throw new Error("Unsafe client-reference CSS asset path");
        return asset;
      });
      cssByEntry.set(key, paths);
    }
    const parts = page.slice(1).split("/");
    const entries = ["/layout", ...parts.slice(0, -1).map((_, index) =>
      "/" + parts.slice(0, index + 1).join("/") + "/layout"), page];
    if (page === "/_global-error/page") entries.push("/global-error");
    if (page === "/_not-found/page") entries.push("/not-found");
    const assets = new Set();
    let matchedEntries = 0;
    for (const entry of entries) {
      const keys = [...cssByEntry.keys()].filter(key => key.endsWith("/app" + entry));
      if (keys.length > 1) throw new Error("Ambiguous client-reference CSS entries");
      if (!keys.length) continue; // Server-only pages need not have their own CSS entry.
      matchedEntries += 1;
      for (const asset of cssByEntry.get(keys[0])) assets.add(asset);
    }
    if (!matchedEntries) throw new Error("No matching client-reference CSS entries");
    let cssBytes = 0;
    for (const asset of assets) {
      if (!sizes.has(asset)) {
        const bytes = byteSize(asset);
        if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("Invalid CSS asset size");
        sizes.set(asset, bytes);
      }
      cssBytes = measuredBytes(cssBytes + sizes.get(asset), "CSS total");
    }
    return { route, appPath: page, cssBytes, stylesheetCount: assets.size };
  }).sort((a, b) => b.cssBytes - a.cssBytes || a.appPath.localeCompare(b.appPath));
}

/** Next16 manifest-assigned JS, including shared runtime; not network loading. */
export function summarizeClientReferenceJs(appPaths, readManifest, rootMainFiles, byteSize) {
  if (!isRecord(appPaths)) throw new Error("App Router path manifest is unavailable");
  if (!Array.isArray(rootMainFiles)) throw new Error("Invalid shared JavaScript list");
  const pages = pageRouteEntries(appPaths);
  if (!pages.length) throw new Error("No App Router page entries");
  const sizes = new Map();
  const scriptPath = value => {
    const asset = normalizedStaticAsset(value);
    if (!asset || !asset.endsWith(".js")) throw new Error("Unsafe JavaScript asset path");
    return asset;
  };
  const shared = rootMainFiles.map(scriptPath);
  return pages.map(([page, route]) => {
    if (!validAppPage(page)) throw new Error("Unsafe App Router page path");
    const manifest = parseClientReferenceManifest(readManifest(page), page);
    if (!isRecord(manifest.entryJSFiles)) throw new Error("Invalid client-reference JavaScript map");
    // Inherit the root and ancestor layouts, not unrelated sibling pages.
    const parts = page.slice(1).split("/");
    const routeEntries = ["/layout", ...parts.slice(0, -1).map((_, index) =>
      "/" + parts.slice(0, index + 1).join("/") + "/layout"), page];
    if (page === "/_global-error/page") routeEntries.push("/global-error");
    if (page === "/_not-found/page") routeEntries.push("/not-found");
    const matched = new Set();
    const assets = new Set(shared);
    for (const [key, scripts] of Object.entries(manifest.entryJSFiles)) {
      if (!Array.isArray(scripts)) throw new Error("Invalid client-reference JavaScript entries");
      const paths = scripts.map(scriptPath); // Check unmatched entries too; malformed manifests fail closed.
      const entry = routeEntries.find(routeEntry => key.endsWith("/app" + routeEntry));
      if (!entry) continue;
      if (matched.has(entry)) throw new Error("Ambiguous client-reference JavaScript entries");
      matched.add(entry);
      for (const script of paths) assets.add(script);
    }
    // A nonempty map with only sibling/error entries cannot establish this
    // route's assignment. Shared runtime alone must not disguise the mismatch.
    if (Object.keys(manifest.entryJSFiles).length && !matched.size) {
      throw new Error("No matching client-reference JavaScript entries");
    }
    let jsBytes = 0;
    for (const asset of assets) {
      if (!sizes.has(asset)) {
        const bytes = byteSize(asset);
        if (!Number.isSafeInteger(bytes) || bytes < 0) throw new Error("Invalid JavaScript asset size");
        sizes.set(asset, bytes);
      }
      jsBytes = measuredBytes(jsBytes + sizes.get(asset), "JavaScript total");
    }
    return { route, appPath: page, jsBytes, scriptCount: assets.size };
  }).sort((a, b) => b.jsBytes - a.jsBytes || a.appPath.localeCompare(b.appPath));
}

function walkBuildAssets(directory, root = directory) {
  if (!existsSync(directory)) throw new Error("Next.js static asset directory is missing");
  const directoryStat = lstatSync(directory);
  if (directoryStat.isSymbolicLink()) throw new Error("Symbolic links are not supported in static build assets");
  if (!directoryStat.isDirectory()) throw new Error("Next.js static asset path is not a directory");
  return readdirSync(directory, { withFileTypes: true }).flatMap(item => {
    const path = join(directory, item.name);
    if (item.isSymbolicLink()) throw new Error("Symbolic links are not supported in static build assets");
    if (item.isDirectory()) return walkBuildAssets(path, root);
    if (!item.isFile() || !/\.(js|css)$/.test(item.name)) return [];
    return [{ path: path.slice(root.length + 1).replaceAll("\\", "/"), bytes: statSync(path).size }];
  });
}

/** Check each generated static path segment; statSync follows symlinks silently. */
function legacyStaticAssetBytes(buildDir, asset) {
  let current = buildDir;
  let stat;
  for (const segment of asset.split("/")) {
    current = join(current, segment);
    stat = lstatSync(current);
    if (stat.isSymbolicLink()) {
      throw new Error("Symbolic links are not supported in static build assets");
    }
  }
  if (!stat?.isFile()) throw new Error("Next.js static asset path is not a file");
  return measuredBytes(stat.size, "bundle");
}

/** Gzip level-9 size of a generated static asset, with the same no-symlink rule as
 *  legacyStaticAssetBytes. An estimate of compressed size, not CDN/brotli transfer bytes. */
export function gzipStaticAssetBytes(buildDir, asset, cache = new Map()) {
  if (cache.has(asset)) return cache.get(asset);
  let current = buildDir;
  let stat;
  for (const segment of asset.split("/")) {
    current = join(current, segment);
    stat = lstatSync(current);
    if (stat.isSymbolicLink()) {
      throw new Error("Symbolic links are not supported in static build assets");
    }
  }
  if (!stat?.isFile()) throw new Error("Next.js static asset path is not a file");
  const bytes = measuredBytes(gzipSync(readFileSync(current), { level: 9 }).length, "compressed bundle");
  cache.set(asset, bytes);
  return bytes;
}

/** Inspect each generated client-reference segment without following symlinks.
 * A missing file preserves the normal unavailable-attribution fallback.
 * A broken link must not silently masquerade as a missing manifest.
 */
function clientReferenceManifestExists(buildDir, page) {
  const segments = ["server", "app", ...page.slice(1).split("/")];
  segments[segments.length - 1] += "_client-reference-manifest.js";
  let current = buildDir;
  for (let index = 0; index < segments.length; index += 1) {
    current = join(current, segments[index]);
    let entry;
    try { entry = lstatSync(current); }
    catch (error) {
      if (error?.code === "ENOENT") return false;
      throw error;
    }
    if (entry.isSymbolicLink()) {
      throw new Error("Symbolic links are not supported in client-reference manifests");
    }
    if (index === segments.length - 1 ? !entry.isFile() : !entry.isDirectory()) {
      throw new Error("Invalid client-reference manifest path");
    }
  }
  return true;
}

/** Missing optional metadata may fall back; linked or non-file metadata may not. */
function buildMetadataExists(path) {
  let entry;
  try { entry = lstatSync(path); }
  catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
  if (entry.isSymbolicLink()) throw new Error("Symbolic links are not supported in build metadata");
  if (!entry.isFile()) throw new Error("Build metadata path is not a file");
  return true;
}

function run() {
  const buildDir = join(process.cwd(), ".next");
  if (existsSync(buildDir) && lstatSync(buildDir).isSymbolicLink()) {
    throw new Error("Symbolic links are not supported in static build assets");
  }
  const manifestPath = join(buildDir, "app-build-manifest.json");
  const compressed = process.argv.includes("--compressed");
  const gzipCache = new Map();
  const gzipBytes = asset => gzipStaticAssetBytes(buildDir, asset, gzipCache);
  let result;
  if (buildMetadataExists(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    result = {
      metric: "manifest-assigned-uncompressed-bytes",
      routeAttributionAvailable: true,
      routes: summarizeAppRouteBundles(manifest.pages, asset => {
        return legacyStaticAssetBytes(buildDir, asset);
      }),
    };
    if (compressed) {
      result.compressedMetric = "manifest-assigned-gzip-bytes";
      result.routesGzip = summarizeAppRouteBundles(manifest.pages, gzipBytes);
    }
  } else {
    const routesPath = join(buildDir, "app-path-routes-manifest.json");
    if (!buildMetadataExists(routesPath)) throw new Error("App Router route path manifest missing after build");
    const appPaths = JSON.parse(readFileSync(routesPath, "utf8"));
    result = summarizeUnattributedAppAssets(appPaths, walkBuildAssets(join(buildDir, "static")));
    const pages = Object.keys(appPaths).filter(page => page.endsWith("/page"));
    // Validate before constructing any filesystem path from build metadata.
    if (pages.some(page => !validAppPage(page))) throw new Error("Unsafe App Router page path");
    const clientPath = page => join(buildDir, "server", "app", page.slice(1) + "_client-reference-manifest.js");
    result.jsRouteAttributionAvailable = false;
    // Validate every page, even when an earlier manifest is absent.
    // Array.every would otherwise skip a symlink in a later route.
    result.cssRouteAttributionAvailable = pages.map(page => clientReferenceManifestExists(buildDir, page)).every(Boolean);
    if (result.cssRouteAttributionAvailable) {
      result.cssMetric = "client-reference-assigned-uncompressed-css-bytes";
      result.cssRoutes = summarizeClientReferenceCss(appPaths,
        page => readFileSync(clientPath(page), "utf8"), asset => legacyStaticAssetBytes(buildDir, asset));
      if (compressed) {
        result.cssGzipMetric = "client-reference-assigned-gzip-css-bytes";
        result.cssRoutesGzip = summarizeClientReferenceCss(appPaths,
          page => readFileSync(clientPath(page), "utf8"), gzipBytes);
      }
      const buildManifestPath = join(buildDir, "build-manifest.json");
      result.jsRouteAttributionAvailable = buildMetadataExists(buildManifestPath) && pages.every(page =>
        Object.hasOwn(parseClientReferenceManifest(readFileSync(clientPath(page), "utf8"), page), "entryJSFiles"));
      if (result.jsRouteAttributionAvailable) {
        const buildManifest = JSON.parse(readFileSync(buildManifestPath, "utf8"));
        result.jsMetric = "client-reference-assigned-uncompressed-js-bytes";
        result.jsRoutes = summarizeClientReferenceJs(appPaths,
          page => readFileSync(clientPath(page), "utf8"), buildManifest.rootMainFiles,
          asset => legacyStaticAssetBytes(buildDir, asset));
        if (compressed) {
          result.jsGzipMetric = "client-reference-assigned-gzip-js-bytes";
          result.jsRoutesGzip = summarizeClientReferenceJs(appPaths,
            page => readFileSync(clientPath(page), "utf8"), buildManifest.rootMainFiles, gzipBytes);
        }
      }
    }
  }
  if (process.argv.includes("--json")) {
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return;
  }
  if (result.routeAttributionAvailable) {
    process.stdout.write(`App Router manifest attribution: ${result.routes.length} pages (uncompressed bytes)\n`);
    for (const row of result.routes.slice(0, 20)) {
      process.stdout.write(`${row.route.padEnd(46)} JS ${String(row.jsBytes).padStart(9)}  CSS ${String(row.cssBytes).padStart(9)}  assets ${row.entries}\n`);
    }
  } else {
    process.stdout.write(`App Router pages: ${result.routeCount}; legacy app-build-manifest attribution unavailable in this build.\n`);
    process.stdout.write(`Aggregate JS: ${result.aggregate.jsBytes} bytes; CSS: ${result.aggregate.cssBytes} bytes; ${result.aggregate.assetCount} files.\n`);
    process.stdout.write("Aggregate assets must not be interpreted as per-route bundle sizes.\n");
    if (result.cssRouteAttributionAvailable) {
      process.stdout.write(`Client-reference CSS attribution: ${result.cssRoutes.length} page entries (uncompressed assigned bytes).\n`);
      for (const row of result.cssRoutes.slice(0, 20)) {
        process.stdout.write(`${row.route.padEnd(46)} CSS ${String(row.cssBytes).padStart(9)}  stylesheets ${row.stylesheetCount}\n`);
      }
    } else {
      process.stdout.write("Per-route CSS attribution unavailable: client-reference manifests are incomplete.\n");
    }
    if (result.jsRouteAttributionAvailable) {
      process.stdout.write(`Client-reference JavaScript attribution: ${result.jsRoutes.length} page entries (uncompressed assigned bytes; includes shared runtime).\n`);
      for (const row of result.jsRoutes.slice(0, 20)) {
        process.stdout.write(`${row.route.padEnd(46)} JS ${String(row.jsBytes).padStart(9)}  scripts ${row.scriptCount}\n`);
      }
    } else {
      process.stdout.write("Per-route JavaScript attribution unavailable: shared build or entryJSFiles evidence is incomplete.\n");
    }
    for (const asset of walkBuildAssets(join(buildDir, "static")).filter(item => item.path.endsWith(".js")).sort((a,b) => b.bytes-a.bytes).slice(0,12)) {
      process.stdout.write(`Static JS contributor ${asset.bytes} bytes: ${asset.path}\n`);
    }
  }
  if (compressed) {
    const rows = result.routesGzip ?? result.jsRoutesGzip ?? [];
    const cssRows = result.cssRoutesGzip ?? [];
    if (cssRows.length > 0) {
      process.stdout.write(`Gzip (level 9) CSS attribution: ${cssRows.length} page entries (estimate; client-reference stylesheets).\n`);
      for (const row of [...cssRows].sort((a, b) => b.cssBytes - a.cssBytes).slice(0, 20)) {
        process.stdout.write(`${row.route.padEnd(46)} CSS gzip ${String(row.cssBytes).padStart(9)}\n`);
      }
    }
    process.stdout.write(`Gzip (level 9) JavaScript attribution: ${rows.length} page entries (estimate; includes shared runtime).\n`);
    for (const row of [...rows].sort((a, b) => b.jsBytes - a.jsBytes).slice(0, 20)) {
      process.stdout.write(`${row.route.padEnd(46)} JS gzip ${String(row.jsBytes).padStart(9)}\n`);
    }
  }
  process.stdout.write("Not measured transfer size, LCP, INP, or Core Web Vitals.\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The consumer may close a pipe before flushing; only EPIPE is cancellation.
  process.stdout.on("error", error => {
    if (error.code === "EPIPE") return;
    process.stderr.write(`Unable to write route report: ${error.message}\n`);
    process.exitCode = 1;
  });
  try { run(); }
  catch (error) { process.stderr.write(String(error instanceof Error ? error.message : error) + "\n"); process.exitCode = 1; }
}
