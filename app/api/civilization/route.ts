import { NextRequest, NextResponse } from "next/server";
import {
  buildHistoricalTimeline,
  collectTimelineEntityIds,
  type WikidataEntity,
} from "../../historical-timeline";
import { ATLAS_YEAR_MAX } from "../../map-logic";

// Dataset labels are primary-source identifiers, not necessarily canonical
// Wikipedia titles. Explicit overrides are reviewable and prevent broad search
// from silently choosing a similarly named modern place or unrelated polity.
const TITLE_OVERRIDES: Record<string, string> = {
  Han: "Han dynasty",
  "Eastern Roman Empire": "Byzantine Empire",
  "Empire of Ghana": "Ghana Empire",
  Ghana: "Ghana Empire",
  "Imperial Japan (Fujiwara)": "Heian period",
  Yamato: "Yamato period",
  "Toba Wei": "Northern Wei",
  Ruanruan: "Rouran Khaganate",
  Koguryo: "Goguryeo",
  Paekche: "Baekje",
  "Teotihuacàn": "Teotihuacan",
  "Monte Albàn": "Monte Albán",
  "Huari Empire": "Wari Empire",
  "Tiahuanaco Empire": "Tiwanaku Empire",
  "Chimú Empire": "Chimor",
  "Buyid Emirate": "Buyid dynasty",
  "Buwayhid Emirates": "Buyid dynasty",
  "Dutchy of Benevento": "Duchy of Benevento",
  Burgandy: "Kingdom of Burgundy",
  Basks: "Basques",
  Turingians: "Thuringii",
  Sveves: "Suebi",
  Burgunds: "Burgundians",
  Xixia: "Western Xia",
  "Expansionist Kingdom of Merina": "Merina Kingdom",
  Mascat: "Muscat",
  Maskat: "Muscat",
  "Caloosahatchee cultureure": "Caloosahatchee culture",
  "Eastern North Amercian hunter-gatherers": "Eastern Woodlands",
  "North American Pacifi foraging, hunting and fishing peoples": "Indigenous peoples of the Pacific Northwest Coast",
  "Plateau fichers and hunter gatherers": "Indigenous peoples of the Northwest Plateau",
  "Kwarizm-Shah": "Khwarazmian Empire",
  "Mamluke Sultanate": "Mamluk Sultanate",
  "Khoiasan": "Khoisan",
  "Scottland": "Scotland",
  "Cherookee": "Cherokee",
  "Tlinoit": "Tlingit",
  "Rajastan": "Rajasthan",
  "Emirate of the White Sheep Turks": "Aq Qoyunlu",
  "Ming Chinese Empire": "Ming dynasty",
  "Congo": "Kingdom of Kongo",
  "Mwenemutapa": "Kingdom of Mutapa",
};

type WikiPage = {
  missing?: boolean;
  title?: string;
  extract?: string;
  fullurl?: string;
  revisions?: Array<{ revid?: number; timestamp?: string }>;
  pageprops?: { wikibase_item?: string };
};

type CitationSource = {
  title: string;
  publisher: string;
  url: string;
  note: string;
};

// Wikimedia asks API clients to identify themselves. These headers are not
// authentication; they provide responsible contact/application attribution.
const requestHeaders = {
  Accept: "application/json",
  "User-Agent": "ChronicleAtlas/1.0 (https://chronicle-atlas-first-millennium.mfakhrusy3.chatgpt.site)",
  "Api-User-Agent": "ChronicleAtlas/1.0 (https://chronicle-atlas-first-millennium.mfakhrusy3.chatgpt.site)",
};

async function fetchSummary(title: string) {
  const query = new URLSearchParams({
    action: "query",
    prop: "extracts|info|revisions|pageprops",
    exintro: "1",
    explaintext: "1",
    inprop: "url",
    rvlimit: "1",
    rvprop: "ids|timestamp",
    redirects: "1",
    format: "json",
    formatversion: "2",
    titles: title,
  });
  const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, {
    headers: requestHeaders,
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { query?: { pages?: WikiPage[] } };
  const page = data.query?.pages?.[0];
  if (!page || page.missing || !page.extract) return null;
  return page;
}

async function searchTitle(name: string) {
  const query = new URLSearchParams({
    action: "query",
    list: "search",
    srsearch: `${name} civilization history`,
    srnamespace: "0",
    srlimit: "5",
    format: "json",
  });
  const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, {
    headers: requestHeaders,
  });
  if (!response.ok) return null;
  const data = (await response.json()) as {
    query?: { search?: Array<{ title: string }> };
  };
  return data.query?.search?.[0]?.title ?? null;
}

