import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";

/* ══════════════════════════════════════════════════════════════
   MobileMenuDrawer — the Testpage hamburger menu, split out of
   Testpage.jsx. Controlled by the parent (open / onClose), slides
   in from the LEFT, keeps the overlay, focus trap and Escape
   handling (Escape/scroll-lock effect lives in the parent).
══════════════════════════════════════════════════════════════ */
export default function MobileMenuDrawer({ open, onClose, items = [] }) {
  const navigate = useNavigate();

  /* ── focus trap for drawer ──────────────────────────────── */
  const handleDrawerKeyDown = (e) => {
    if (e.key !== "Tab") return;
    const drawer = e.currentTarget;
    const focusable = drawer.querySelectorAll(
      'button, a, [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className={`lm-mobile-overlay${open ? " open" : ""}`}
      onClick={onClose}
      aria-hidden={!open}
    >
      <nav
        className="lm-mobile-drawer"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleDrawerKeyDown}
        aria-label="Main navigation"
      >
        <button
          className="lm-mobile-drawer-close"
          onClick={onClose}
          aria-label="Close navigation menu"
        >
          <X size={22} strokeWidth={2.4} />
        </button>

        {items.map((item) => (
          <button
            key={item.label}
            className="lm-mobile-link"
            onClick={() => {
              navigate(item.path);
              onClose();
            }}
          >
            {item.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
