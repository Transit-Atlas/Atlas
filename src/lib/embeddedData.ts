/**
 * A prerendered page's own data, from the <script type="application/json" id=...> the prerender embedded next to the app root;
 * null when absent or unreadable. `from` is another page's HTML, read by fetchPageDocument.
 */
export function readEmbeddedJson<T>(id: string, from?: Document): T | null {
  const doc = from ?? (typeof document === 'undefined' ? null : document);
  try {
    const raw = doc?.getElementById(id)?.textContent;
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

const appScript = (doc: Document) => doc.querySelector('script[type="module"][src]')?.getAttribute('src');

/**
 * CIV-6157: another Atlas page's HTML, as the site serves it, for a page reached by a link inside Atlas. Null when it can't be
 * had, or when it comes from a newer deploy than the code running here, whose data this code may not read right.
 */
export async function fetchPageDocument(path: string): Promise<Document | null> {
  try {
    const response = await fetch(path);
    if (!response.ok) return null;
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    return appScript(page) === appScript(document) ? page : null;
  } catch {
    return null;
  }
}
