// Run with: npm test   (Node's built-in test runner; Node ≥ 22.18 strips TS types natively)
import assert from "node:assert/strict";
import test from "node:test";
import { detectDurations, formatDurationLabel } from "../src/lib/durations.ts";

const secs = (text) => detectDurations(text).map((d) => d.seconds);

/** [step text, expected seconds for each detected duration] */
const CASES = [
  // the examples from the spec
  ["חצי דקה", [30]],
  ["דקה", [60]],
  ["דקה אחת", [60]],
  ["שתי דקות", [120]],
  ["שתיים דקות", [120]],
  ["חמש דקות", [300]],
  ["עשר דקות", [600]],
  ["חצי שעה", [1800]],
  ["שעה", [3600]],
  ["30 שניות", [30]],
  ["שלושים שניות", [30]],
  ["ערבב במשך דקה", [60]],
  ["חכה 30 שניות", [30]],
  ["לתת לנוח 15 דקות", [900]],
  ["לאפות כ-25 דקות", [1500]],
  ["לבשל 10 דקות ואז לתת לנוח עוד 5 דקות", [600, 300]],
  // numbers: decimals, fractions, unicode
  ["לאפות 1.5 שעות", [5400]],
  ["לבשל 1/2 שעה", [1800]],
  ["לבשל ½ שעה", [1800]],
  ["לבשל 1 1/2 שעות", [5400]],
  ["להתפיח 1½ שעות", [5400]],
  ["לבשל 2,5 דקות", [150]],
  // word numbers: teens, tens, compounds, construct forms
  ["לבשל חמש עשרה דקות", [900]],
  ["לבשל שתים עשרה דקות", [720]],
  ["לאפות עשרים וחמש דקות", [1500]],
  ["לאפות ארבעים וחמש דקות", [2700]],
  ["לבשל שלוש שעות", [10800]],
  ["לבשל שלושה שעות", [10800]],
  ["להשרות שמונה שעות", [28800]],
  // "…וחצי / ורבע" and fraction words
  ["שעה וחצי בתנור", [5400]],
  ["שעה ורבע", [4500]],
  ["דקה וחצי", [90]],
  ["3 דקות וחצי", [210]],
  ["שתיים וחצי דקות", [150]],
  ["2 וחצי דקות", [150]],
  ["רבע שעה", [900]],
  ["שלושת רבעי שעה", [2700]],
  ["שעתיים", [7200]],
  ["שעתיים וחצי", [9000]],
  // compound units
  ["לאפות שעה ו-20 דקות", [4800]],
  ["לאפות שעה ועשרים דקות", [4800]],
  ["לבשל 2 שעות ו-15 דקות", [8100]],
  ["דקה ו-30 שניות", [90]],
  // attached prefixes
  ["לאפות כ25 דקות", [1500]],
  ["לאפות כעשר דקות", [600]],
  ["להניח לחצי שעה", [1800]],
  ["לקרר כשעתיים", [7200]],
  ["להכניס למקרר לשעה", [3600]],
  ["להכניס למקרר לשעה אחת", [3600]],
  ["לטגן כדקה מכל צד", [60]],
  ["לבשל עוד דקה", [60]],
  ["לבשל דקה נוספת", [60]],
  ["פחות מדקה", [60]],
  // ranges → lower bound, upper bound kept in maxSeconds
  ["לאפות 20-25 דקות", [1200]],
  ["לאפות 20–25 דקות", [1200]],
  ["לאפות 20 עד 25 דקות", [1200]],
  ["לאפות בין 20 ל-25 דקות", [1200]],
  ["לאפות כ-35-40 דקות עד שהעוגה זהובה", [2100]],
  ["שלוש או ארבע דקות", [180]],
  // abbreviations, maqaf, niqqud, English
  ["לבשל 5 דק׳", [300]],
  ["לבשל 5 דק'", [300]],
  ["לבשל 5 דק", [300]],
  ["לאפות כ־30 דקות", [1800]],
  ["לְבַשֵּׁל עֶשֶׂר דַּקּוֹת", [600]],
  ["bake 25 minutes", [1500]],
  // overnight
  ["להשרות את השעועית למשך הלילה", [28800]],
  ["להשאיר במקרר כל הלילה", [28800]],
  // multiple durations
  ["לאפות 30 דקות, להוציא ולצנן 10 דקות", [1800, 600]],
  ["לטגן 3 דקות מכל צד, ואז לבשל חצי שעה", [180, 1800]],
];

/** Text that mentions no duration, including look-alike words. */
const NEGATIVES = [
  "לחתוך לפרוסות דקות",
  "לפזר שכבה דקה של קמח",
  "לחתוך לרצועות דקות מאוד",
  "להוסיף את הביצה השנייה",
  "בפעם שנייה לערבב היטב",
  "להוסיף שתי כוסות קמח",
  "לחמם מחבת דקה ולהוסיף שמן",
  "להגיש בשעה 8 בערב",
  "לערבב עד שהבצק אחיד",
  "לחמם תנור ל-180 מעלות",
  "להוסיף 2 ביצים ו-3 כפות סוכר",
  "",
];

for (const [text, expected] of CASES) {
  test(`detects: ${text}`, () => {
    assert.deepEqual(secs(text), expected);
  });
}

for (const text of NEGATIVES) {
  test(`ignores: ${text || "(empty)"}`, () => {
    assert.deepEqual(secs(text), []);
  });
}

test("range keeps the upper bound and a range label", () => {
  const [d] = detectDurations("לאפות 20-25 דקות");
  assert.equal(d.seconds, 1200);
  assert.equal(d.maxSeconds, 1500);
  assert.equal(d.label, "20-25 דק׳"); // hyphen, not en dash: stays "20-25" in RTL
});

test("reports the matched text and its position in the original string (with niqqud)", () => {
  const text = "לְבַשֵּׁל כ-25 דקות ואז לנוח";
  const [d] = detectDurations(text);
  assert.equal(text.slice(d.index, d.index + d.text.length), d.text);
  assert.equal(d.text, "25 דקות");
});

test("long range label", () => {
  assert.equal(detectDurations("להתפיח 1-2 שעות")[0].label, "שעה עד שעתיים");
});

test("labels", () => {
  assert.equal(formatDurationLabel(30), "30 שנ׳");
  assert.equal(formatDurationLabel(60), "דקה");
  assert.equal(formatDurationLabel(90), "1½ דק׳");
  assert.equal(formatDurationLabel(600), "10 דק׳");
  assert.equal(formatDurationLabel(3600), "שעה");
  assert.equal(formatDurationLabel(5400), "1½ שעות");
  assert.equal(formatDurationLabel(7200), "שעתיים");
  assert.equal(formatDurationLabel(4800), "שעה ו-20 דק׳");
});
