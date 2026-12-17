// Build-time SVG sanitizer for the official logo files. It only removes active or external
// content; it never changes paths, colors or geometry (the logo must stay unchanged).
export function sanitizeSvg(svg: string): string {
  let out = svg;
  out = out.replace(/<\?xml[^>]*\?>/g, (m) => m); // keep the XML declaration if present
  out = out.replace(/<script[\s\S]*?<\/script\s*>/gi, '');
  out = out.replace(/<script[^>]*\/>/gi, '');
  out = out.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '');
  out = out.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // href / xlink:href only to in-document fragments
  out = out.replace(/\s(xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _x, _q, d, s) => {
    const v = (d ?? s ?? '').trim();
    return v.startsWith('#') ? m : '';
  });
  // url(...) only to in-document fragments
  out = out.replace(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (m, _q, v: string) => (v.trim().startsWith('#') ? m : 'none'));
  out = out.replace(/@import[^;]*;/gi, '');
  return out;
}
