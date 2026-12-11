import { useEffect, useRef } from 'react';
import type { CompanionState, ThemeMode } from '../../packages/shared/types';

interface AcousticOrbProps {
  state: CompanionState;
  audioLevelRef: { current: number };
  size?: number;
  theme: ThemeMode;
  onClick?: () => void;
  ariaLabel?: string;
}

interface Palette {
  outerHalo: string;
  coreStart: string;
  coreMid: string;
  coreEnd: string;
  ribbonA: string;
  ribbonB: string;
  barColor: string;
  rimColor: string;
}

function resolvePalette(state: CompanionState, theme: ThemeMode): Palette {
  if (state === 'error') {
    return {
      outerHalo: 'rgba(220, 38, 38, 0.22)',
      coreStart: '#FCA5A5',
      coreMid: '#DC2626',
      coreEnd: '#450A0A',
      ribbonA: 'rgba(248, 113, 113, 0.55)',
      ribbonB: 'rgba(251, 146, 60, 0.35)',
      barColor: 'rgba(248, 113, 113, 0.72)',
      rimColor: 'rgba(254, 202, 202, 0.55)',
    };
  }
  if (state === 'reconnecting' || state === 'connecting') {
    return {
      outerHalo: 'rgba(99, 102, 241, 0.24)',
      coreStart: '#C7D2FE',
      coreMid: '#4F46E5',
      coreEnd: '#1E1B4B',
      ribbonA: 'rgba(129, 140, 248, 0.6)',
      ribbonB: 'rgba(56, 189, 248, 0.45)',
      barColor: 'rgba(129, 140, 248, 0.7)',
      rimColor: 'rgba(224, 231, 255, 0.6)',
    };
  }
  if (state === 'listening') {
    return {
      outerHalo: theme === 'dark' ? 'rgba(59, 130, 246, 0.30)' : 'rgba(59, 130, 246, 0.22)',
      coreStart: '#BAE6FD',
      coreMid: '#2563EB',
      coreEnd: '#1E1B4B',
      ribbonA: 'rgba(96, 165, 250, 0.72)',
      ribbonB: 'rgba(129, 140, 248, 0.52)',
      barColor: 'rgba(96, 165, 250, 0.85)',
      rimColor: 'rgba(224, 242, 254, 0.75)',
    };
  }
  if (state === 'speaking') {
    return {
      outerHalo: theme === 'dark' ? 'rgba(124, 58, 237, 0.34)' : 'rgba(99, 102, 241, 0.24)',
      coreStart: '#DDD6FE',
      coreMid: '#6366F1',
      coreEnd: '#2E1065',
      ribbonA: 'rgba(167, 139, 250, 0.78)',
      ribbonB: 'rgba(96, 165, 250, 0.62)',
      barColor: 'rgba(167, 139, 250, 0.88)',
      rimColor: 'rgba(237, 233, 254, 0.78)',
    };
  }
  if (state === 'thinking') {
    return {
      outerHalo: theme === 'dark' ? 'rgba(99, 102, 241, 0.28)' : 'rgba(79, 70, 229, 0.20)',
      coreStart: '#C4B5FD',
      coreMid: '#4F46E5',
      coreEnd: '#172554',
      ribbonA: 'rgba(165, 180, 252, 0.68)',
      ribbonB: 'rgba(139, 92, 246, 0.54)',
      barColor: 'rgba(165, 180, 252, 0.75)',
      rimColor: 'rgba(224, 231, 255, 0.68)',
    };
  }
  return {
    outerHalo: theme === 'dark' ? 'rgba(79, 70, 229, 0.22)' : 'rgba(99, 102, 241, 0.16)',
    coreStart: theme === 'dark' ? '#A5B4FC' : '#C7D2FE',
    coreMid: '#4F46E5',
    coreEnd: theme === 'dark' ? '#111831' : '#312E81',
    ribbonA: theme === 'dark' ? 'rgba(129, 140, 248, 0.42)' : 'rgba(99, 102, 241, 0.36)',
    ribbonB: theme === 'dark' ? 'rgba(139, 92, 246, 0.30)' : 'rgba(124, 58, 237, 0.24)',
    barColor: 'rgba(129, 140, 248, 0.45)',
    rimColor: theme === 'dark' ? 'rgba(199, 210, 254, 0.45)' : 'rgba(255, 255, 255, 0.78)',
  };
}

