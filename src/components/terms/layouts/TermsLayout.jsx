// src/components/terms/layouts/TermsLayout.jsx

/**
 * Structural shell for the Terms page.
 * Keeps the header, notice, document, and acceptance footer separate from
 * the legal content itself.
 */
export default function TermsLayout({
  header,
  notice,
  content,
  footer,
}) {
  return (
    <div className="terms-layout">
      <div className="terms-layout__top">
        {header}
        {notice}
      </div>

      <div className="terms-layout__body">
        {content}
      </div>

      <div className="terms-layout__footer">
        {footer}
      </div>
    </div>
  );
}
