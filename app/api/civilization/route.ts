import { NextRequest, NextResponse } from "next/server";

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
};

type WikiPage = {
  missing?: boolean;
  title?: string;
  extract?: string;
  fullurl?: string;
  revisions?: Array<{ revid?: number; timestamp?: string }>;
};

const requestHeaders = {
  Accept: "application/json",
  "Api-User-Agent": "ChronicleAtlas/1.0 (historical research interface)",
};

async function fetchSummary(title: string) {
  const query = new URLSearchParams({
    action: "query",
    prop: "extracts|info|revisions",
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

export async function GET(request: NextRequest) {
  const name = request.nextUrl.searchParams.get("name")?.trim();
  const requestedSnapshot = Number(request.nextUrl.searchParams.get("snapshot"));
  const snapshot = Number.isFinite(requestedSnapshot) && requestedSnapshot >= 0 && requestedSnapshot <= 1000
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
    const sourceFilename = snapshot === 0 ? "world_bc1.geojson" : `world_${snapshot}.geojson`;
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
        sources: [
          {
            title: `Historical Basemaps — ${sourceFilename}`,
            publisher: "André Ourednik and contributors",
            url: `https://github.com/aourednik/historical-basemaps/blob/master/geojson/${sourceFilename}`,
            note: "Exact GeoJSON snapshot containing this mapped label and geometry.",
          },
          {
            title: "Dataset methodology and limitations",
            publisher: "Historical Basemaps",
            url: "https://github.com/aourednik/historical-basemaps#readme",
            note: "Field definitions, border-precision scale, conceptual limitations, and source credits.",
          },
        ],
      },
      { headers: { "Cache-Control": "public, max-age=3600" } },
    );
  }

  return NextResponse.json(
    {
      name,
      status: "reference-overview",
      title: summary.title,
      description: null,
      brief: summary.extract.split("\n")[0],
      reviewedAt: summary.revisions?.[0]?.timestamp ?? null,
      revision: summary.revisions?.[0]?.revid ?? null,
      sources: [
        {
          title: `Wikipedia — ${summary.title}`,
          publisher: "Wikimedia Foundation",
          url: summary.fullurl,
          note: "Open the article to review its inline citations and full bibliography.",
        },
        {
          title: "Full citations and bibliography",
          publisher: "Wikipedia contributors",
          url: `${summary.fullurl}#References`,
          note: "Direct link to the article's detailed source list when available.",
        },
        ...(summary.revisions?.[0]?.revid
          ? [
              {
                title: "Revision history",
                publisher: "Wikimedia Foundation",
                url: `${summary.fullurl}?oldid=${summary.revisions[0].revid}`,
                note: "Editorial history and provenance for the cited article.",
              },
            ]
          : []),
      ],
    },
    { headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } },
  );
}