const PERSPECTIVE_LANGUAGE_GROUPS = [
  [
    ["zhwiki", "Chinese"],
    ["jawiki", "Japanese"],
    ["kowiki", "Korean"],
    ["hiwiki", "Hindi"],
    ["tawiki", "Tamil"],
    ["idwiki", "Indonesian"],
  ],
  [
    ["arwiki", "Arabic"],
    ["fawiki", "Persian"],
    ["trwiki", "Turkish"],
    ["swwiki", "Swahili"],
  ],
  [
    ["ruwiki", "Russian"],
    ["eswiki", "Spanish"],
    ["frwiki", "French"],
    ["dewiki", "German"],
    ["itwiki", "Italian"],
  ],
] as const;

async function fetchWikidataLabels(ids: string[]) {
  if (!ids.length) return {};
  const query = new URLSearchParams({
    action: "wbgetentities",
    ids: ids.slice(0, 50).join("|"),
    props: "labels",
    languages: "en",
    languagefallback: "1",
    format: "json",
    formatversion: "2",
  });
  const response = await fetch(`https://www.wikidata.org/w/api.php?${query}`, {
    headers: requestHeaders,
  });
  if (!response.ok) return {};
  const data = (await response.json()) as {
    entities?: Record<string, { labels?: { en?: { value?: string } } }>;
  };
  return Object.fromEntries(
    Object.entries(data.entities ?? {}).flatMap(([id, entity]) => {
      const label = entity.labels?.en?.value;
      return label ? [[id, label]] : [];
    }),
  );
}

async function fetchStructuredHistory(entityId: string) {
  const response = await fetch(`https://www.wikidata.org/wiki/Special:EntityData/${entityId}.json`, {
    headers: requestHeaders,
  });
  if (!response.ok) return null;
  const data = (await response.json()) as { entities?: Record<string, WikidataEntity> };
  const entity = data.entities?.[entityId];
  if (!entity || entity.id !== entityId) return null;

  const labels = await fetchWikidataLabels(collectTimelineEntityIds(entity));
  const events = buildHistoricalTimeline(entityId, entity, labels);
  const perspectives = PERSPECTIVE_LANGUAGE_GROUPS.flatMap((group) => {
    const available = group.find(([site]) => entity.sitelinks?.[site]?.title);
    if (!available) return [];
    const [site, language] = available;
    const sitelink = entity.sitelinks?.[site];
    const title = sitelink?.title;
    if (!title) return [];
    const languageCode = site.replace(/wiki$/, "");
    return [{
      language,
      title,
      url: sitelink.url ?? `https://${languageCode}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`,
      note: "Additional-language encyclopedia entry point. Its references require the same event-level scrutiny as the English article.",
    }];
  });

  return {
    entityId,
    revision: entity.lastrevid ?? null,
    url: entity.lastrevid
      ? `https://www.wikidata.org/w/index.php?title=${entityId}&oldid=${entity.lastrevid}`
      : `https://www.wikidata.org/wiki/${entityId}`,
    events,
    perspectives,
  };
}

const decodeHtml = (value: string) =>
  value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

