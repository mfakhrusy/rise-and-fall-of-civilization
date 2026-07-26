/**
 * Converts a small, reviewable subset of Wikidata's JSON entity model into
 * historical timeline events.
 *
 * The atlas deliberately does not mine arbitrary years from prose. A date only
 * enters the historical chronology when it is attached to a Wikidata time
 * property (or to a dated significant-event statement), and every resulting
 * event retains the statement's precision, uncertainty qualifiers, and
 * references. Historical Basemaps snapshot years are handled separately in the
 * UI because they describe cartographic observations rather than real-world
 * beginnings or endings.
 */

export type HistoricalDatePrecision =
  | "millennium"
  | "century"
  | "decade"
  | "year"
  | "month"
  | "day";

export type HistoricalEventKind =
  | "attestation"
  | "formation"
  | "transition"
  | "end";

export type HistoricalEventSource = {
  title: string;
  publisher: string;
  url: string;
  note: string;
  language?: string | null;
};

export type HistoricalEvent = {
  id: string;
  kind: HistoricalEventKind;
  title: string;
  summary: string;
  date: {
    year: number;
    month: number | null;
    day: number | null;
    precision: HistoricalDatePrecision;
    approximate: boolean;
    disputed: boolean;
  };
  evidence: "referenced" | "structured";
  sources: HistoricalEventSource[];
};

type WikidataTimeValue = {
  time?: string;
  precision?: number;
};

type WikidataDataValue = {
  type?: string;
  value?: unknown;
};

type WikidataSnak = {
  datatype?: string;
  datavalue?: WikidataDataValue;
  snaktype?: string;
};

type WikidataReference = {
  snaks?: Record<string, WikidataSnak[]>;
};

type WikidataStatement = {
  id?: string;
  rank?: "preferred" | "normal" | "deprecated";
  mainsnak?: WikidataSnak;
  qualifiers?: Record<string, WikidataSnak[]>;
  references?: WikidataReference[];
};

export type WikidataEntity = {
  id?: string;
  lastrevid?: number;
  labels?: Record<string, { value?: string }>;
  sitelinks?: Record<string, { title?: string; url?: string }>;
  claims?: Record<string, WikidataStatement[]>;
};

const TIME_PRECISIONS: Record<number, HistoricalDatePrecision> = {
  6: "millennium",
  7: "century",
  8: "decade",
  9: "year",
  10: "month",
  11: "day",
};

// Wikidata sourcing-circumstance values which materially change how a date
// should be presented. Unknown qualifiers remain visible through the statement
// link but are not guessed at in the UI.
const CIRCA_IDS = new Set(["Q5727902", "Q21818619", "Q18122778"]);
const DISPUTED_IDS = new Set(["Q18912752"]);

const stringValue = (snak: WikidataSnak | undefined) => {
  const value = snak?.datavalue?.value;
  return typeof value === "string" ? value : null;
};

const entityIdValue = (snak: WikidataSnak | undefined) => {
  const value = snak?.datavalue?.value;
  if (!value || typeof value !== "object") return null;
  const id = (value as { id?: unknown }).id;
  return typeof id === "string" ? id : null;
};

const monolingualTextValue = (snak: WikidataSnak | undefined) => {
  const value = snak?.datavalue?.value;
  if (!value || typeof value !== "object") return null;
  const candidate = value as { text?: unknown; language?: unknown };
  if (typeof candidate.text !== "string") return null;
  return {
    text: candidate.text,
    language: typeof candidate.language === "string" ? candidate.language : null,
  };
};

const timeValue = (snak: WikidataSnak | undefined) => {
  const value = snak?.datavalue?.value;
  if (!value || typeof value !== "object") return null;
  const candidate = value as WikidataTimeValue;
  if (typeof candidate.time !== "string") return null;

  // Wikidata JSON uses a signed, padded year followed by month/day fields.
  // Keeping BCE years negative avoids inventing a year zero in display logic.
  const match = candidate.time.match(/^([+-]\d+)-(\d{2})-(\d{2})T/);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (!Number.isFinite(year)) return null;

  const numericPrecision = typeof candidate.precision === "number" ? candidate.precision : 9;
  const precision = TIME_PRECISIONS[Math.max(6, Math.min(11, numericPrecision))] ?? "year";
  return {
    year,
    month: numericPrecision >= 10 && month > 0 ? month : null,
    day: numericPrecision >= 11 && day > 0 ? day : null,
    precision,
  };
};

