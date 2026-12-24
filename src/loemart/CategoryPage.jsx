import useIsDesktop from "../hooks/useIsDesktop";
import CategoryPageMobile from "./CategoryPageMobile";
import CategoryPageDesktop from "./CategoryPageDesktop";

/* Viewport switch, same convention as HomePage.jsx: desktop (≥1024px)
   gets its own professional layout; mobile keeps the shipped page.
   Route /0/category in App.jsx is unchanged. */
export default function CategoryPage() {
  const isDesktop = useIsDesktop();
  return isDesktop ? <CategoryPageDesktop /> : <CategoryPageMobile />;
}
