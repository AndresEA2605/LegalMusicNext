/**
 * Reads and consumes a one-shot `?new=1` creation intent from the browser URL
 * without forcing dynamic rendering or re-opening the wizard on reload.
 */
export function consumeCreateIntent(): boolean {
  if (typeof window === "undefined") return false;
  const url = new URL(window.location.href);
  if (url.searchParams.get("new") !== "1") return false;
  url.searchParams.delete("new");
  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  window.history.replaceState(window.history.state, "", nextUrl);
  return true;
}
