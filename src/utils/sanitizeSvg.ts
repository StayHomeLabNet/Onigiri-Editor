/**
 * Defense-in-depth sanitizer for rendered SVG (e.g., Mermaid diagrams) before
 * injecting into the DOM via dangerouslySetInnerHTML / innerHTML.
 * Strips <script>, <iframe>, <object>, <embed>, <foreignObject> scripts,
 * inline on* event handlers, and javascript:/vbscript:/data:text/html URIs.
 */
export function sanitizeRenderedSvg(rawSvg: string): string {
  if (!rawSvg) return '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
    if (doc.querySelector('parsererror')) {
      return rawSvg
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    }
    doc.querySelectorAll('script, iframe, object, embed').forEach((el) => el.remove());
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if (
          (name === 'href' || name === 'xlink:href' || name === 'src') &&
          (val.startsWith('javascript:') ||
            val.startsWith('vbscript:') ||
            val.startsWith('data:text/html'))
        ) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return new XMLSerializer().serializeToString(doc.documentElement);
  } catch {
    return rawSvg
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  }
}
