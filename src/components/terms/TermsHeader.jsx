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
          aria-label="Go back"
        >
          <span className="terms-header__back-icon" aria-hidden="true">←</span>
          <span>Back</span>
        </button>

        <div className="terms-header__brand" aria-label={`${TERMS_CONFIG.platformName} legal page`}>
          <span className="terms-header__brand-mark" aria-hidden="true">L</span>
          <span className="terms-header__brand-copy">
            <strong>{TERMS_CONFIG.platformName}</strong>
            <small>Legal</small>
          </span>
        </div>

        <span className="terms-header__badge">
          <span className="terms-header__badge-dot" aria-hidden="true" />
          Official terms
        </span>
      </div>

      <div className="terms-header__hero">
        <div className="terms-header__hero-copy">
          <p className="terms-header__eyebrow">TERMS &amp; CONDITIONS</p>
          <h1 className="terms-header__title">
            {TERMS_CONFIG.platformName} terms and conditions
          </h1>
          <p className="terms-header__subtitle">
            Read these simple rules before you use {TERMS_CONFIG.platformName}.
          </p>
        </div>

        <div className="terms-header__meta" aria-label="Terms details">
          <div className="terms-header__meta-item">
            <span className="terms-header__meta-label">Starts</span>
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