const plainText = (html: string) =>
  decodeHtml(
    html
      .replace(/<span class="mw-cite-backlink"[\s\S]*?<\/span>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();

const absoluteCitationUrl = (href: string) => {
  const decoded = decodeHtml(href);
  if (/^https?:\/\//i.test(decoded)) return decoded;
  if (decoded.startsWith("//")) return `https:${decoded}`;
  if (decoded.startsWith("./")) return `https://en.wikipedia.org/wiki/${decoded.slice(2)}`;
  if (decoded.startsWith("/")) return `https://en.wikipedia.org${decoded}`;
  return null;
};

async function fetchLeadCitations(title: string, articleUrl: string): Promise<CitationSource[]> {
  // We resolve the actual citations attached to the lead instead of linking to
  // a generic #References section. The MediaWiki parse API returns controlled
  // article HTML; the deliberately narrow parsing below is not a general HTML
  // sanitizer and its output is never rendered as HTML.
  const query = new URLSearchParams({
    action: "parse",
    page: title,
    prop: "text",
    section: "0",
    redirects: "1",
    disableeditsection: "1",
    format: "json",
    formatversion: "2",
  });
  const response = await fetch(`https://en.wikipedia.org/w/api.php?${query}`, {
    headers: requestHeaders,
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { parse?: { text?: string } };
  const html = data.parse?.text;
  if (!html) return [];
  const normalizedHtml = html.replace(/&#95;|&#x5f;/gi, "_");

  const paragraphs = [...normalizedHtml.matchAll(/<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/gi)];
  const leadParagraph = paragraphs
    .map((match) => match[1])
    .find((paragraph) => plainText(paragraph).length >= 80);
  if (!leadParagraph) return [];

  const paragraphCitationIds = [...leadParagraph.matchAll(/href="[^"]*#(cite_note-[^"]+)"/gi)]
    .map((match) => decodeHtml(match[1]))
    .filter((id, index, items) => items.indexOf(id) === index)
    .slice(0, 6);
  const leadParagraphs = paragraphs.map((match) => match[1]).join(" ");
  const relatedLeadCitationIds = [...leadParagraphs.matchAll(/href="[^"]*#(cite_note-[^"]+)"/gi)]
    .map((match) => decodeHtml(match[1]))
    .filter((id, index, items) => items.indexOf(id) === index)
    .slice(0, 12);
  const leadBeforeReferences = normalizedHtml.split(/<div[^>]+class="[^"]*mw-references-wrap|<ol[^>]+class="[^"]*references/i)[0];
  const contextCitationIds = [...leadBeforeReferences.matchAll(/href="[^"]*#(cite_note-[^"]+)"/gi)]
    .map((match) => decodeHtml(match[1]));
  const citationIds = [...paragraphCitationIds, ...relatedLeadCitationIds, ...contextCitationIds]
    .filter((id, index, items) => items.indexOf(id) === index)
    .slice(0, 24);

  const sources: CitationSource[] = [];
  // The section-0 response sometimes references a note whose <li> lives only
  // in the full article HTML. Load that larger response lazily and at most once.
  let fullArticleHtml: string | null | undefined;
  const loadFullArticleHtml = async () => {
    if (fullArticleHtml !== undefined) return fullArticleHtml;
    const fullQuery = new URLSearchParams({
      action: "parse",
      page: title,
      prop: "text",
      redirects: "1",
      disableeditsection: "1",
      format: "json",
      formatversion: "2",
    });
    const fullResponse = await fetch(`https://en.wikipedia.org/w/api.php?${fullQuery}`, {
      headers: requestHeaders,
    });
    if (!fullResponse.ok) {
      fullArticleHtml = null;
      return fullArticleHtml;
    }
    const fullData = (await fullResponse.json()) as { parse?: { text?: string } };
    fullArticleHtml = fullData.parse?.text?.replace(/&#95;|&#x5f;/gi, "_") ?? null;
    return fullArticleHtml;
  };
  for (const id of citationIds) {
    const citationIsExact = paragraphCitationIds.includes(id);
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const notePattern = new RegExp(`<li[^>]+id="${escapedId}"[^>]*>([\\s\\S]*?)<\\/li>`, "i");
    let note = normalizedHtml.match(notePattern)?.[1];
    if (!note) {
      note = (await loadFullArticleHtml())?.match(notePattern)?.[1];
    }
    if (!note) continue;

    const links = [...note.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
      .map((match) => ({ url: absoluteCitationUrl(match[1]), label: plainText(match[2]) }))
      .filter((link): link is { url: string; label: string } => Boolean(link.url))
      .filter((link) => !link.url.includes(`#cite_ref-`));
    const direct = links.find((link) => !link.url.startsWith("https://en.wikipedia.org/wiki/"))
      ?? links.find((link) => link.url.includes("/wiki/Special:BookSources/"));
    if (!/<cite\b/i.test(note)) continue;
    const citationText = plainText(note).replace(/^\s*↑\s*/, "");
    const url = direct?.url ?? `${articleUrl}#${id}`;
    let publisher = "Wikipedia inline citation";
    if (direct?.url) {
      try {
        publisher = new URL(direct.url).hostname.replace(/^www\./, "");
      } catch {
        publisher = "Linked source";
      }
    }
    const fullTitle = citationText || direct?.label || `Citation ${sources.length + 1}`;
    sources.push({
      title: fullTitle.length > 180 ? `${fullTitle.slice(0, 177).trimEnd()}…` : fullTitle,
      publisher,
      url,
      note: direct
        ? citationIsExact
          ? "Direct source linked by the inline citation attached to this overview paragraph."
          : "Direct source cited in the article's lead or infobox; it is not attached to the displayed paragraph itself."
        : citationIsExact
          ? "Precise inline citation for this overview paragraph; no external full-text link is supplied in the article."
          : "Precise bibliographic citation from the article's lead or infobox; it is not attached to the displayed paragraph itself and has no external full-text link.",
    });
    if (sources.length >= 6) break;
  }

  return sources.filter((source, index, items) => items.findIndex((item) => item.url === source.url) === index);
}

export async function GET(request: NextRequest) {
  const name = request.nextUrl.searchParams.get("name")?.trim();
  const requestedSnapshot = Number(request.nextUrl.searchParams.get("snapshot"));
  const snapshot = Number.isFinite(requestedSnapshot) && requestedSnapshot >= 0 && requestedSnapshot <= ATLAS_YEAR_MAX
    ? Math.floor(requestedSnapshot / 100) * 100
    : 0;
  if (!name || name.length > 120) {
    return NextResponse.json({ error: "A valid civilization name is required." }, { status: 400 });
  }

  const mappedTitle = TITLE_OVERRIDES[name] ?? name;
  let summary = await fetchSummary(mappedTitle);

  if (!summary?.extract) {
    const searchResult = await searchTitle(mappedTitle);
    summary = searchResult ? await fetchSummary(searchResult) : null;
  }

  if (!summary?.extract || !summary.title || !summary.fullurl) {
    // The map itself is still a citable observation when encyclopedic lookup
    // fails. Return the exact snapshot plus methodology rather than an
    // "unavailable" state or an invented historical summary.
    const sourceFilename = `world_${snapshot}.geojson`;
    return NextResponse.json(
      {
        name,
        status: "dataset-record",
        title: name,
        brief:
          name === "Unrecorded region"
            ? `This polygon appears without a usable historical label in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The app preserves the source geometry but does not infer an identity for it.`
            : `${name} is recorded as a named polity, people, or cultural region in the Historical Basemaps ${snapshot === 0 ? "1 BCE" : `${snapshot} CE`} snapshot. The source does not provide enough feature-level bibliography to make a more specific claim here, so this entry is limited to the mapped record itself.`,
        reviewedAt: null,
        chronology: null,
        perspectives: [],
        sources: [
          {
            title: `Archived Historical Basemaps — ${sourceFilename}`,
            publisher: "André Ourednik and contributors",
            url: `/data/${sourceFilename}`,
            note: `Local immutable GeoJSON snapshot containing this mapped label and geometry${snapshot === 0 ? "; the source represents 1 BCE" : ""}.`,
          },
          {
            title: "Local dataset methodology and provenance",
            publisher: "Chronicle Atlas",
            url: "/methodology",
            note: "Locally archived snapshot convention, processing notes, licenses, and upstream attribution.",
          },
          {
            title: "Archived GPL-3.0 dataset license",
            publisher: "Free Software Foundation",
            url: "/data/LICENSE-GPL-3.0.txt",
            note: "Local copy of the license governing the included historical boundary data.",
          },
        ],
      },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    );
  }

  // Overview prose and the event chronology are independent evidence tracks.
  // Fetch them together so opening the inspector does not serialize two
  // Wikimedia round trips. An absent Wikidata item leaves chronology empty;
  // fuzzy entity matching here would be worse than transparently saying that
  // no structured historical date was found.
  const [leadCitations, structuredHistory] = await Promise.all([
    fetchLeadCitations(summary.title, summary.fullurl).catch(() => []),
    summary.pageprops?.wikibase_item
      ? fetchStructuredHistory(summary.pageprops.wikibase_item).catch(() => null)
      : Promise.resolve(null),
  ]);
  const revisionUrl = summary.revisions?.[0]?.revid
    ? `${summary.fullurl}?oldid=${summary.revisions[0].revid}`
    : summary.fullurl;

  // A permanent revision makes the displayed text and its citation context
  // reproducible even after the live Wikipedia article changes.
  return NextResponse.json(
    {
      name,
      status: "reference-overview",
      title: summary.title,
      description: null,
      brief: summary.extract.split("\n")[0],
      reviewedAt: summary.revisions?.[0]?.timestamp ?? null,
      revision: summary.revisions?.[0]?.revid ?? null,
      chronology: structuredHistory
        ? {
            entityId: structuredHistory.entityId,
            revision: structuredHistory.revision,
            url: structuredHistory.url,
            events: structuredHistory.events,
          }
        : null,
      perspectives: structuredHistory?.perspectives ?? [],
      sources: [
        ...leadCitations,
        {
          title: leadCitations.length ? `Wikipedia revision — ${summary.title}` : `Wikipedia — ${summary.title}`,
          publisher: "Wikimedia Foundation",
          url: revisionUrl,
          note: leadCitations.length
            ? "Permanent article revision from which the overview and inline citations were extracted."
            : "This lead paragraph exposes no inline citation. Open the permanent article revision to inspect the surrounding claim and editing provenance.",
        },
      ],
    },
    { headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } },
  );
}
