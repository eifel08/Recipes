// Partial "have at home" math. Run with: npm test
import assert from "node:assert/strict";
import test from "node:test";
import { applyHaveToItem, mergeItems, subtractHave } from "../src/lib/shopping.ts";

const sub = (amount, unit, input) => subtractHave({ amount, unit }, input);

/** [needed amount, unit, typed "have", expected remaining ("" = fully covered)] */
const CASES = [
  ["2", "ליטר", "חצי", "1½"],
  ["2", "ליטר", "0.5", "1½"],
  ["2", "ליטר", "1/2", "1½"],
  ["2", "ליטר", "0,5", "1½"],
  ["2", "ליטר", "½", "1½"],
  ["2", "ליטר", "חצי ליטר", "1½"],
  ["3", "כוס", "1", "2"],
  ["3", "כוס", "2 1/2", "½"],
  ["3", "כוס", "שניים וחצי", "½"],
  ["3", "כוס", "רבע", "2¾"],

  ["5", "", "שתיים", "3"],
  ["0.3", "ליטר", "0.1", "0.2"],
  ["2.2", "ק\"ג", "1.1", "1.1"],
  ["2", "ליטר", "2", ""],
  ["2", "ליטר", "3", ""],
  ["2", "ליטר", "שלושה", ""],
  ["2 + קורט", "", "2", "קורט"],
  ["2 + קורט", "", "1", "1 + קורט"],
  ["2", "כוס", "0", "2"],
];

for (const [amount, unit, input, expected] of CASES) {
  test(`need ${amount} ${unit}, have "${input}" → "${expected || "(covered)"}"`, () => {
    const r = sub(amount, unit, input);
    assert.equal(r.ok, true, r.ok ? "" : r.error);
    assert.equal(r.remaining, expected);
    assert.equal(r.covered, expected === "");
  });
}

test("1 1/2 minus 1/3 is formatted without float noise", () => {
  const r = sub("1 1/2", "כוס", "1/3");
  assert.equal(r.ok && r.remaining, "1.17");
});

test("units: plural / alias of the same unit is accepted", () => {
  assert.equal(sub("4", "כוסות", "2 כוסות").remaining, "2");
  assert.equal(sub("4", "כוס", "כוס וחצי").remaining, "2½");
});

test("errors are reported in Hebrew", () => {
  for (const [amount, unit, input] of [
    ["2", "ליטר", ""],
    ["2", "ליטר", "הרבה"],
    ["2", "ליטר", "חצי כוס"],
    ["לפי הטעם", "", "1"],
    ["2", "", "2 ליטר"],
  ]) {
    const r = sub(amount, unit, input);
    assert.equal(r.ok, false, `${amount}/${unit}/${input}`);
    assert.match(r.error, /[֐-׿]/);
  }
});

test("applyHaveToItem removes covered items and updates others", () => {
  const item = { key: "k", name: "חלב", amount: "2", unit: "ליטר", checked: false, sources: [] };
  assert.equal(applyHaveToItem(item, "2").item, null);
  assert.equal(applyHaveToItem(item, "חצי").item.amount, "1½");
  assert.equal(applyHaveToItem(item, "בלה").item, item);
});

test("partial remainder merges cleanly with an existing list item", () => {
  const existing = [{ key: "x", name: "חלב", amount: "1", unit: "ליטר", checked: false, sources: [] }];
  const remainder = { key: "y", name: "חלב", amount: sub("2", "ליטר", "חצי").remaining, unit: "ליטר", checked: false, sources: ["פנקייק"] };
  const [merged] = mergeItems(existing, [remainder]);
  assert.equal(merged.amount, "2½");
});
