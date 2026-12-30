// src/utils/termsValidation.js
import { TERMS_VERSION } from "../constants/termsVersion";

/**
 * Returns true when the user has explicitly checked the agreement box.
 * Reading progress is not used as a hidden requirement.
 */
export function isAcceptanceValid({ agreed }) {
  return agreed === true;
}

/**
 * Returns true if the given version string matches
 * the current deployed terms version.
 */
export function isCurrentVersion(version) {
  return version === TERMS_VERSION;
}
