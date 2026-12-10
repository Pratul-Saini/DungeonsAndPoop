export type Route = { page: 'library' } | { page: 'create' } | { page: 'adventure'; id: string };

export const LIBRARY_HREF = '#/';
export const NEW_ADVENTURE_HREF = '#/new';
export const adventureHref = (id: string) => `#/adventures/${encodeURIComponent(id)}`;

export function parseRoute(hash: string): Route {
  if (hash === NEW_ADVENTURE_HREF) return { page: 'create' };
  const adventure = hash.match(/^#\/adventures\/([^/]+)$/);
  if (adventure?.[1]) return { page: 'adventure', id: decodeURIComponent(adventure[1]) };
  return { page: 'library' };
}
