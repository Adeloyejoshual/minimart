import useIsDesktop from "../hooks/useIsDesktop";
import TestpageMobile from "./TestpageMobile";
import TestpageDesktop from "./TestpageDesktop";

/* THE home page switcher (was Testpage.jsx): desktop (≥1024px) gets
   its own professional layout; mobile keeps the shipped page.
   Routed at /, /loemart and /loemart/testpage in App.jsx. */
export default function Testpage() {
  const isDesktop = useIsDesktop();
  return isDesktop ? <TestpageDesktop /> : <TestpageMobile />;
}
