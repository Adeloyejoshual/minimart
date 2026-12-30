// src/components/terms/sections/PaymentsSection.jsx
import TermsSection from "../TermsSection";
import WarningCard  from "../WarningCard";
import { TERMS_CONFIG } from "../../../constants/termsConfig";

export default function PaymentsSection() {
  return (
    <TermsSection id="payments" title="2. Payment and Transactions">
      <WarningCard variant="warning">
        <strong>Important:</strong> {TERMS_CONFIG.platformName} may provide
        different payment experiences depending on the service you use.
        Review the payment instructions shown at checkout or on the listing.
        We do not guarantee every transaction between users.
      </WarningCard>

      <ul>
        <li>
          <strong>Stay alert before paying</strong> — never send money for
          delivery fees, commitment fees, reservation fees, or any unexpected
          upfront cost outside the official instructions for your order.
        </li>
        <li>
          For direct user-to-user listings, inspect the item and confirm the
          seller and payment details before transferring funds or handing over
          cash.
        </li>
        <li>
          {TERMS_CONFIG.platformName} is not responsible for financial loss
          resulting from direct transactions between users.
        </li>
        <li>
          Market orders may have separate checkout, delivery, return, refund,
          and payment-provider rules. Follow the instructions shown for that
          order and keep your payment confirmation.
        </li>
        <li>
          For direct user-to-user transactions, payment disputes are primarily
          between the buyer and seller. For Market orders, use the support and
          return instructions provided with the order.
        </li>
      </ul>
    </TermsSection>
  );
}
