import useIsDesktop from "../hooks/useIsDesktop";
import MinimartPageMobile from "./MinimartPageMobile";
import MinimartPageDesktop from "./MinimartPageDesktop";

/* Viewport switch, same convention as HomePage.jsx: desktop (≥1024px)
   gets its own professional layout; mobile keeps the shipped page.
   Route /minimart in App.jsx is unchanged. */
export default function MinimartPage(props) {
  const isDesktop = useIsDesktop();
  return isDesktop ? (
    <MinimartPageDesktop />
  ) : (
    <MinimartPageMobile {...props} />
  );
}
