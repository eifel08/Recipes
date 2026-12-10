// Web page → recipe text helpers, and the Jina → AllOrigins fallback with fetch mocked. Run with: npm test
import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanMarkdown,
  extractJsonLdRecipe,
  fetchRecipePage,
  focusRecipeText,
  htmlToText,
  jsonLdToText,
  normalizeUrl,
  parseJinaResponse,
  UrlImportError,
} from "../src/lib/urlImport.ts";

test("normalizeUrl", () => {
  assert.equal(normalizeUrl("https://example.com/a?b=1"), "https://example.com/a?b=1");
  assert.equal(normalizeUrl("example.co.il/recipe"), "https://example.co.il/recipe");
  assert.equal(normalizeUrl("תראו את זה! https://site.com/x ממש טעים"), "https://site.com/x");
  assert.equal(normalizeUrl("not a url"), null);
  assert.equal(normalizeUrl("javascript:alert(1)"), null);
  assert.equal(normalizeUrl("localhost"), null);
  assert.equal(normalizeUrl(""), null);
});

const LD_HTML = `<html><head><title>Best Cake</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage","name":"x"},
{"@type":["Recipe"],"name":"Chocolate &amp; Cake","recipeYield":["8","8 servings"],
"recipeIngredient":["2 cups flour","1/2 cup <b>sugar</b>"],
"recipeInstructions":[{"@type":"HowToSection","name":"Batter","itemListElement":[{"@type":"HowToStep","text":"Mix.<br>Then whisk."}]},
{"@type":"HowToStep","text":"Bake for 25 minutes at 350°F."}]}]}</script></head><body>…</body></html>`;

test("extractJsonLdRecipe finds a Recipe inside @graph, with sections and HTML stripped", () => {
  const r = extractJsonLdRecipe(LD_HTML);
  assert.equal(r.title, "Chocolate & Cake");
  assert.deepEqual(r.ingredients, ["2 cups flour", "1/2 cup sugar"]);
  assert.deepEqual(r.steps, ["— Batter —", "Mix. Then whisk.", "Bake for 25 minutes at 350°F."]);
  assert.equal(r.yield, "8");
  const text = jsonLdToText(r);
  assert.match(text, /^Chocolate & Cake/);
  assert.match(text, /Ingredients:\n- 2 cups flour/);
  assert.match(text, /Instructions:\n— Batter —/);
});

test("extractJsonLdRecipe: plain string instructions, broken blocks skipped, none found", () => {
  const html = `<script type="application/ld+json">{broken</script>
  <script type='application/ld+json'>[{"@type":"Recipe","name":"עוגה","recipeIngredient":"3 ביצים","recipeInstructions":"לערבב.\\nלאפות 30 דקות."}]</script>`;
  const r = extractJsonLdRecipe(html);
  assert.equal(r.title, "עוגה");
  assert.deepEqual(r.ingredients, ["3 ביצים"]);
  assert.deepEqual(r.steps, ["לערבב.", "לאפות 30 דקות."]);
  assert.equal(extractJsonLdRecipe("<p>no data</p>"), null);
  assert.equal(extractJsonLdRecipe('<script type="application/ld+json">{"@type":"Article"}</script>'), null);
});

test("htmlToText drops scripts/nav and keeps structure", () => {
  const html = `<nav>Home | About</nav><script>var x=1</script><h1>Soup</h1><p>Tasty&nbsp;soup &#8211; easy</p>
  <ul><li>1 onion</li><li>2 carrots</li></ul><footer>© me</footer>`;
  const t = htmlToText(html);
  assert.ok(!t.includes("Home"));
  assert.ok(!t.includes("var x"));
  assert.ok(!t.includes("©"));
  assert.match(t, /Soup/);
  assert.match(t, /Tasty soup – easy/);
  assert.match(t, /• 1 onion\n+• 2 carrots/);
});

