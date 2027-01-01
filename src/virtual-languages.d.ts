// Aster, © 2026 LoZazaMastro. GPL-3.0-or-later with the terms in NOTICE.md: keep this line.
/** Made by the build, one for each language written in locales/*.ts (vite-languages.ts). */
declare module "virtual:aster-language/*" {
  const strings: Record<string, string | { one?: string; few?: string; many?: string; other: string }>;
  export default strings;
}
