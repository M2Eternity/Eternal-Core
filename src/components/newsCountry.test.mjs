import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { newsSourceCatalog } from "./newsSourceCatalog.ts";
import { removedNewsSource } from "./newsSourceName.ts";

// Exercise the setup, settings and widget selectors without mounting a WebView.
function excerpt(file, start, end) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, file);
  return source.slice(from, to).replace(/^export /gm, "");
}

const code = stripTypeScriptTypes([
  excerpt("./controlCenterNews.ts", "export const NEWS_CATEGORIES", "export interface Headline"),
  excerpt("./controlCenterNews.ts", "export function showsNewsTopic", "export function feedUrl"),
  excerpt("./SetupNews.tsx", "const continentFor:", "const feedCatalog"),
  excerpt("./NewsPreferences.tsx", "const sources =", "async function persist"),
  excerpt("./NewsPreferences.tsx", "export function newsCountryChoice", "export function NewsPreferences"),
  excerpt("./ControlCenterWidgets.tsx", "function configuredNewsFeeds", "// News is read"),
  "({ continentFor, newsCountryChoice, newsCountryFor, configuredNewsFeeds, defaultNewsFeedsForCountry, categoriesFor, chosenHeadlines, newsFeedsForCountry, NEWS_TOPICS })",
].join("\n"));

function selectors(lang = "it", system = "it-IT", persist = () => {}) {
  return runInNewContext(code, {
    newsSourceCatalog, removedNewsSource, language: () => lang, locale: () => lang,
    navigator: { language: system }, persist,
  });
}

test("North Macedonia is in Europe and the settings picker uses the interface language", () => {
  for (const lang of ["it", "en", "de", "fr", "es", "ru", "mk", "sq"]) {
    const { continentFor, newsCountryChoice } = selectors(lang);
    assert.equal(continentFor.MK, "Europe");
    const { options } = newsCountryChoice();
    const matches = options.filter(([id]) => id === "MK");
    assert.equal(matches.length, 1);
    const label = matches[0][1];
    assert.equal(label, new Intl.DisplayNames([lang], { type: "region" }).of("MK"));
    assert.notEqual(label, "MK");
    if (lang === "it") assert.equal(label, "Macedonia del Nord");
  }
});

test("Macedonian system tags survive an English UI fallback without overriding a saved country", () => {
  for (const tag of ["mk", "mk-MK", "mk_Cyrl_MK", "sq-MK", "en-MK"]) {
    const { newsCountryFor, newsCountryChoice } = selectors("en", tag);
    assert.equal(newsCountryFor(tag), "MK");
    assert.equal(newsCountryChoice().current, "MK");
    assert.equal(newsCountryChoice({ newsCountry: "IT" }).current, "IT");
    assert.equal(newsCountryFor("it"), "IT");
  }
  const { newsCountryFor } = selectors();
  for (const [locale, country] of [["en", "US"], ["pt-BR", "BR"], ["es-419", "MX"], ["bg", "BG"], ["mk-invalid!", "US"]]) {
    assert.equal(newsCountryFor(locale), country);
  }
});

test("no country is left without news by the topics that are off", () => {
  const { chosenHeadlines, defaultNewsFeedsForCountry, newsFeedsForCountry, NEWS_TOPICS } = selectors();
  const from = feeds => feeds.map(({ url, tags }) => ({ url, categories: tags }));
  for (const country of Object.keys(newsSourceCatalog)) {
    const feeds = defaultNewsFeedsForCountry(country);
    for (const off of NEWS_TOPICS) {
      const shown = chosenHeadlines(from(feeds), feeds, NEWS_TOPICS.filter(topic => topic !== off));
      assert.ok(shown.length > 0, `${country} without ${off}`);
    }
  }
  // Where an outlet covers what was chosen, what was not chosen stays out, also while that outlet is still being read.
  const feeds = [{ url: "a", tags: ["politics"] }, { url: "b", tags: ["games"] }];
  assert.deepEqual([...chosenHeadlines(from(feeds), feeds, ["games"])].map(({ url }) => url), ["b"]);
  assert.equal(chosenHeadlines(from(feeds.slice(0, 1)), feeds, ["games"]).length, 0);
  assert.equal(chosenHeadlines(from(feeds), feeds, []).length, 0);
  // An outlet about a topic that is off never comes back with the general ones.
  const argentina = newsFeedsForCountry("AR");
  const sport = argentina.filter(({ tags }) => tags.includes("sports")).map(({ url }) => url);
  assert.ok(sport.length > 0);
  const calm = [...chosenHeadlines(from(argentina), argentina, NEWS_TOPICS.filter(topic => !["politics", "sports"].includes(topic)))];
  assert.ok(calm.length > 0);
  assert.ok(calm.every(({ url }) => !sport.includes(url)));
  // A source Aster no longer reads does not count as covering its topic.
  const general = { url: "https://example.org/general", tags: ["politics"] };
  const old = [general, { url: "https://www.gazzetta.it/rss/home.xml", tags: ["sports"] }];
  assert.ok(removedNewsSource(old[1].url));
  assert.equal(chosenHeadlines(from([general]), old, ["sports"]).length, 1);
  // The topics of a player's own source are known once it has been read.
  assert.equal(chosenHeadlines(from([general]), [general, { url: "https://example.org/own" }], ["games"], true).length, 0);
});

test("selecting North Macedonia supplies the widget and retains custom feeds and explicit opt-outs", () => {
  let saved;
  const { newsCountryChoice, configuredNewsFeeds, defaultNewsFeedsForCountry } = selectors("it", "it-IT", update => { saved = update; });
  const custom = { url: "https://example.org/rss", name: "Custom" };
  const italian = defaultNewsFeedsForCountry("IT");
  const defaults = defaultNewsFeedsForCountry("MK");
  assert.ok(defaults.length > 0);
  assert.ok(defaults.every(feed => feed.name && feed.url.startsWith("https://") && !removedNewsSource(feed.url)));
  newsCountryChoice({ newsCountry: "IT", newsFeeds: [...italian, custom] }).choose("MK");
  assert.equal(saved.newsCountry, "MK");
  const widget = prefs => configuredNewsFeeds({ settings: { aster: prefs } });
  assert.deepEqual([...widget(saved)], [...defaults, custom]);
  assert.equal(widget({ newsCountry: "MK" }), defaults);
  assert.equal(widget({ newsCountry: "MK", newsFeeds: [] }).length, 0);
  assert.equal(widget({ newsCountry: "IT" }), italian);
});

test("Macedonian feed categories are available to topic filters", () => {
  const { categoriesFor } = selectors();
  for (const [tag, category] of Object.entries({
    Политика: "politics", Спорт: "sports", Гејминг: "games", Музика: "music", Филм: "cinema",
    Технологија: "tech", Култура: "art", Уметност: "art",
  })) assert.deepEqual([...categoriesFor([tag])], [category]);
});
