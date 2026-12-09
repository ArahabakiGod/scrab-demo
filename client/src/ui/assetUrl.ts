
export function assetHref(path: string): string {
  return new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href;
}

export function cssUrl(path: string): string {
  return `url("${assetHref(path)}")`;
}
