// src/components/terms/TermsHeader.jsx
import { useNavigate }  from "react-router-dom";
import { TERMS_CONFIG } from "../../constants/termsConfig";

export default function TermsHeader() {
  const navigate = useNavigate();

  return (
    <header className="terms-header">
      <div className="terms-header__bar">
        <button
          type="button"
          className="terms-header__back-btn"
          onClick={() => navigate(-1)}
          aria-label="Go back to previous page"
        >
          <span className="terms-header__back-icon" aria-hidden="true">←</span>
          <span>Back</span>
        </button>

        <div className="terms-header__brand" aria-label={`${TERMS_CONFIG.platformName} legal centre`}>
          <span className="terms-header__brand-mark" aria-hidden="true">L</span>
          <span className="terms-header__brand-copy">
            <strong>{TERMS_CONFIG.platformName}</strong>
            <small>Legal centre</small>
          </span>
        </div>

        <span className="terms-header__badge">
          <span className="terms-header__badge-dot" aria-hidden="true" />
          Public document
        </span>
      </div>

      <div className="terms-header__hero">
        <div className="terms-header__hero-copy">
          <p className="terms-header__eyebrow">TERMS OF SERVICE</p>
          <h1 className="terms-header__title">
            Clear rules for a better marketplace.
          </h1>
          <p className="terms-header__subtitle">
            Please take a few minutes to understand how buying, selling, and
            using {TERMS_CONFIG.platformName} works.
          </p>
        </div>

        <div className="terms-header__meta" aria-label="Document details">
          <div className="terms-header__meta-item">
            <span className="terms-header__meta-label">Effective</span>
            <strong>{TERMS_CONFIG.effectiveDate}</strong>
          </div>
          <div className="terms-header__meta-item">
            <span className="terms-header__meta-label">Read time</span>
            <strong>{TERMS_CONFIG.estimatedReadMinutes} min</strong>
          </div>
          <div className="terms-header__meta-item">
            <span className="terms-header__meta-label">Version</span>
            <strong>{TERMS_CONFIG.version}</strong>
          </div>
        </div>
      </div>
    </header>
  );
}
