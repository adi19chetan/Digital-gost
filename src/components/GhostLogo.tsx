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
      className={`shrink-0 drop-shadow-[0_0_10px_rgba(0,255,136,0.35)] ${className}`}
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="dg-radar-wedge" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="var(--dg-accent)" stopOpacity="0.45" />
          <stop offset="100%" stopColor="var(--dg-accent)" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Outer octagonal tactical frame */}
      <path
        d="M15 3H33L45 15V33L33 45H15L3 33V15L15 3Z"
        stroke="var(--dg-accent)"
        strokeOpacity="0.6"
        strokeWidth="1.5"
        fill="rgba(4, 9, 13, 0.94)"
      />
      {/* Counter-rotating outer calibration ticks */}
      <g className={animated ? 'dg-radar-spin-reverse' : ''}>
        <circle
          cx="24"
          cy="24"
          r="18"
          stroke="#22d3ee"
          strokeOpacity="0.28"
          strokeWidth="0.8"
          strokeDasharray="2 6"
        />
      </g>
      {/* Rotating radar sweep + wedge */}
      <g className={animated ? 'dg-radar-spin' : ''}>
        <path
          d="M24 24L24 7.5A16.5 16.5 0 0 1 38.5 16Z"
          fill="url(#dg-radar-wedge)"
        />
        <circle
          cx="24"
          cy="24"
          r="15.5"
          stroke="var(--dg-accent)"
          strokeOpacity="0.3"
          strokeWidth="1"
          strokeDasharray="6 6"
        />
        <line
          x1="24"
          y1="24"
          x2="24"
          y2="7.5"
          stroke="var(--dg-accent)"
          strokeOpacity="0.85"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </g>
      {/* Geometric ghost hood silhouette */}
      <path
        d="M24 11C17.9 11 13.5 15.6 13.5 21.8V35.5L17.4 32.8L20.8 35.5L24 32.8L27.2 35.5L30.6 32.8L34.5 35.5V21.8C34.5 15.6 30.1 11 24 11Z"
        fill="#071015"
        stroke="var(--dg-accent)"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Optical visor eyes */}
      <rect
        x="18"
        y="21"
        width="4.4"
        height="2.5"
        rx="1.25"
        fill="var(--dg-accent)"
        className={animated ? 'dg-eye-blink' : ''}
      />
      <rect
        x="25.6"
        y="21"
        width="4.4"
        height="2.5"
        rx="1.25"
        fill="#22d3ee"
        className={animated ? 'dg-eye-blink' : ''}
      />
    </svg>
  );
};
