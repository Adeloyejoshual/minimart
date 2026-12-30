// src/pages/TermsAndConditions.jsx
import { useEffect }          from "react";
import { useTermsScroll }     from "../hooks/useTermsScroll";
import { useTermsAcceptance } from "../hooks/useTermsAcceptance";
import { getEnabledSections } from "../data/legal/termsSections";
import { logTermsViewed }     from "../services/legal/legalAuditService";
import { TERMS_CONFIG }       from "../constants/termsConfig";

import {
  TermsHeader,
  TermsFooter,
  ProgressBar,
} from "../components/terms";

import "../styles/terms/base.css";
import "../styles/terms/progress-bar.css";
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
 *   - Wire scroll tracking and acceptance hooks
 *   - Pass props downward — no business logic here
 *   - Log page view for legal audit trail
 */
export default function TermsAndConditions() {
  const {
    contentRef,
    scrollProgress,
    hasRead,
    setHasRead,
  } = useTermsScroll();

  const {
    agreed,
    setAgreed,
    isSubmitting,
    submitError,
    handleAccept,
  } = useTermsAcceptance({ setHasRead, userId: null });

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
        <ProgressBar progress={scrollProgress} />

        <div className="terms-layout">
          <aside className="terms-toc" aria-label="Terms navigation">
            <div className="terms-toc__inner">
              <p className="terms-toc__eyebrow">IN THIS DOCUMENT</p>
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
                <strong>Read before you continue</strong>
                <p>
                  Scroll through the full document, then confirm that you
                  understand and agree to these Terms.
                </p>
              </div>
            </div>

            <main
              id="terms-main"
              className="terms-content"
              ref={contentRef}
              aria-label={`${TERMS_CONFIG.platformName} Terms and Conditions document`}
            >
              <div className="terms-intro">
                <div className="terms-intro__icon" aria-hidden="true">L</div>
                <div>
                  <p className="terms-intro__eyebrow">WELCOME TO {TERMS_CONFIG.platformName.toUpperCase()}</p>
                  <p className="terms-intro__copy">
                    {TERMS_CONFIG.platformName} brings buyers and sellers together
                    across local listings and Market orders. These Terms apply
                    whenever you browse, buy, sell, message, or otherwise use
                    our platform.
                  </p>
                  <p className="terms-intro__hint">
                    Service-specific payment, delivery, return, and refund
                    information may also appear on an individual listing or
                    order.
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
          hasRead={hasRead}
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
