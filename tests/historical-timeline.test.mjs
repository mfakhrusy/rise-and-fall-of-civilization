import assert from "node:assert/strict";
import test from "node:test";

import {
  buildHistoricalTimeline,
  collectTimelineEntityIds,
} from "../app/historical-timeline.ts";

const timeSnak = (time, precision = 9) => ({
  datatype: "time",
  datavalue: { type: "time", value: { time, precision } },
});

const entitySnak = (id) => ({
  datatype: "wikibase-item",
  datavalue: { type: "wikibase-entityid", value: { id } },
});

const stringSnak = (value) => ({
  datatype: "url",
  datavalue: { type: "string", value },
});

const textSnak = (text, language) => ({
  datatype: "monolingualtext",
  datavalue: { type: "monolingualtext", value: { text, language } },
});

test("builds a dated chronology without collapsing competing conventions", () => {
  const entity = {
    id: "QTEST",
    lastrevid: 987654,
    labels: { en: { value: "Example polity" } },
    claims: {
      P1249: [{
        id: "QTEST$attestation",
        mainsnak: timeSnak("-0027-00-00T00:00:00Z", 9),
      }],
      P571: [
        {
          id: "QTEST$begin-a",
          mainsnak: timeSnak("+0330-00-00T00:00:00Z", 9),
          qualifiers: { P1480: [entitySnak("Q5727902")] },
        },
        {
          id: "QTEST$begin-b",
          mainsnak: timeSnak("+0395-00-00T00:00:00Z", 9),
        },
      ],
      P793: [{
        id: "QTEST$transition",
        mainsnak: entitySnak("QEVENT"),
        qualifiers: {
          P585: [timeSnak("+1204-04-13T00:00:00Z", 11)],
          P1480: [entitySnak("Q18912752")],
        },
        references: [{
          snaks: {
            P248: [entitySnak("QSOURCE")],
            P407: [entitySnak("Q9168")],
          },
        }],
      }],
      P576: [{
        id: "QTEST$end",
        mainsnak: timeSnak("+1453-05-29T00:00:00Z", 11),
        references: [{
          snaks: {
            P854: [stringSnak("https://example.org/regional-history")],
            P1476: [textSnak("A regional history", "fa")],
            P407: [entitySnak("Q9168")],
          },
        }],
      }],
    },
  };
  const labels = {
    QEVENT: "Major political transition",
    QSOURCE: "Regional historical register",
    Q9168: "Persian",
    Q5727902: "circa",
    Q18912752: "disputed",
  };

  const events = buildHistoricalTimeline("QTEST", entity, labels);
  assert.deepEqual(events.map((event) => event.date.year), [-27, 330, 395, 1204, 1453]);
  assert.deepEqual(events.map((event) => event.kind), [
    "attestation",
    "formation",
    "formation",
    "transition",
    "end",
  ]);

  const approximateBeginning = events.find((event) => event.id === "QTEST$begin-a");
  assert.equal(approximateBeginning?.date.approximate, true);
  assert.match(approximateBeginning?.summary ?? "", /Multiple dates are retained/);

  const transition = events.find((event) => event.id === "QTEST$transition");
  assert.equal(transition?.title, "Major political transition");
  assert.equal(transition?.date.disputed, true);
  assert.equal(transition?.date.precision, "day");
  assert.equal(transition?.evidence, "referenced");
  assert.ok(transition?.sources.some((source) => source.language === "Persian"));

  const ending = events.find((event) => event.id === "QTEST$end");
  assert.equal(ending?.evidence, "referenced");
  assert.ok(ending?.sources.some((source) => source.url === "https://example.org/regional-history"));
  assert.ok(
    ending?.sources.some(
      (source) => source.url === "https://www.wikidata.org/w/index.php?title=QTEST&oldid=987654",
    ),
  );

  const relatedIds = collectTimelineEntityIds(entity);
  for (const expected of ["QEVENT", "QSOURCE", "Q9168", "Q5727902", "Q18912752"]) {
    assert.ok(relatedIds.includes(expected), `missing related entity ${expected}`);
  }
});

test("does not call a retrieval-only Wikidata block an external reference", () => {
  const events = buildHistoricalTimeline("QBARE", {
    id: "QBARE",
    labels: { en: { value: "Bare claim" } },
    claims: {
      P571: [{
        mainsnak: timeSnak("+0500-00-00T00:00:00Z", 9),
        references: [{ snaks: { P813: [timeSnak("+2026-01-01T00:00:00Z", 11)] } }],
      }],
    },
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].evidence, "structured");
  assert.equal(events[0].sources.length, 1);
  assert.match(events[0].sources[0].note, /no external reference/i);
});
