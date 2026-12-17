// Build-time check for the official logo files. The logo must stay exactly as published, so
// nothing is ever stripped or rewritten: a file with any active or external content stops the
// build instead (fail closed). A false alarm only fails the build; it can never let content in.
const FORBIDDEN: [RegExp, string][] = [
  [/<\s*\/?\s*script\b/i, 'a script element'],
  [/<\s*foreignObject\b/i, 'a foreignObject element'],
  [/<\s*(iframe|object|embed|audio|video|animate|set|handler|listener)\b/i, 'an embedding or animation element'],
  [/<!\s*(DOCTYPE|ENTITY)\b/i, 'a DOCTYPE or entity declaration'],
  [/\son[a-z]*\s*=/i, 'an event handler attribute'],
  [/javascript\s*:/i, 'a javascript: URL'],
  [/@import\b/i, 'a CSS @import'],
];

/** Returns the SVG unchanged, or throws if it holds anything but static drawing. */
export function checkSvg(svg: string, file = 'svg'): string {
  for (const [re, what] of FORBIDDEN) if (re.test(svg)) throw new Error(`${file}: refused, it contains ${what}`);
  // Links and url() may only point inside the document (#id).
  for (const m of svg.matchAll(/\shref\s*=\s*(["'])(.*?)\1/gi)) if (!m[2].trim().startsWith('#')) throw new Error(`${file}: refused, it links outside itself (${m[2]})`);
  for (const m of svg.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) if (!m[2].trim().startsWith('#')) throw new Error(`${file}: refused, url() points outside itself (${m[2]})`);
  return svg;
}
