// src/components/terms/TermsFooter.jsx
import { useLocation, useNavigate } from "react-router-dom";

function getSafeReturnPath(value) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

export default function TermsFooter({
  agreed,
  onAgreeChange,
  onAccept,
  isSubmitting,
  submitError,
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const canProceed = agreed === true;

  const continueAfterAccept = () => {
    const returnTo = getSafeReturnPath(
      new URLSearchParams(location.search).get("returnTo")
    );

    if (returnTo) {
      navigate(returnTo, { replace: true });
      return;
    }

    // A Terms page opened in a new tab has no useful history to go back to.
    // Use the previous page when one exists, otherwise take the user home.
    if (typeof window !== "undefined" && window.history.length > 1) {
      navigate(-1);
      return;
    }

    navigate("/", { replace: true });
  };

  const handleAccept = () => {
    if (!canProceed || isSubmitting) return;
    onAccept({ onSuccess: continueAfterAccept });
  };

  const buttonLabel = isSubmitting
    ? "Saving..."
    : canProceed
    ? "I agree and continue"
    : "Tick the box to continue";

  return (
    <footer className="terms-footer">
      <div className="terms-footer__copy">
        <span className="terms-footer__eyebrow">NEXT STEP</span>
        <strong>Read the terms, then continue.</strong>
        <p>You can read these terms again any time.</p>
      </div>

      <div className="terms-footer__actions">
        <label className="terms-footer__checkbox-label">
          <input
            type="checkbox"
            className="terms-footer__checkbox"
            checked={agreed}
            disabled={isSubmitting}
            onChange={(e) => onAgreeChange(e.target.checked)}
            aria-label="I agree to these terms"
          />
          <span>I have read and agree to these terms</span>
        </label>

        <button
          type="button"
          className={`terms-footer__btn ${
            canProceed && !isSubmitting
              ? "terms-footer__btn--active"
              : "terms-footer__btn--disabled"
          }`}
          onClick={handleAccept}
          disabled={!canProceed || isSubmitting}
          aria-disabled={!canProceed || isSubmitting}
          aria-label={
            canProceed
              ? "Agree to the terms and continue"
              : "Tick the box to continue"
          }
        >
          {buttonLabel}
          <span className="terms-footer__btn-arrow" aria-hidden="true">→</span>
        </button>
      </div>

      {submitError && (
        <p
          className="terms-footer__error"
          role="alert"
          aria-live="polite"
        >
          {submitError}
        </p>
      )}
    </footer>
  );
}
