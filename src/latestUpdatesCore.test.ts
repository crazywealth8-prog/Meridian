import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildUpdatesMetaLine,
  formatUpdateTimestamp,
  normalizeUpdateItems,
  parseLatestUpdatesPayload,
} from "./latestUpdatesCore";

test("parseLatestUpdatesPayload validates and parses the bundled public/latest-updates.json seed", () => {
  const seedPath = resolve(process.cwd(), "public/latest-updates.json");
  const raw = JSON.parse(readFileSync(seedPath, "utf8")) as unknown;
  const parsed = parseLatestUpdatesPayload(raw);

  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.ok(parsed.data.headline.length > 0);
    assert.ok(parsed.data.summary.length > 0);
    assert.equal(parsed.data.model, "gemini-helium");
    assert.equal(parsed.data.source, "kotlin-gemini-pipeline");
    assert.equal(parsed.data.items.length, 4);
    assert.equal(parsed.data.items[0].id, "upd-1");
  }
});

test("parseLatestUpdatesPayload rejects null, arrays, and empty payloads", () => {
  assert.equal(parseLatestUpdatesPayload(null).ok, false);
  assert.equal(parseLatestUpdatesPayload([]).ok, false);
  assert.equal(parseLatestUpdatesPayload({}).ok, false);
  assert.equal(parseLatestUpdatesPayload({ items: [{ title: "", detail: "" }] }).ok, false);
});

test("normalizeUpdateItems filters invalid items, trims whitespace, and uppercases tags", () => {
  const items = normalizeUpdateItems([
    {
      id: "  custom-1 ",
      category: "  Chemistry ",
      title: "  Review   Haber process ",
      detail: "  500C, 200 atm with Fe catalyst. ",
      tag: " active recall ",
    },
    { title: "Missing detail only" },
    null,
    { title: "Fallback fields", detail: "Keeps defaults when optional keys are omitted." },
  ]);

  assert.equal(items.length, 2);
  assert.deepEqual(items[0], {
    id: "custom-1",
    category: "Chemistry",
    title: "Review Haber process",
    detail: "500C, 200 atm with Fe catalyst.",
    tag: "ACTIVE RECALL",
  });
  assert.deepEqual(items[1], {
    id: "upd-2",
    category: "General",
    title: "Fallback fields",
    detail: "Keeps defaults when optional keys are omitted.",
    tag: "UPDATE",
  });
});

test("formatUpdateTimestamp handles valid ISO timestamps, empty strings, and invalid values", () => {
  const formatted = formatUpdateTimestamp("2026-12-27T12:00:00Z");
  assert.ok(formatted.includes("Dec") || formatted.includes("27"));
  assert.equal(formatUpdateTimestamp(""), "Pending first scheduled run");
  assert.equal(formatUpdateTimestamp("not-a-date"), "not-a-date");
});

test("buildUpdatesMetaLine formats clean dot-separated metadata", () => {
  const line = buildUpdatesMetaLine({
    generatedAt: "2026-12-27T12:00:00Z",
    source: "kotlin-gemini-pipeline",
    model: "gemini-helium",
    headline: "Briefing",
    summary: "Summary",
    items: [],
  });

  assert.ok(line.includes("Updated "));
  assert.ok(line.includes(" · gemini-helium · kotlin-gemini-pipeline"));
});
