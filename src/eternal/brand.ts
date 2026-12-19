// Core's name in Aster's interface text. Every string passes through t() / tIn() in src/i18n.ts,
// which calls coreBrand() once: "Aster" becomes "Core" in every language, except the few strings
// that are about Aster itself (credits, upstream's own builds).

/** English keys that keep the name Aster. */
const KEEP = new Set([
  "Support Aster’s development",
  "Cemu 2.6, Aster build",
]);

// "Aster" as a word, but not Aster.msi-style file names or AsterSomething identifiers.
const WORD = /\bAster\b(?!\.\w)/g;
// French and Italian elision before a vowel: «d’Aster» → «de Core», «l’Aster» → «Core».
const ELIDED_DE = /\bd[’']Aster\b/g;
const ELIDED_LE = /\bl[’']Aster\b/g;

/** Core's own wording for a few English strings (Vonn's 1.1.0 tour, 19 Dec). Only the English text
 *  changes: a translated string (text differs from its key) keeps its translation. */
const CORE_WORDS: Record<string, string> = {
  "Game options": "Options",
};

export function coreBrand(key: string, text: string): string {
  if (text === key && key in CORE_WORDS) return CORE_WORDS[key];
  if (KEEP.has(key) || !text.includes("Aster")) return text;
  return text.replace(ELIDED_DE, "de Core").replace(ELIDED_LE, "Core").replace(WORD, "Core");
}