test("cleanMarkdown / parseJinaResponse", () => {
  assert.equal(cleanMarkdown("![img](http://x/y.png)\n[Click here](https://a.com/(b)) now"), "Click here now");
  const r = parseJinaResponse("Title: Pancakes\n\nURL Source: https://x\n\nMarkdown Content:\n# Pancakes\n![](a.png)\n- 1 egg");
  assert.equal(r.title, "Pancakes");
  assert.equal(r.text, "# Pancakes\n\n- 1 egg");
});

test("focusRecipeText keeps the window around the ingredients heading", () => {
  const long = "x".repeat(50_000) + "\nמצרכים:\n- 2 ביצים\n" + "y".repeat(50_000);
  const out = focusRecipeText(long, 10_000);
  assert.equal(out.length, 10_000);
  assert.ok(out.includes("מצרכים:\n- 2 ביצים"));
  assert.equal(focusRecipeText("short"), "short");
});

function mockFetch(handler) {
  const original = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    const [status, body] = handler(String(url));
    return new Response(body, { status });
  };
  return { urls, restore: () => (globalThis.fetch = original) };
}

const PAGE = "https://cooking.example.com/recipes/42?ref=a%20b";

test("fetchRecipePage uses Jina first", async () => {
  const m = mockFetch(() => [200, "Title: Soup\n\nMarkdown Content:\n" + "Ingredients: carrots. ".repeat(20)]);
  try {
    const stages = [];
    const page = await fetchRecipePage("cooking.example.com/recipes/42", (s) => stages.push(s));
    assert.equal(page.via, "jina");
    assert.equal(page.title, "Soup");
    assert.deepEqual(stages, ["jina"]);
    assert.equal(m.urls[0], "https://r.jina.ai/https://cooking.example.com/recipes/42");
  } finally {
    m.restore();
  }
});

test("fetchRecipePage falls back to AllOrigins and prefers JSON-LD", async () => {
  const m = mockFetch((url) => (url.startsWith("https://r.jina.ai/") ? [451, "blocked"] : [200, LD_HTML]));
  try {
    const stages = [];
    const page = await fetchRecipePage(PAGE, (s) => stages.push(s));
    assert.equal(page.via, "allorigins");
    assert.equal(page.structured, true);
    assert.match(page.text, /2 cups flour/);
    assert.deepEqual(stages, ["jina", "allorigins"]);
    assert.equal(m.urls[1], "https://api.allorigins.win/raw?url=" + encodeURIComponent(new URL(PAGE).toString()));
  } finally {
    m.restore();
  }
});

test("fetchRecipePage: Jina bot wall → AllOrigins HTML text", async () => {
  const m = mockFetch((url) =>
    url.startsWith("https://r.jina.ai/")
      ? [200, "Title: Just a moment...\n\nMarkdown Content:\nJust a moment... Checking your browser" + " .".repeat(120)]
      : [200, `<html><title>Pie</title><body><article>${"<p>Ingredients: apples, flour, butter.</p>".repeat(20)}</article></body></html>`],
  );
  try {
    const page = await fetchRecipePage(PAGE);
    assert.equal(page.via, "allorigins");
    assert.equal(page.structured, false);
    assert.equal(page.title, "Pie");
    assert.match(page.text, /apples, flour/);
  } finally {
    m.restore();
  }
});

test("fetchRecipePage errors: invalid URL, both services down, empty page", async () => {
  await assert.rejects(fetchRecipePage("hello world"), (e) => e instanceof UrlImportError && e.kind === "invalid_url");

  let m = mockFetch(() => [500, "err"]);
  try {
    await assert.rejects(fetchRecipePage(PAGE), (e) => e.kind === "fetch_failed" && /להדביק/.test(e.message) && /צילום מסך|לצלם מסך/.test(e.message));
  } finally {
    m.restore();
  }

  m = mockFetch(() => [200, "<html><body>hi</body></html>"]);
  try {
    await assert.rejects(fetchRecipePage(PAGE), (e) => e.kind === "no_content");
  } finally {
    m.restore();
  }
});