export function AcousticOrb({
  state,
  audioLevelRef,
  size = 216,
  theme,
  onClick,
  ariaLabel,
}: AcousticOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let rafId = 0;
    let lastDraw = 0;
    let phase = 0;
    let smoothLevel = 0;

    const drawFrame = (now: number) => {
      if (!reducedMotion && now - lastDraw < 32) {
        rafId = requestAnimationFrame(drawFrame);
        return;
      }
      const dt = lastDraw ? Math.min(0.06, (now - lastDraw) / 1000) : 0.016;
      lastDraw = now;

      const curState = stateRef.current;
      const curTheme = themeRef.current;
      const palette = resolvePalette(curState, curTheme);

      const rawLevel = Math.max(0, Math.min(1, audioLevelRef.current || 0));
      const syntheticFloor =
        curState === 'speaking'
          ? 0.22 + 0.16 * Math.sin(phase * 3.1)
          : curState === 'listening'
            ? 0.1 + 0.06 * Math.sin(phase * 2.1)
            : curState === 'thinking'
              ? 0.14 + 0.08 * Math.sin(phase * 2.7)
              : 0.03;
      const targetLevel = Math.max(rawLevel, syntheticFloor);
      smoothLevel += (targetLevel - smoothLevel) * 0.18;

      const speed =
        curState === 'speaking'
          ? 2.4
          : curState === 'thinking'
            ? 1.95
            : curState === 'listening'
              ? 1.45
              : curState === 'connecting' || curState === 'reconnecting'
                ? 2.1
                : 0.65;
      phase += reducedMotion ? 0 : dt * speed;

      const cx = size / 2;
      const cy = size / 2;
      const baseRadius = size * 0.295;
      const pulse = baseRadius * (1 + Math.sin(phase * 1.4) * 0.025 + smoothLevel * 0.11);

      ctx.clearRect(0, 0, size, size);

      // Soft radial atmosphere behind sphere
      const halo = ctx.createRadialGradient(cx, cy, pulse * 0.45, cx, cy, size * 0.49);
      halo.addColorStop(0, palette.outerHalo);
      halo.addColorStop(0.68, palette.outerHalo.replace(/0\.\d+\)/, '0.06)'));
      halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
      ctx.fill();

      // Subtle architectural guide circle
      ctx.strokeStyle =
        curTheme === 'dark' ? 'rgba(148, 163, 184, 0.12)' : 'rgba(71, 85, 105, 0.13)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 1.42, 0, Math.PI * 2);
      ctx.stroke();

      // Harmonic fluid contour rings
      const drawRibbon = (radiusMult: number, amp: number, freq: number, offset: number, color: string) => {
        ctx.beginPath();
        const steps = 72;
        for (let i = 0; i <= steps; i++) {
          const theta = (i / steps) * Math.PI * 2;
          const wave =
            Math.sin(theta * freq + phase * 1.8 + offset) * amp +
            Math.cos(theta * (freq + 2) - phase * 1.25) * (amp * 0.45);
          const r = pulse * radiusMult + wave;
          const x = cx + Math.cos(theta) * r;
          const y = cy + Math.sin(theta) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = color;
        ctx.lineWidth = size >= 120 ? 1.5 : 1.1;
        ctx.stroke();
      };

      const ringAmp = (size / 216) * (3.2 + smoothLevel * 12.5);
      drawRibbon(1.16, ringAmp, 3, 0, palette.ribbonA);
      drawRibbon(1.27, ringAmp * 0.78, 4, 1.9, palette.ribbonB);

      // Radial audio spectrum ticks when active on main orb
      if (size >= 110 && (curState === 'listening' || curState === 'speaking' || curState === 'thinking')) {
        const barCount = 48;
        const innerR = baseRadius * 1.42 + 4;
        ctx.strokeStyle = palette.barColor;
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        for (let i = 0; i < barCount; i++) {
          const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
          const modulation =
            0.35 +
            0.65 *
              Math.abs(
                Math.sin(i * 0.48 + phase * 3.0) * Math.cos(i * 0.21 - phase * 1.7),
              );
          const len = (2.5 + smoothLevel * (size * 0.085)) * modulation;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR);
          ctx.lineTo(cx + Math.cos(angle) * (innerR + len), cy + Math.sin(angle) * (innerR + len));
          ctx.stroke();
        }
      }

      // Main sculpted acoustic sphere
      const lightX = cx - pulse * 0.34 + Math.cos(phase) * (pulse * 0.07);
      const lightY = cy - pulse * 0.36 + Math.sin(phase * 0.9) * (pulse * 0.06);
      const sphereGrad = ctx.createRadialGradient(lightX, lightY, pulse * 0.14, cx, cy, pulse);
      sphereGrad.addColorStop(0, palette.coreStart);
      sphereGrad.addColorStop(0.5, palette.coreMid);
      sphereGrad.addColorStop(1, palette.coreEnd);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
      ctx.fillStyle = sphereGrad;
      ctx.fill();
      ctx.clip();

      // Internal aurora fold
      const foldGrad = ctx.createRadialGradient(
        cx + Math.cos(phase * 1.1) * pulse * 0.38,
        cy + Math.sin(phase * 1.3) * pulse * 0.34,
        pulse * 0.05,
        cx,
        cy,
        pulse * 0.95,
      );
      foldGrad.addColorStop(0, 'rgba(196, 181, 253, 0.42)');
      foldGrad.addColorStop(0.55, 'rgba(59, 130, 246, 0.16)');
      foldGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
      ctx.fillStyle = foldGrad;
      ctx.fillRect(cx - pulse, cy - pulse, pulse * 2, pulse * 2);

      // Subtle inner horizontal waveform filament
      if (size >= 110) {
        ctx.beginPath();
        const span = pulse * 1.5;
        const startX = cx - span / 2;
        const filamentAmp = (size / 216) * (4 + smoothLevel * 18);
        for (let i = 0; i <= 48; i++) {
          const t = i / 48;
          const env = Math.sin(t * Math.PI);
          const x = startX + t * span;
          const y = cy + Math.sin(t * Math.PI * 4 + phase * 3.8) * filamentAmp * env;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.restore();

      // Clean optical rim stroke
      ctx.beginPath();
      ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
      ctx.strokeStyle = palette.rimColor;
      ctx.lineWidth = 1.15;
      ctx.stroke();

      if (!reducedMotion) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef, size]);

  const canvas = (
    <canvas
      ref={canvasRef}
      data-testid="acoustic-orb"
      data-state={state}
      style={{ width: size, height: size }}
      className="block select-none"
    />
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className="relative inline-flex items-center justify-center rounded-full cursor-pointer transition-transform duration-200 ease-out hover:scale-[1.025] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-4 focus-visible:ring-offset-[#F6F7FB] dark:focus-visible:ring-offset-[#080B12]"
      >
        {canvas}
      </button>
    );
  }

  return <div className="relative inline-flex items-center justify-center">{canvas}</div>;
}
