// Core 4.1.0: the words of Core Control's lines in Activities (notices.ts). Pure, so node tests read it.
type Words = (text: string, vars?: Record<string, string | number>) => string;

export function noticeWords(kind: string, name: string, t: Words): { text: string; detail: string; warn: boolean } | null {
  if (kind === "double") return { text: t("{program} reads your controller too", { program: name }),
    detail: t("Presses may count twice. Close it when you're done, and Core looks again before your next game."), warn: false };
  if (kind === "missing") return { text: t("Core's controller didn't show up in time"),
    detail: t("{game} started anyway. If its buttons do nothing, close it and start it again.", { game: name }), warn: true };
  return null;
}
