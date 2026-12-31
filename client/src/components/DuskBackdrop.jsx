import React from 'react';

/**
 * Subtle dusk mountain horizon silhouette matching the WhisperNote visual atmosphere.
 * Pointer-events-none and low-contrast so editor & chat text remain crisp and legible.
 */
export default function DuskBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ opacity: 'var(--dusk-opacity, 1)' }}
    >
      <div
        className="absolute inset-x-0 bottom-0 h-72"
        style={{
          background:
            'radial-gradient(ellipse 65% 55% at 62% 88%, rgba(217, 134, 118, 0.22), rgba(124, 77, 255, 0.14) 45%, transparent 78%)',
        }}
      />
      <svg
        viewBox="0 0 1200 320"
        preserveAspectRatio="none"
        className="absolute inset-x-0 bottom-0 h-44 w-full md:h-52"
      >
        <circle cx="760" cy="210" r="26" fill="rgba(244, 198, 168, 0.22)" />
        <path
          d="M0 245 Q 180 185 360 225 T 760 205 T 1200 220 L 1200 320 L 0 320 Z"
          fill="rgba(34, 24, 56, 0.45)"
        />
        <path
          d="M0 275 Q 240 225 500 258 T 940 238 T 1200 262 L 1200 320 L 0 320 Z"
          fill="rgba(20, 15, 33, 0.72)"
        />
      </svg>
    </div>
  );
}
