import useIsDesktop from "../hooks/useIsDesktop";
import SearchPageMobile from "./SearchPageMobile";
import SearchPageDesktop from "./SearchPageDesktop";

/* Viewport switch, same convention as HomePage.jsx: desktop (≥1024px)
   gets its own professional layout; mobile keeps the shipped page.
   Route /0/search in App.jsx is unchanged. */
export default function SearchPage() {
  const isDesktop = useIsDesktop();
  return isDesktop ? <SearchPageDesktop /> : <SearchPageMobile />;
}
