import { useEffect, useState, type MouseEvent } from "react";
function currentPage() {
  return new URL(location.href);
}
export function usePage() {
  const [page, setPage] = useState(currentPage);
  useEffect(() => {
    const restore = () => setPage(currentPage());
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  function navigate(url: URL) {
    if (url.href === location.href) return;
    history.pushState(null, "", url);
    setPage(url);
  }
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    navigate(new URL(event.currentTarget.href));
    window.scrollTo(0, 0);
  }
  function filter(name: string, value: string) {
    const next = currentPage();
    next.searchParams.set(name, value);
    navigate(next);
  }
  return { path: page.pathname, query: page.searchParams, filter, follow };
}
