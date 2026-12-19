// Short names for Windows audio devices (Vonn, 19 Dec: "LG TV" instead of "LG TV SSCR2 (NVIDIA High
// Definition Audio)", "Steam mic"). Windows names an endpoint "<what it is> (<the driver's device>)":
// keep the part that tells devices apart, drop driver and vendor words, model codes and generic words.
// The full name shows only on the focused row, in one small line (1.3.0).

/** Words that only say what kind of endpoint it is: when the first part is just these, the device part names it. */
const GENERIC = /^(?:\d+\s*-\s*)?(?:speakers?|headphones?|headset|earphones?|microphone(?: array)?|mic|line(?: in| out)?|digital(?: audio| output)?(?: \(s\/pdif\))?|s\/pdif|spdif|output|input|stereo mix|realtek digital output|speakers?\/headphones?|headset (?:microphone|earphone)|hands-free(?: ag audio)?|audio|sound)$/i;

/** Driver, vendor and connection words that say nothing about which device it is. */
const NOISE: RegExp[] = [
  /\((?:r|tm)\)|[®™]/gi,
  /\b(?:nvidia|amd|intel(?:\(r\))?|realtek|conexant|synaptics|via|c-media)\b(?=.*\S)/gi,
  /\bhigh definition audio(?: device)?\b/gi,
  /\b(?:usb|bluetooth|wireless|hd)\s+audio(?: device)?\b/gi,
  /\baudio device\b/gi,
  /\bwireless controller\b/gi,
  /\bstreaming\b/gi,
  /\bdevice\b/gi,
];

/** A model code: letters and digits mixed (SSCR2, Q80T, WH-1000XM4), not a plain word or number. */
const MODEL = /^(?=.*\d)(?=.*[a-z])[a-z0-9-]{3,}$/i;

function tidy(text: string) {
  let value = text;
  for (const pattern of NOISE) value = value.replace(pattern, " ");
  return value.replace(/^\d+\s*-\s*/, "").replace(/\s{2,}/g, " ").replace(/^[\s,-]+|[\s,-]+$/g, "");
}

function withoutModel(text: string) {
  const words = text.split(" ");
  // Drop trailing model codes, but keep at least one word.
  while (words.length > 1 && MODEL.test(words[words.length - 1])) words.pop();
  return words.join(" ");
}

/** The device's short name, for tiles and rows. Falls back to the full name if nothing is left. */
export function shortDeviceName(name: string | null | undefined): string {
  const full = (name ?? "").trim();
  if (!full) return "";
  const plain = full.replace(/\((?:r|tm)\)|[®™]/gi, "");
  // The last bracketed part is the driver's device: "Digital Audio (S/PDIF) (High Definition Audio Device)".
  const split = /^(.*\S)\s*\(([^()]*)\)\s*$/.exec(plain);
  const first = (split ? split[1] : plain).trim();
  const device = split ? tidy(split[2]) : "";
  const named = (text: string) => !!text && !GENERIC.test(text);
  // "Speakers (Steam Streaming Speakers)" is named by its device part; "LG TV SSCR2 (NVIDIA ...)" by its first part.
  let base = GENERIC.test(first) ? (named(device) ? device : tidy(first) || first) : tidy(first) || device;
  // "Microphone (Steam Streaming Microphone)" → "Steam mic"; a lone "Microphone" stays as it is.
  base = base.replace(/(\S)\s+microphone\b/gi, "$1 mic");
  if (/^mic/i.test(first) && GENERIC.test(first) && named(device) && !/\bmic\b/i.test(base)) base = `${base} mic`;
  base = base.replace(/(\S)\s+(speakers|headphones)\b/gi, (_, end: string, kind: string) => `${end} ${kind.toLowerCase()}`);
  base = withoutModel(base).trim();
  const short = base || full;
  return short.length > 28 ? short.slice(0, 27).trimEnd() + "…" : short;
}

/** A device's short name for device lists (Quick settings' choices in Aster mode). The full Windows name
 *  shows in one small line only on the focused option (CSS: core-control-center.css), never wrapped. */
export function DeviceOption({ name }: { name: string }) {
  const short = shortDeviceName(name);
  return <span className="core-device-option" title={name}><span>{short}</span>{short !== name && <small>{name}</small>}</span>;
}
