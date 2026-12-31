import React, { useId } from 'react';

export default function FeatherLogo({ className = 'h-8 w-8' }) {
  const uid = useId().replace(/:/g, '');
  const tileGrad = `wnTile-${uid}`;
  const featherGrad = `wnFeather-${uid}`;

  return (
    <svg viewBox="0 0 64 64" fill="none" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={tileGrad} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#322359" />
          <stop offset="100%" stopColor="#181229" />
        </linearGradient>
        <linearGradient id={featherGrad} x1="18" y1="48" x2="48" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="55%" stopColor="#C4B5FD" />
          <stop offset="100%" stopColor="#F5F3FF" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#${tileGrad})`} />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="14.5"
        stroke="#7C4DFF"
        strokeOpacity="0.55"
        strokeWidth="1.5"
      />
      <path
        d="M46 13C35 14 26 22 22.5 32C21 36 20.5 40.5 20 45L16 50C15.5 50.8 16.3 51.8 17.2 51L23 46.5C28 45.5 33 43 37.5 38.5C43 33 46.5 24 46 13Z"
        fill={`url(#${featherGrad})`}
      />
      <path
        d="M17.5 49.5C24.5 41 33 30 44 15.5"
        stroke="#181229"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  );
}
