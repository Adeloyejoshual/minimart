// src/components/terms/sections/TermsChanges.jsx
import TermsSection from "../TermsSection";
import { TERMS_CONFIG } from "../../../constants/termsConfig";

export default function TermsChanges() {
  return (
    <TermsSection id="changes" title="12. Changes to Terms">
      <ul>
        <li>
          {TERMS_CONFIG.platformName} may update these Terms from time to time.
          Where required by law or where changes are material, registered users
          will be notified via email or in-app notification before the changes
          take effect.
        </li>
        <li>
          Non-material changes may take effect immediately upon publication to
          the platform.
        </li>
        <li>
          Continued use of the platform after any update constitutes your
          acceptance of the revised Terms.
        </li>
        <li>
          If you do not agree to the revised Terms, you must discontinue use of
          the platform and may request account deletion by contacting our
          support team.
        </li>
      </ul>
    </TermsSection>
  );
}
