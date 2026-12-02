import Image from "next/image";
import { getPublicImageDimensions } from "@/lib/public-image-dimensions";
import { isValidPlaceholder } from "@/lib/image-placeholder-validate";
import { canRenderPublicMedia, getPublicImageOptimizationUrl, getRelativePublicMediaUrl, resolvePublicMediaUrl } from "@/lib/public-media";
import { managedImageSrcSet } from "@/lib/managed-image-variants";

type PublicMediaAsset = {
  id: string;
  kind: "IMAGE" | "VIDEO" | "DOCUMENT" | "EXTERNAL_VIDEO";
  title: string | null;
  publicUrl: string | null;
  externalUrl: string | null;
  altText: string | null;
  caption: string | null;
  sourceYear: number | null;
  width?: number | null;
  height?: number | null;
  placeholder?: string | null;
};

type PublicMediaProps = {
  asset: PublicMediaAsset;
  priority?: boolean;
  sizes?: string;
};

const defaultResponsiveSizes = "(max-width: 700px) 100vw, (max-width: 1200px) 70vw, 900px";

export function PublicMedia({ asset, priority = false, sizes = defaultResponsiveSizes }: PublicMediaProps) {
  // Runtime records can be malformed even when TypeScript callers are correct.
  // Reject them before reading public URLs, optional labels or media-kind branches.
  if (!asset ||
      !["id", "kind", "title", "publicUrl", "externalUrl", "altText", "caption", "sourceYear"]
        .every(key => Object.hasOwn(asset, key)) ||
      typeof asset.id !== "string" || !asset.id.trim() ||
      !["IMAGE", "VIDEO", "DOCUMENT", "EXTERNAL_VIDEO"].includes(asset.kind) ||
      [asset.title, asset.publicUrl, asset.externalUrl, asset.altText, asset.caption].some(
        field => field != null && typeof field !== "string",
      ) ||
      (asset.sourceYear != null && (!Number.isSafeInteger(asset.sourceYear) || asset.sourceYear < 1))) {
    return null;
  }
  if (!canRenderPublicMedia(asset)) return null;
  const url = resolvePublicMediaUrl(asset);
  if (!url) return null;

  if (asset.kind === "IMAGE") {
    const caption = asset.caption?.trim();
    // The figcaption below already says this; repeating it as alt text makes screen readers read it twice.
    const imageAlt = caption && caption.toLowerCase() === (asset.altText ?? "").trim().toLowerCase() ? "" : asset.altText ?? "";
    const { width, height } = getPublicImageDimensions(asset);
    const optimizedUrl = getPublicImageOptimizationUrl(url);
    const srcSet = managedImageSrcSet(getRelativePublicMediaUrl(url) ?? "", asset.width, asset.height);
    // Only reached after canRenderPublicMedia, so the preview never outlives publication.
    const blurDataURL = asset.placeholder && isValidPlaceholder(asset.placeholder) ? asset.placeholder : undefined;
    const image = optimizedUrl ? (
      <Image
        src={optimizedUrl}
        alt={imageAlt}
        width={width}
        height={height}
        sizes={sizes}
        preload={priority}
        loading={priority ? undefined : "lazy"}
        decoding="async"
        placeholder={blurDataURL ? "blur" : "empty"}
        blurDataURL={blurDataURL}
      />
    ) : (
      // Revocable managed images and reviewed external assets stay direct.
      // Never place consent-gated bytes in the shared optimizer cache.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        srcSet={srcSet}
        sizes={srcSet ? sizes : undefined}
        alt={imageAlt}
        width={width}
        height={height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
      />
    );

    return (
      <figure className="v2-media-item">
        {/* Static artwork is optimized; managed and external media use direct reviewed sources. */}
        {image}
        {(caption || asset.sourceYear) && (
          <figcaption>{caption}{caption && asset.sourceYear ? " · " : ""}{asset.sourceYear ?? ""}</figcaption>
        )}
      </figure>
    );
  }

  if (asset.kind === "VIDEO") {
    return (
      <figure className="v2-media-item">
        <video controls preload="none" playsInline aria-label={asset.title ?? asset.caption ?? "Amaana Foundation video"}>
          <source src={url} />
        </video>
        {(asset.caption || asset.sourceYear) && (
          <figcaption>{asset.caption}{asset.caption && asset.sourceYear ? " · " : ""}{asset.sourceYear ?? ""}</figcaption>
        )}
      </figure>
    );
  }

  // Whitespace-only editorial fields must not suppress accessible source labels.
  const displayTitle = asset.title?.trim() || asset.caption?.trim();
  const linkTitle = displayTitle || "approved source";
  return (
    <article className="v2-media-link">
      <small>{asset.kind === "DOCUMENT" ? "Document" : "Video"}{asset.sourceYear ? ` · ${asset.sourceYear}` : ""}</small>
      <h3>{displayTitle || "View approved source"}</h3>
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open approved source: ${linkTitle} (new tab)`}>Open approved source ↗</a>
    </article>
  );
}
