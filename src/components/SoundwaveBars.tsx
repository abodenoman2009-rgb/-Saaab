import { useEffect, useRef } from 'react';
import type { CompanionState, ThemeMode } from '../../packages/shared/types';

interface SoundwaveBarsProps {
  state: CompanionState;
  isSpeaking: boolean;
  audioLevelRef: { current: number };
  theme: ThemeMode;
  variant: 'title' | 'deck';
  className?: string;
}

const TITLE_BARS = 54;
const DECK_BARS = 44;

const buildSeeds = (count: number, centerGap: number, maxBarHeight: number) =>
  Array.from({ length: count }, (_, i) => {
    const mid = (count - 1) / 2;
    const dist = Math.abs(i - mid);
    const norm = dist / Math.max(1, mid);
    const envelope = Math.max(0.14, 1 - Math.pow(norm, 1.35));
    const harmonic = 0.55 + 0.45 * Math.abs(Math.sin(i * 1.42 + 0.5));
    return {
      skip: dist < centerGap,
      baseHeight: Math.max(4, maxBarHeight * envelope * harmonic),
      phase: (i * 0.58) % (Math.PI * 2),
      speed: 2.1 + (i % 5) * 0.34,
      alpha: Math.max(0.18, 1 - norm * 0.72),
    };
  });

const TITLE_SEEDS = buildSeeds(TITLE_BARS, 5.5, 22);
const DECK_SEEDS = buildSeeds(DECK_BARS, 7.5, 42);

export function SoundwaveBars({
  state,
  isSpeaking,
  audioLevelRef,
  theme,
  variant,
  className = '',
}: SoundwaveBarsProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeMode = isSpeaking ? 'speaking' : state;
  const modeRef = useRef(activeMode);
  modeRef.current = activeMode;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = variant === 'deck' ? 420 : 380;
    const height = variant === 'deck' ? 76 : 40;
    const seeds = variant === 'deck' ? DECK_SEEDS : TITLE_SEEDS;
    const barCount = seeds.length;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let lastNow = 0;
    let clock = 0;
    let smoothLevel = 0;

    const draw = (now: number) => {
      if (!reducedMotion && now - lastNow < 32) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      const dt = lastNow ? Math.min(0.06, (now - lastNow) / 1000) : 0.016;
      lastNow = now;
      clock += reducedMotion ? 0 : dt;

      const mode = modeRef.current;
      const isDark = themeRef.current === 'dark';
      const isActive =
        mode === 'speaking' ||
        mode === 'listening' ||
        mode === 'thinking' ||
        mode === 'connecting' ||
        mode === 'reconnecting';

      const liveRaw = Math.max(0, Math.min(1, audioLevelRef.current || 0));
      const floor =
        mode === 'speaking'
          ? 0.48
          : mode === 'listening'
            ? 0.32
            : mode === 'thinking' || mode === 'connecting' || mode === 'reconnecting'
              ? 0.22
              : 0.06;
      smoothLevel += (Math.max(liveRaw, floor) - smoothLevel) * 0.24;

      ctx.clearRect(0, 0, width, height);

      const padX = 8;
      const step = (width - padX * 2) / (barCount - 1);
      const centerY = height / 2;
      const barWidth = variant === 'deck' ? 2.6 : 2.1;

      for (let i = 0; i < barCount; i++) {
        const bar = seeds[i];
        if (bar.skip) continue;

        const modulation = isActive
          ? 0.42 + (0.52 + smoothLevel * 0.82) * (0.5 + 0.5 * Math.sin(clock * bar.speed * 2.2 + bar.phase))
          : 0.64 + 0.14 * Math.sin(clock * 1.15 + bar.phase);

        const h = Math.max(3, Math.min(height - 4, bar.baseHeight * modulation));
        const x = padX + i * step - barWidth / 2;
        const y = centerY - h / 2;

        const baseColor =
          mode === 'error'
            ? isDark
              ? `rgba(248, 113, 113, ${bar.alpha * 0.85})`
              : `rgba(220, 38, 38, ${bar.alpha * 0.7})`
            : isDark
              ? `rgba(104, 194, 255, ${bar.alpha * (isActive ? 0.92 : 0.62)})`
              : `rgba(38, 114, 214, ${bar.alpha * (isActive ? 0.84 : 0.56)})`;

        ctx.fillStyle = baseColor;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, h, barWidth);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef, variant]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none select-none ${className}`}
    />
  );
}
