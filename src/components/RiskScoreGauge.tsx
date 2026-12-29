import React, { useEffect, useState } from 'react';

interface RiskScoreGaugeProps {
  score: number | null;
  level: 'low' | 'moderate' | 'elevated' | 'critical' | null;
  label?: string;
}

const LEVEL_META = {
  low: { text: 'Low Exposure', color: '#00ff88', ring: '#00ff88' },
  moderate: { text: 'Moderate Risk', color: '#22d3ee', ring: '#22d3ee' },
  elevated: { text: 'Elevated Risk', color: '#f59e0b', ring: '#f59e0b' },
  critical: { text: 'Critical Risk', color: '#f43f5e', ring: '#f43f5e' },
};

export const RiskScoreGauge: React.FC<RiskScoreGaugeProps> = ({
  score,
  level,
  label = 'Digital Risk Score',
}) => {
  const [animatedScore, setAnimatedScore] = useState(0);

  useEffect(() => {
    if (score === null) {
      setAnimatedScore(0);
      return;
    }
    const target = Math.max(0, Math.min(100, Math.round(score)));
    const start = performance.now();
    const duration = 750;
    let raf = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setAnimatedScore(Math.round(target * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [score]);

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (animatedScore / 100) * circumference;
  const meta = level ? LEVEL_META[level] : { text: 'No scan yet', color: '#64748b', ring: '#334155' };

  return (
    <div className="flex flex-col items-center justify-center py-2">
      <div className="relative h-44 w-44">
        <svg viewBox="0 0 144 144" className="h-full w-full">
          {/* Outer slow-rotating calibration ring */}
          <g className="dg-gauge-spin">
            <circle
              cx="72"
              cy="72"
              r="67"
              fill="none"
              stroke="var(--dg-accent)"
              strokeOpacity="0.24"
              strokeWidth="1"
              strokeDasharray="3 8"
            />
          </g>
          {/* Inner counter-rotating reticle ticks */}
          <g className="dg-gauge-spin-fast">
            <circle
              cx="72"
              cy="72"
              r="42"
              fill="none"
              stroke="#22d3ee"
              strokeOpacity="0.2"
              strokeWidth="1"
              strokeDasharray="1.5 6"
            />
          </g>

          <g transform="rotate(-90 72 72)">
            <circle
              cx="72"
              cy="72"
              r={radius}
              fill="none"
              stroke="rgba(148, 163, 184, 0.14)"
              strokeWidth="9"
            />
            <circle
              cx="72"
              cy="72"
              r={radius}
              fill="none"
              stroke={meta.ring}
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
              style={{
                transition: 'stroke-dashoffset 220ms cubic-bezier(0.16, 1, 0.3, 1), stroke 220ms ease',
                filter: score !== null ? `drop-shadow(0 0 10px ${meta.ring}88)` : 'none',
              }}
            />
          </g>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span
            className="font-mono text-4xl font-bold tabular-nums text-white"
            style={{ textShadow: score !== null ? `0 0 14px ${meta.ring}66` : 'none' }}
          >
            {score === null ? '—' : animatedScore}
          </span>
          <span className="font-mono text-[11px] text-slate-400">of 100</span>
        </div>
      </div>
      <div className="mt-1.5 text-center">
        <p className="text-sm font-medium text-slate-200">{label}</p>
        <p className="mt-0.5 font-mono text-xs font-medium" style={{ color: meta.color }}>
          {meta.text}
        </p>
      </div>
    </div>
  );
};
