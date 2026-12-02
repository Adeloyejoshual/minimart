/**
 * src/components/FloatingCartButton.jsx
 * Draggable floating cart — move up / down / sideways
 * Snaps to left or right edge on release · remembers position
 */

import React, { useRef, useState, useEffect, memo } from "react";
import { FiShoppingBag } from "react-icons/fi";
import "./styles/FloatingCartButton.css";

const POS_KEY = "lm-cart-btn-pos";
const SIZE = 56;
const PAD = 12;
const TOP_MIN = 70;
const DRAG_THRESHOLD = 8;

const clamp = (v, min, max) => Math.min(Math.max(v, min), max);

function loadPos() {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY) || "null");
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
  } catch {}
  return null;
}

function savePos(p) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(p));
  } catch {}
}

function bounds() {
  const w = typeof window !== "undefined" ? window.innerWidth : 360;
  const h = typeof window !== "undefined" ? window.innerHeight : 640;

  return {
    minX: PAD,
    maxX: Math.max(PAD, w - SIZE - PAD),
    minY: TOP_MIN,
    maxY: Math.max(TOP_MIN, h - SIZE - PAD),
  };
}

function defaultPos() {
  const b = bounds();
  return {
    x: b.maxX,
    y: Math.max(b.minY, window.innerHeight - SIZE - 110),
  };
}

function clampPos(p) {
  const b = bounds();
  return {
    x: clamp(p.x, b.minX, b.maxX),
    y: clamp(p.y, b.minY, b.maxY),
  };
}

function FloatingCartButton({ count = 0, onClick, icon }) {
  const [pos, setPos] = useState(() => {
    if (typeof window === "undefined") return null;
    const loaded = loadPos();
    return loaded ? clampPos(loaded) : null;
  });

  const [dragging, setDragging] = useState(false);

  const drag = useRef({
    active: false,
    moved: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

  useEffect(() => {
    const onResize = () => {
      setPos((p) => {
        const next = clampPos(p || defaultPos());
        savePos(next);
        return next;
      });
    };

    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const onPointerDown = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const cur = pos || defaultPos();
    drag.current = {
      active: true,
      moved: false,
      sx: e.clientX,
      sy: e.clientY,
      ox: cur.x,
      oy: cur.y,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const onPointerMove = (e) => {
    const d = drag.current;
    if (!d.active) return;

    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;

    if (!d.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      d.moved = true;
      setDragging(true);
    }

    if (!d.moved) return;

    setPos(
      clampPos({
        x: d.ox + dx,
        y: d.oy + dy,
      })
    );
  };

  const endDrag = (e) => {
    const d = drag.current;
    if (!d.active) return;

    const wasMoved = d.moved;
    d.active = false;
    setDragging(false);

    try {
      e?.currentTarget?.releasePointerCapture?.(e.pointerId);
    } catch {}

    if (wasMoved) {
      setPos((p) => {
        if (!p) return p;
        const mid = window.innerWidth / 2;
        const snapped = clampPos({
          x: p.x + SIZE / 2 < mid ? PAD : window.innerWidth - SIZE - PAD,
          y: p.y,
        });
        savePos(snapped);
        return snapped;
      });
    } else {
      e.preventDefault();
      onClick?.();
    }
  };

  const numericCount = Number(count) || 0;
  if (numericCount < 1) return null;

  const style = pos
    ? {
        left: pos.x,
        top: pos.y,
        right: "auto",
        bottom: "auto",
      }
    : {
        right: PAD,
        bottom: 110,
        left: "auto",
        top: "auto",
      };

  return (
    <button
      type="button"
      className={`mdp-float-cart${dragging ? " mdp-float-cart--dragging" : ""}`}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      aria-label={`View cart, ${numericCount} items. Drag to move.`}
    >
      <span className="mdp-float-cart__icon" aria-hidden="true">
        {icon || <FiShoppingBag size={22} />}
      </span>

      <span className="mdp-float-cart__badge">
        {numericCount > 99 ? "99+" : numericCount}
      </span>
    </button>
  );
}

export default memo(FloatingCartButton);