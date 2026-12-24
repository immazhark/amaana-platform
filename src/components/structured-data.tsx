import { normalizeStructuredDataSiteUrl, serializeStructuredData } from "@/lib/structured-data";

export function StructuredData() {
  const siteUrl = normalizeStructuredDataSiteUrl();
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["Organization", "NGO"],
        "@id": `${siteUrl}/#organization`,
        name: "Amaana Foundation",
        alternateName: ["Amaana Foundation Hyderabad", "Amaana"],
        url: siteUrl,
        logo: `${siteUrl}/brand/amaana-mark.svg`,
        // Trust registration date and NGO DARPAN ID: docs/AMAANA_CANONICAL_FACTS.md section 3.
        foundingDate: "2024-02-23",
        identifier: { "@type": "PropertyValue", propertyID: "NGO DARPAN", value: "TS/2024/0403215" },
        email: "amaanafoundation24@gmail.com",
        description: "Amaana Foundation is a Hyderabad-based registered charitable trust supporting verified community needs through relief, education, seasonal programmes and case-led assistance with dignity, transparency and accountability.",
        address: {
          "@type": "PostalAddress",
          addressLocality: "Hyderabad",
          addressRegion: "Telangana",
          addressCountry: "IN",
        },
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "general enquiries",
            email: "amaanafoundation24@gmail.com",
          areaServed: "IN",
          availableLanguage: ["en"],
        },
        sameAs: [
          "https://www.instagram.com/amaanafoundation/",
          "https://www.facebook.com/amaanafoundation24/",
          "https://www.youtube.com/@amaanafoundation",
          "https://www.google.com/maps?cid=10747041317484712790",
        ],
      },
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url: siteUrl,
        name: "Amaana Foundation",
        publisher: { "@id": `${siteUrl}/#organization` },
        inLanguage: "en-IN",
      },
    ],
  };

  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeStructuredData(data) }} />;
}
