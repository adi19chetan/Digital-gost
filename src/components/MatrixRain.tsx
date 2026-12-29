import React, { useEffect, useRef } from 'react';

interface MatrixRainProps {
  className?: string;
  opacity?: number;
  density?: number;
}

const GLYPHS = '0123456789ABCDEFﾊﾐﾋｰｳｼﾅﾓﾆｻﾜﾂｵﾘ#$%*+=:';

export const MatrixRain: React.FC<MatrixRainProps> = ({
  className = '',
  opacity = 0.28,
  density = 0.9,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fontSize = 14;
    let width = 0;
    let height = 0;
    let columns = 0;
    let drops: number[] = [];
    let speeds: number[] = [];
    let rafId = 0;
    let lastFrame = 0;

    const resize = () => {
      const parent = canvas.parentElement;
      width = parent ? parent.clientWidth : window.innerWidth;
      height = parent ? parent.clientHeight : window.innerHeight;
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      columns = Math.max(12, Math.floor((width / fontSize) * density));
      drops = Array.from({ length: columns }, () => Math.random() * -45);
      speeds = Array.from({ length: columns }, () => 0.55 + Math.random() * 0.85);
    };

    resize();
    window.addEventListener('resize', resize);

    const draw = (time: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (time - lastFrame < 50) return; // smooth ~20fps phosphor trails
      lastFrame = time;

      ctx.fillStyle = 'rgba(5, 7, 9, 0.11)';
      ctx.fillRect(0, 0, width, height);

      const accent =
        getComputedStyle(document.documentElement).getPropertyValue('--dg-accent').trim() ||
        '#00ff88';

      ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;

      for (let i = 0; i < drops.length; i++) {
        const ch = GLYPHS[(Math.random() * GLYPHS.length) | 0];
        const x = i * (width / columns);
        const y = drops[i] * fontSize;
        const prevY = (drops[i] - 1) * fontSize;

        // Paint previous cell in tinted phosphor trail
        const trailColor = i % 7 === 0 ? '#22d3ee' : i % 11 === 0 ? '#a855f7' : accent;
        ctx.fillStyle = trailColor;
        ctx.fillText(GLYPHS[(Math.random() * GLYPHS.length) | 0], x, prevY);

        // Bright white-mint leading head character
        ctx.fillStyle = '#ecfff5';
        ctx.fillText(ch, x, y);

        if (y > height && Math.random() > 0.96) {
          drops[i] = Math.random() * -14;
          speeds[i] = 0.55 + Math.random() * 0.85;
        }
        drops[i] += speeds[i];
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [density]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="matrix-rain-canvas"
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
      style={{ opacity }}
    />
  );
};
