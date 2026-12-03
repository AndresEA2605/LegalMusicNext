import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./work-participant-shares.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { distributeShares, fillMissingShares, shareTotals, updateShare, validateShares } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
);

function participant(id) {
  return {
    id,
    composition_percentage: "",
    lyrics_percentage: "",
    publishing_percentage: "",
    master_percentage: "",
  };
}

test("distributes every rights category equally and totals exactly 100 percent", () => {
  const participants = distributeShares([participant("a"), participant("b"), participant("c")]);
  assert.deepEqual(participants.map(({ composition_percentage }) => composition_percentage), ["33.34", "33.33", "33.33"]);
  assert.deepEqual(shareTotals(participants), {
    composition_percentage: 100,
    lyrics_percentage: 100,
    publishing_percentage: 100,
    master_percentage: 100,
  });
  assert.equal(validateShares(participants), null);
});

test("recalculates the remaining members when a percentage is changed", () => {
  const participants = distributeShares([participant("a"), participant("b"), participant("c")]);
  const updated = updateShare(participants, 0, "lyrics_percentage", "50");
  assert.deepEqual(updated.map(({ lyrics_percentage }) => lyrics_percentage), ["50", "25.00", "25.00"]);
  assert.equal(shareTotals(updated).lyrics_percentage, 100);
  assert.equal(validateShares(updated), null);
});

test("fills only rights categories that have no saved percentages", () => {
  const [first, second] = distributeShares([participant("a"), participant("b")]);
  const partlySaved = [
    { ...first, lyrics_percentage: "", master_percentage: "" },
    { ...second, lyrics_percentage: "", master_percentage: "" },
  ];
  const restored = fillMissingShares(partlySaved);
  assert.deepEqual(restored.map(({ composition_percentage }) => composition_percentage), ["50.00", "50.00"]);
  assert.deepEqual(restored.map(({ lyrics_percentage }) => lyrics_percentage), ["50.00", "50.00"]);
});

test("rejects out-of-range, missing, and incomplete shares", () => {
  const participants = distributeShares([participant("a"), participant("b")]);
  assert.match(validateShares(updateShare(participants, 0, "master_percentage", "101")), /entre 0 y 100/);
  assert.match(validateShares(updateShare(participants, 0, "master_percentage", "")), /entre 0 y 100/);
  assert.match(validateShares(updateShare(participants, 0, "master_percentage", "50.001")), /máximo dos decimales/);
  const tooMuch = participants.map((current, index) => ({
    ...current,
    composition_percentage: index === 0 ? "51" : "50",
  }));
  assert.match(validateShares(tooMuch), /sumar exactamente 100 %/);
  const incomplete = participants.map((current, index) => ({
    ...current,
    master_percentage: index === 0 ? "40" : "50",
  }));
  assert.match(validateShares(incomplete), /sumar exactamente 100 %/);
  assert.equal(validateShares([]), null);
});
