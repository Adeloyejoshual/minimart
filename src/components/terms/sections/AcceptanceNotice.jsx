// src/components/terms/sections/AcceptanceNotice.jsx
import WarningCard from "../WarningCard";

export default function AcceptanceNotice() {
  return (
    <WarningCard variant="success">
      By clicking <strong>"I agree and continue"</strong>, you confirm that
      you have read and accept these terms.
    </WarningCard>
  );
}
