// src/components/terms/ProgressBar.jsx
import { TERMS_CONFIG } from "../../constants/termsConfig";

export default function ProgressBar({ progress }) {
  const safeProgress = Math.min(Math.max(Math.round(progress), 0), 100);
  const isDone       = safeProgress >= TERMS_CONFIG.readThreshold;

  return (
    <div
      className={`progress-bar ${isDone ? "progress-bar--done" : ""}`}
      role="progressbar"
      aria-valuenow={safeProgress}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={isDone ? "Terms read" : `${safeProgress}% read`}
      aria-label="Terms reading progress"
    >
      <div className="progress-bar__topline">
        <span className="progress-bar__title">
          {isDone ? "You are all caught up" : "Terms reading progress"}
        </span>
        <span className="progress-bar__label">
          {isDone ? "Ready to accept" : `${safeProgress}%`}
        </span>
      </div>

      <div className="progress-bar__track">
        <div
          className="progress-bar__fill"
          style={{ width: `${safeProgress}%` }}
        />
      </div>
    </div>
  );
}
