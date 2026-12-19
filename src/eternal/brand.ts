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

// Core 1.2.0 (Vonn, 19 Dec): the Control Center is called "Core" wherever it is named, and its "Your game
// sessions" widget is "Recently played". English text only (Core's text is English); a translated string
// keeps its own words.
const RENAMED: Record<string, string> = {
  "Your game sessions": "Recently played",
  "{button} opens the Control Center from anywhere in Aster.": "{button} opens Core from anywhere.",
  "Press {button} to open the Control Center from anywhere in Aster.": "Press {button} to open Core from anywhere.",
};
const CONTROL_CENTER = /\b(?:(?:Aster|Core)[’']s |[Tt]he )?Control Center\b/g;

export function coreBrand(key: string, text: string): string {
  if (text === key && Object.hasOwn(RENAMED, key)) return RENAMED[key];
  if (text.includes("Control Center")) text = text.replace(CONTROL_CENTER, "Core");
  if (KEEP.has(key) || !text.includes("Aster")) return text;
  return text.replace(ELIDED_DE, "de Core").replace(ELIDED_LE, "Core").replace(WORD, "Core");
}
