// src/pages/TermsAndConditions.jsx
import { useEffect }          from "react";
import { useTermsAcceptance } from "../hooks/useTermsAcceptance";
import { getEnabledSections } from "../data/legal/termsSections";
import { logTermsViewed }     from "../services/legal/legalAuditService";
import { TERMS_CONFIG }       from "../constants/termsConfig";

import {
  TermsHeader,
  TermsFooter,
} from "../components/terms";

import "../styles/terms/base.css";
import "../styles/terms/warning-card.css";
import "../styles/terms/sections.css";
import "../styles/terms/responsive.css";
import "../styles/terms/accessibility.css";

// ── Resolve enabled sections once outside the component ──
// Prevents recomputing on every render
const ENABLED_SECTIONS = getEnabledSections();
const NAV_SECTIONS = ENABLED_SECTIONS.filter(({ title }) => title);

/**
 * Terms and Conditions page.
 *
 * Responsibilities:
 *   - Compose layout and section components
 *   - Keep the acceptance action simple and explicit
 *   - Log page view for legal audit trail
 */
export default function TermsAndConditions() {
  const {
    agreed,
    setAgreed,
    isSubmitting,
    submitError,
    handleAccept,
  } = useTermsAcceptance({ userId: null });

  useEffect(() => {
    logTermsViewed(null);
  }, []);

  return (
    <div className="terms-page-shell">
      {/* Skip navigation for keyboard and screen reader users */}
      <a className="skip-to-content" href="#terms-main">
        Skip to content
      </a>

      <div className="terms-container">
        <TermsHeader />

        <div className="terms-layout">
          <aside className="terms-toc" aria-label="Terms navigation">
            <div className="terms-toc__inner">
              <p className="terms-toc__eyebrow">ON THIS PAGE</p>
              <nav>
                <ol className="terms-toc__list">
                  {NAV_SECTIONS.map(({ id, title }) => (
                    <li key={id}>
                      <a className="terms-toc__link" href={`#section-${id}`}>
                        {title}
                      </a>
                    </li>
                  ))}
                </ol>
              </nav>
            </div>
          </aside>

          <div className="terms-document">
            <div className="terms-notice" role="note">
              <span className="terms-notice__icon" aria-hidden="true">i</span>
              <div>
                <strong>Please read these terms</strong>
                <p>
                  Read the rules below, then tick the box when you are ready
                  to continue.
                </p>
              </div>
            </div>

            <main
              id="terms-main"
              className="terms-content"
              aria-label={`${TERMS_CONFIG.platformName} Terms and Conditions document`}
            >
              <div className="terms-intro">
                <div className="terms-intro__icon" aria-hidden="true">L</div>
                <div>
                  <p className="terms-intro__eyebrow">ABOUT THESE TERMS</p>
                  <p className="terms-intro__copy">
                    {TERMS_CONFIG.platformName} brings buyers and sellers together
                    across local listings and Market orders. These terms apply
                    when you browse, buy, sell, message, or use our platform.
                  </p>
                  <p className="terms-intro__hint">
                    Extra payment, delivery, return, or refund rules may also
                    appear on a listing or order.
                  </p>
                </div>
              </div>

              {ENABLED_SECTIONS.map(({ id, component: Section }) => (
                <Section key={id} />
              ))}
            </main>
          </div>
        </div>

        <TermsFooter
          agreed={agreed}
          onAgreeChange={setAgreed}
          onAccept={handleAccept}
          isSubmitting={isSubmitting}
          submitError={submitError}
        />
      </div>
    </div>
  );
}