const firstQualifierTime = (statement: WikidataStatement) => {
  for (const property of ["P585", "P580", "P582"]) {
    const value = timeValue(statement.qualifiers?.[property]?.[0]);
    if (value) return value;
  }
  return null;
};

const uncertaintyFor = (statement: WikidataStatement) => {
  const circumstanceIds = statement.qualifiers?.P1480
    ?.map(entityIdValue)
    .filter((value): value is string => Boolean(value)) ?? [];
  return {
    approximate: circumstanceIds.some((id) => CIRCA_IDS.has(id)),
    disputed: circumstanceIds.some((id) => DISPUTED_IDS.has(id)),
  };
};

/**
 * Collects entity IDs needed to label significant events and cited works.
 * The server resolves them in one wbgetentities call, avoiding one network
 * request per event or reference.
 */
export function collectTimelineEntityIds(entity: WikidataEntity): string[] {
  const ids = new Set<string>();
  for (const statement of entity.claims?.P793 ?? []) {
    const eventId = entityIdValue(statement.mainsnak);
    if (eventId) ids.add(eventId);
  }
  for (const statements of Object.values(entity.claims ?? {})) {
    for (const statement of statements) {
      for (const qualifier of statement.qualifiers?.P1480 ?? []) {
        const qualifierId = entityIdValue(qualifier);
        if (qualifierId) ids.add(qualifierId);
      }
      for (const reference of statement.references ?? []) {
        for (const source of reference.snaks?.P248 ?? []) {
          const sourceId = entityIdValue(source);
          if (sourceId) ids.add(sourceId);
        }
        for (const language of reference.snaks?.P407 ?? []) {
          const languageId = entityIdValue(language);
          if (languageId) ids.add(languageId);
        }
      }
    }
  }
  return [...ids];
}

const referenceSources = (
  entityId: string,
  entityLabel: string,
  entity: WikidataEntity,
  statement: WikidataStatement,
  labels: Readonly<Record<string, string>>,
): HistoricalEventSource[] => {
  const sources: HistoricalEventSource[] = [];
  for (const reference of statement.references ?? []) {
    const titledWork = monolingualTextValue(reference.snaks?.P1476?.[0]);
    const statedInId = entityIdValue(reference.snaks?.P248?.[0]);
    const statedInLabel = statedInId ? labels[statedInId] ?? statedInId : null;
    const languageId = entityIdValue(reference.snaks?.P407?.[0]);
    const language = languageId
      ? labels[languageId] ?? languageId
      : titledWork?.language ?? null;
    const directUrl = stringValue(reference.snaks?.P854?.[0])
      ?? stringValue(reference.snaks?.P4656?.[0]);
    const sourceUrl = directUrl
      ?? (statedInId ? `https://www.wikidata.org/wiki/${statedInId}` : null);
    if (!sourceUrl) continue;

    let publisher = statedInLabel ?? "Linked source";
    if (!statedInLabel && directUrl) {
      try {
        publisher = new URL(directUrl).hostname.replace(/^www\./, "");
      } catch {
        publisher = "Linked source";
      }
    }
    sources.push({
      title: titledWork?.text ?? statedInLabel ?? "Wikidata statement reference",
      publisher,
      url: sourceUrl,
      note: `${directUrl
        ? "Reference URL attached directly to this Wikidata date statement."
        : "Source entity named in the Wikidata statement reference."}${language ? ` Source language: ${language}.` : ""}`,
      language,
    });
  }

  const statementUrl = entity.lastrevid
    ? `https://www.wikidata.org/w/index.php?title=${entityId}&oldid=${entity.lastrevid}`
    : `https://www.wikidata.org/wiki/${entityId}`;
  sources.push({
    title: `Wikidata statement — ${entityLabel}`,
    publisher: "Wikimedia Foundation",
    url: statementUrl,
    note: sources.length
      ? "Permanent structured-data revision containing the date claim and its attached references."
      : "Structured-data provenance for this date claim; Wikidata supplies no external reference on the statement.",
    language: "multilingual structured data",
  });

  return sources.filter(
    (source, index, items) => items.findIndex((candidate) => candidate.url === source.url) === index,
  );
};

