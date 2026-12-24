import useIsDesktop from "../hooks/useIsDesktop";
import TestpageMobile from "./TestpageMobile";
import TestpageDesktop from "./TestpageDesktop";

/* Viewport switch, same convention as HomePage.jsx: desktop (≥1024px)
   gets its own professional layout; mobile keeps the shipped page.
   Route /loemart/testpage in App.jsx is unchanged. */
export default function Testpage() {
  const isDesktop = useIsDesktop();
  return isDesktop ? <TestpageDesktop /> : <TestpageMobile />;
}
