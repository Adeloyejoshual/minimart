// src/hooks/useTermsAcceptance.js
import { useState, useEffect, useCallback } from "react";
import { hasAcceptedCurrentVersion }        from "../utils/termsStorage";
import { postAcceptance }                   from "../services/legal/acceptanceService";

/**
 * Manages terms acceptance, version checks, local storage, and backend
 * submission. The checkbox is the clear consent action; users are not
 * blocked by a hidden scroll requirement.
 *
 * @param {object} options
 * @param {string|null} options.userId - Authenticated user ID (optional)
 */
export function useTermsAcceptance({ userId = null } = {}) {
  const [agreed,          setAgreed         ] = useState(false);
  const [alreadyAccepted, setAlreadyAccepted] = useState(false);
  const [isSubmitting,    setIsSubmitting   ] = useState(false);
  const [submitError,     setSubmitError    ] = useState(null);

  useEffect(() => {
    if (hasAcceptedCurrentVersion()) {
      setAgreed(true);
      setAlreadyAccepted(true);
    }
  }, []);

  const handleAccept = useCallback(
    async ({ onSuccess } = {}) => {
      if (!agreed) return;

      setIsSubmitting(true);
      setSubmitError(null);

      const result = await postAcceptance(userId);

      setIsSubmitting(false);

      if (result.success || !userId) {
        if (onSuccess) onSuccess();
      } else {
        setSubmitError(
          "We could not save your acceptance online. Your copy was saved here."
        );
        if (onSuccess) onSuccess();
      }
    },
    [agreed, userId]
  );

  return {
    agreed,
    setAgreed,
    alreadyAccepted,
    isSubmitting,
    submitError,
    handleAccept,
  };
}