const eventSummary = (
  kind: HistoricalEventKind,
  entityLabel: string,
  alternativeCount: number,
  eventLabel?: string,
) => {
  const alternatives = alternativeCount > 1
    ? " Multiple dates are retained because the structured record reflects more than one historical convention."
    : "";
  if (kind === "attestation") {
    return `Wikidata records this as the earliest written record for ${entityLabel}.${alternatives}`;
  }
  if (kind === "formation") {
    return `Wikidata records this as a conventional inception or start date for ${entityLabel}.${alternatives}`;
  }
  if (kind === "transition") {
    return `${eventLabel ?? "This event"} is recorded as a dated significant event in the ${entityLabel} structured record.`;
  }
  return `Wikidata records this as a conventional end or dissolution date for ${entityLabel}.${alternatives}`;
};

export function buildHistoricalTimeline(
  entityId: string,
  entity: WikidataEntity,
  labels: Readonly<Record<string, string>> = {},
): HistoricalEvent[] {
  const entityLabel = entity.labels?.en?.value ?? entityId;
  const claims = entity.claims ?? {};
  const events: HistoricalEvent[] = [];

  const addTimeStatements = (
    property: string,
    kind: HistoricalEventKind,
    title: string,
  ) => {
    const statements = (claims[property] ?? []).filter(
      (statement) => statement.rank !== "deprecated",
    );
    const validStatements = statements
      .map((statement) => ({ statement, time: timeValue(statement.mainsnak) }))
      .filter((item): item is { statement: WikidataStatement; time: NonNullable<ReturnType<typeof timeValue>> } => Boolean(item.time));

    for (const [index, { statement, time }] of validStatements.entries()) {
      const uncertainty = uncertaintyFor(statement);
      const sources = referenceSources(entityId, entityLabel, entity, statement, labels);
      events.push({
        id: statement.id ?? `${entityId}-${property}-${index}`,
        kind,
        title,
        summary: eventSummary(kind, entityLabel, validStatements.length),
        date: {
          ...time,
          approximate: uncertainty.approximate || ["millennium", "century", "decade"].includes(time.precision),
          disputed: uncertainty.disputed,
        },
        // A Wikidata reference block containing only retrieval metadata is not
        // useful to a reader. Count the claim as referenced only when parsing
        // produced a link beyond the permanent statement revision.
        evidence: sources.length > 1 ? "referenced" : "structured",
        sources,
      });
    }
  };

  addTimeStatements("P1249", "attestation", "Earliest written record");
  addTimeStatements("P571", "formation", "Conventional beginning");
  if (!(claims.P571?.length)) addTimeStatements("P580", "formation", "Recorded start");

  for (const [index, statement] of (claims.P793 ?? [])
    .filter((candidate) => candidate.rank !== "deprecated")
    .entries()) {
    const time = firstQualifierTime(statement);
    if (!time) continue;
    const eventEntityId = entityIdValue(statement.mainsnak);
    const eventLabel = eventEntityId ? labels[eventEntityId] ?? "Significant event" : "Significant event";
    const uncertainty = uncertaintyFor(statement);
    const sources = referenceSources(entityId, entityLabel, entity, statement, labels);
    events.push({
      id: statement.id ?? `${entityId}-P793-${index}`,
      kind: "transition",
      title: eventLabel,
      summary: eventSummary("transition", entityLabel, 1, eventLabel),
      date: {
        ...time,
        approximate: uncertainty.approximate || ["millennium", "century", "decade"].includes(time.precision),
        disputed: uncertainty.disputed,
      },
      evidence: sources.length > 1 ? "referenced" : "structured",
      sources,
    });
  }

  addTimeStatements("P576", "end", "Conventional end");
  if (!(claims.P576?.length)) addTimeStatements("P582", "end", "Recorded end");

  // Duplicate property conventions often encode the same year. Retain genuine
  // competing dates, but collapse identical event-kind/date pairs and prefer a
  // referenced statement over an unreferenced structured claim.
  const deduplicated = new Map<string, HistoricalEvent>();
  for (const event of events) {
    const key = `${event.kind}:${event.date.year}:${event.date.month ?? 0}:${event.date.day ?? 0}:${event.title}`;
    const current = deduplicated.get(key);
    if (!current || (current.evidence === "structured" && event.evidence === "referenced")) {
      deduplicated.set(key, event);
    }
  }

  return [...deduplicated.values()]
    .sort((a, b) =>
      a.date.year - b.date.year
      || (a.date.month ?? 0) - (b.date.month ?? 0)
      || (a.date.day ?? 0) - (b.date.day ?? 0)
      || a.title.localeCompare(b.title),
    )
    .slice(0, 16);
}
