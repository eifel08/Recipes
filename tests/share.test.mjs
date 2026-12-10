// Recipe share links: encoding, decoding and validation of untrusted payloads. Run with: npm test
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildShareUrl,
  decodeRecipes,
  encodeRecipes,
  LIMITS,
  payloadFromHash,
  safeHttpUrl,
  ShareError,
  shareMessage,
  validateWire,
  whatsAppUrl,
} from "../src/lib/share.ts";

const CAKE = {
  title: "עוגת שוקולד של סבתא 🍫",
  ingredients: [
    { name: "קמח", amount: "2", unit: "כוסות" },
    { name: "ביצים", amount: "3", unit: "" },
    { name: "סוכר", amount: "1 1/2", unit: "כוס" },
    { name: "מלח", amount: "קורט", unit: "" },
  ],
  steps: [
    { stepNumber: 1, instruction: "לערבב את החומרים היבשים.\nלהוסיף ביצים." },
    { stepNumber: 2, instruction: 'לאפות 35 דקות ב-180 מעלות ("עד שקיסם יוצא יבש").' },
  ],
  sourceUrl: "https://example.com/cake?x=1&y=ש",
};

const b64url = (s) => Buffer.from(s, "utf8").toString("base64url");

test("round trip keeps Hebrew, emoji, quotes, newlines and the source link", async () => {
  const payload = await encodeRecipes([CAKE]);
  assert.match(payload, /^z[A-Za-z0-9_-]+$/, "compressed, URL-safe");
  const [r] = await decodeRecipes(payload);
  assert.equal(r.title, CAKE.title);
  assert.deepEqual(r.ingredients, CAKE.ingredients);
  assert.deepEqual(r.steps, CAKE.steps);
  assert.equal(r.sourceUrl, new URL(CAKE.sourceUrl).toString());
});

test("compression keeps links short", async () => {
  const many = { ...CAKE, steps: Array.from({ length: 20 }, (_, i) => ({ stepNumber: i + 1, instruction: `שלב ${i + 1}: לערבב היטב ולבשל על אש בינונית 10 דקות.` })) };
  const payload = await encodeRecipes([many]);
  assert.ok(payload.length < encodeURIComponent(JSON.stringify(many)).length / 4, `payload ${payload.length}`);
});

test("several recipes in one link", async () => {
  const two = [CAKE, { title: "סלט", ingredients: [{ name: "מלפפון", amount: "2", unit: "" }], steps: [] }];
  const out = await decodeRecipes(await encodeRecipes(two));
  assert.deepEqual(out.map((r) => r.title), [CAKE.title, "סלט"]);
  assert.equal(out[1].sourceUrl, undefined);
});

test("uncompressed 'j' payloads are accepted", async () => {
  const out = await decodeRecipes("j" + b64url(JSON.stringify({ v: 1, r: [{ t: "חביתה", i: [["ביצים", "2", ""]], s: ["לטגן"] }] })));
  assert.equal(out[0].title, "חביתה");
  assert.equal(out[0].steps[0].stepNumber, 1);
});

test("trailing junk picked up from chat apps is ignored", async () => {
  const payload = await encodeRecipes([CAKE]);
  assert.equal((await decodeRecipes(payload + ".\n"))[0].title, CAKE.title);
});

const rejects = (payload, kind) => assert.rejects(decodeRecipes(payload), (e) => e instanceof ShareError && e.kind === kind && /[א-ת]/.test(e.message));

test("malformed links fail with a Hebrew message", async () => {
  await rejects("", "empty");
  await rejects("z!!!", "malformed");
  await rejects("zAAAA", "malformed"); // not deflate
  await rejects("j" + b64url("not json"), "malformed");
  await rejects("j" + b64url("[1,2]"), "malformed");
  await rejects("j" + b64url(JSON.stringify({ v: 1, r: "x" })), "malformed");
  await rejects("j" + b64url(JSON.stringify({ v: 1, r: [] })), "no_recipes");
  await rejects("j" + b64url(JSON.stringify({ v: 1, r: [{ t: "", i: [], s: [] }] })), "no_recipes");
  await rejects("j" + b64url(JSON.stringify({ v: 99, r: [] })), "unsupported");
  await rejects("q" + b64url("{}"), "unsupported");
  await rejects("j" + "A".repeat(LIMITS.payload + 1), "too_large");
  // A truncated link (copied only partly) is caught too.
  const full = await encodeRecipes([CAKE]);
  await rejects(full.slice(0, Math.floor(full.length / 2)), "malformed");
});

test("validation: types coerced, limits applied, control chars and unsafe links dropped", () => {
  const [r] = validateWire({
    v: 1,
    r: [
      {
        t: "  כותרת\u0000  ",
        i: [["קמח", 2, null], "bad", [null, "1", ""], ["x".repeat(500), "", ""]],
        s: ["", "  שלב  ", 7, { evil: 1 }],
        u: "javascript:alert(1)",
      },
    ],
  });
  assert.equal(r.title, "כותרת");
  assert.deepEqual(r.ingredients[0], { name: "קמח", amount: "2", unit: "" });
  assert.equal(r.ingredients.length, 2);
  assert.equal(r.ingredients[1].name.length, 300);
  assert.deepEqual(r.steps.map((s) => s.instruction), ["שלב", "7"]);
  assert.equal(r.sourceUrl, undefined);

  const big = validateWire({ v: 1, r: [{ t: "x", i: Array.from({ length: 500 }, () => ["a", "1", ""]), s: [] }] });
  assert.equal(big[0].ingredients.length, LIMITS.ingredients);
  assert.throws(() => validateWire({ v: 1, r: Array.from({ length: LIMITS.recipes + 1 }, () => ({ t: "x" })) }), (e) => e.kind === "too_large");
  assert.equal(validateWire({ v: 1, r: [{ i: [["a", "1", ""]] }] })[0].title, "מתכון ששותף");
});

test("safeHttpUrl", () => {
  assert.equal(safeHttpUrl("https://a.com/x"), "https://a.com/x");
  assert.equal(safeHttpUrl("http://a.com"), "http://a.com/");
  assert.equal(safeHttpUrl("data:text/html,hi"), undefined);
  assert.equal(safeHttpUrl("javascript:alert(1)"), undefined);
  assert.equal(safeHttpUrl(42), undefined);
});

test("links, hash parsing and WhatsApp message", async () => {
  const payload = await encodeRecipes([CAKE]);
  const url = buildShareUrl("https://me.github.io/Recipes", payload);
  assert.equal(url, `https://me.github.io/Recipes/#share=${payload}`);
  assert.equal(payloadFromHash(new URL(url).hash), payload);
  assert.equal(payloadFromHash("#foo=1&share=abc"), "abc");
  assert.equal(payloadFromHash("#shared=abc"), null);
  assert.equal(payloadFromHash(""), null);

  const msg = shareMessage([CAKE], url);
  assert.match(msg, /שיתפו איתך מתכון: \*עוגת שוקולד/);
  assert.ok(msg.endsWith(url));
  assert.match(shareMessage([CAKE, CAKE], url), /שיתפו איתך 2 מתכונים/);
  const wa = new URL(whatsAppUrl(msg));
  assert.equal(wa.origin + wa.pathname, "https://wa.me/");
  assert.equal(wa.searchParams.get("text"), msg);
});
