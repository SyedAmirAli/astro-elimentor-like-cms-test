/** slug <-> route: `home` -> `/`, `about` -> `/about`, `services--web` -> `/services/web`. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:(?:-|--)[a-z0-9]+)*$/;

export function routeFromSlug(slug: string): string {
  return slug === 'home' ? '/' : `/${slug.replaceAll('--', '/')}`;
}

export function normalizeRoute(pathname: string): string {
  const route = pathname.replace(/\.html$/, '').replace(/\/index$/, '').replace(/\/+$/, '');
  return route === '' ? '/' : route;
}

export function slugFromRoute(pathname: string): string {
  const route = normalizeRoute(pathname);
  return route === '/' ? 'home' : route.slice(1).replaceAll('/', '--');
}

export const fileSlug = (file: string): string => file.split('/').pop()!.replace(/\.json$/, '');
