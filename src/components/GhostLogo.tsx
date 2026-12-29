import React from 'react';

interface GhostLogoProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

export const GhostLogo: React.FC<GhostLogoProps> = ({ size = 40, animated = true, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      {/* Outer octagonal tactical frame */}
      <path
        d="M15 3H33L45 15V33L33 45H15L3 33V15L15 3Z"
        stroke="var(--dg-accent)"
        strokeOpacity="0.45"
        strokeWidth="1.5"
        fill="rgba(5, 10, 14, 0.9)"
      />
      {/* Rotating radar sweep */}
      <g className={animated ? 'dg-radar-spin' : ''}>
        <circle
          cx="24"
          cy="24"
          r="15.5"
          stroke="var(--dg-accent)"
          strokeOpacity="0.2"
          strokeWidth="1"
          strokeDasharray="6 8"
        />
        <line
          x1="24"
          y1="24"
          x2="24"
          y2="8.5"
          stroke="var(--dg-accent)"
          strokeOpacity="0.65"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </g>
      {/* Geometric ghost hood silhouette */}
      <path
        d="M24 11C17.9 11 13.5 15.6 13.5 21.8V35.5L17.4 32.8L20.8 35.5L24 32.8L27.2 35.5L30.6 32.8L34.5 35.5V21.8C34.5 15.6 30.1 11 24 11Z"
        fill="#081116"
        stroke="var(--dg-accent)"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Glowing optical visor eyes */}
      <rect x="18" y="21" width="4.2" height="2.4" rx="1.2" fill="var(--dg-accent)" />
      <rect x="25.8" y="21" width="4.2" height="2.4" rx="1.2" fill="#22d3ee" />
    </svg>
  );
};
