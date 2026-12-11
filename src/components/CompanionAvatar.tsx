import { useEffect, useRef } from 'react';
import type { CompanionState, ThemeMode } from '../../packages/shared/types';

interface CompanionAvatarProps {
  state: CompanionState;
  isSpeaking: boolean;
  audioLevelRef: { current: number };
  theme: ThemeMode;
  onClick?: () => void;
  ariaLabel: string;
}

// Deterministic sculpted envelope mirroring the 46 vertical flanking wave bars
const BAR_COUNT = 46;
const BAR_SEEDS = Array.from({ length: BAR_COUNT }, (_, i) => {
  const mid = Math.abs(i - 22.5);
  const pseudo = 0.58 + 0.42 * Math.abs(Math.sin(i * 1.73 + 0.6));
  return {
    gap: mid < 7.2,
    baseHeight: 10 + Math.max(0, 44 - mid * 1.55) * pseudo,
    phase: (i * 0.61) % (Math.PI * 2),
    speed: 1.9 + (i % 5) * 0.28,
  };
});

export function CompanionAvatar({
  state,
  isSpeaking,
  audioLevelRef,
  theme,
  onClick,
  ariaLabel,
}: CompanionAvatarProps) {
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

    const width = 520;
    const height = 112;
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
      const isAnimated =
        mode === 'speaking' ||
        mode === 'listening' ||
        mode === 'thinking' ||
        mode === 'connecting' ||
        mode === 'reconnecting';

      const liveRaw = Math.max(0, Math.min(1, audioLevelRef.current || 0));
      const floor =
        mode === 'speaking'
          ? 0.42
          : mode === 'listening'
            ? 0.28
            : mode === 'thinking' || mode === 'connecting' || mode === 'reconnecting'
              ? 0.2
              : 0;
      smoothLevel += (Math.max(liveRaw, floor) - smoothLevel) * 0.22;

      ctx.clearRect(0, 0, width, height);

      const padX = 16;
      const span = width - padX * 2;
      const step = span / (BAR_COUNT - 1);
      const centerY = height / 2;

      for (let i = 0; i < BAR_COUNT; i++) {
        const bar = BAR_SEEDS[i];
        if (bar.gap) continue;

        const wave = isAnimated
          ? 0.48 + (0.48 + smoothLevel * 0.72) * (0.5 + 0.5 * Math.sin(clock * bar.speed * 2.1 + bar.phase))
          : 0.68 + 0.08 * Math.sin(clock * 0.9 + bar.phase);
        const h = Math.max(8, Math.min(height - 10, bar.baseHeight * wave));
        const x = padX + i * step - 1.5;
        const y = centerY - h / 2;

        const grad = ctx.createLinearGradient(0, y, 0, y + h);
        if (isDark) {
          grad.addColorStop(0, mode === 'error' ? 'rgba(248, 113, 113, 0.78)' : 'rgba(94, 200, 255, 0.78)');
          grad.addColorStop(0.7, mode === 'error' ? 'rgba(248, 113, 113, 0.28)' : 'rgba(94, 200, 255, 0.24)');
          grad.addColorStop(1, 'rgba(94, 200, 255, 0)');
        } else {
          grad.addColorStop(0, mode === 'error' ? 'rgba(220, 38, 38, 0.55)' : 'rgba(47, 127, 224, 0.58)');
          grad.addColorStop(0.75, mode === 'error' ? 'rgba(220, 38, 38, 0.16)' : 'rgba(47, 127, 224, 0.16)');
          grad.addColorStop(1, 'rgba(47, 127, 224, 0)');
        }

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x, y, 3, h, 3);
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [audioLevelRef]);

  const isListeningOrActive =
    activeMode === 'listening' || activeMode === 'speaking' || activeMode === 'thinking';

  return (
    <div
      data-testid="companion-avatar-stage"
      data-state={activeMode}
      className={`relative w-full max-w-[520px] flex items-center justify-center select-none ${
        isSpeaking ? 'rafiq-avatar-speaking' : ''
      }`}
    >
      {/* Live-reactive cyan vertical wave bars flanking the companion */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute top-[22%] inset-x-0 w-full h-24 sm:h-28"
      />

      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className="relative z-10 inline-flex items-center justify-center rounded-3xl cursor-pointer transition-transform duration-200 hover:scale-[1.018] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c9a45a] focus-visible:ring-offset-4 focus-visible:ring-offset-transparent"
      >
        <svg
          className="rafiq-avatar-glow w-[min(56vw,216px)] sm:w-[244px] h-auto block [mask-image:linear-gradient(to_bottom,black_84%,transparent_100%)]"
          viewBox="0 0 200 230"
          role="img"
          aria-hidden="true"
        >
          {/* Jacket & shirt */}
          <path d="M20 230c0-45 30-62 80-62s80 17 80 62z" fill="#1e3a5f" />
          <path
            d="M20 230c0-30 12-48 32-56l14 56zM180 230c0-30-12-48-32-56l-14 56z"
            fill="#4a95b8"
          />
          <rect x="82" y="168" width="36" height="62" fill="#9fc3d4" />
          {/* Neck & head */}
          <rect x="88" y="140" width="24" height="34" rx="8" fill="#f2b48c" />
          <ellipse cx="100" cy="95" rx="52" ry="58" fill="#f7c29c" />
          {/* Hair */}
          <path
            d="M46 88c-6-40 18-66 56-62 34 2 54 24 50 62-8-16-20-24-34-26-22 8-48 8-72 26z"
            fill="#1d1d26"
          />
          <path d="M70 40c10-22 40-30 62-16-20-2-36 4-62 16z" fill="#1d1d26" />
          {/* Brows */}
          <path
            d="M62 82h26M112 82h26"
            stroke="#1d1d26"
            strokeWidth="5"
            strokeLinecap="round"
          />
          {/* Eyes with gentle natural blink */}
          <g className="rafiq-eyes">
            <circle cx="76" cy="98" r="11" fill="#fff" />
            <circle cx="124" cy="98" r="11" fill="#fff" />
            <circle cx="77" cy="99" r="7" fill="#2a1f1a" />
            <circle cx="125" cy="99" r="7" fill="#2a1f1a" />
            <circle cx="79" cy="96" r="2.4" fill="#fff" />
            <circle cx="127" cy="96" r="2.4" fill="#fff" />
          </g>
          {/* Nose */}
          <path
            d="M98 108q2 8 6 8"
            stroke="#d9966f"
            strokeWidth="3"
            fill="none"
            strokeLinecap="round"
          />
          {/* Expressive mouth (animates smoothly while speaking) */}
          <g className="rafiq-mouth">
            {isSpeaking || activeMode === 'idle' ? (
              <>
                <path d="M78 124q22 24 44 0z" fill="#7a2d3a" />
                <path d="M82 125h36q-2 4-18 4t-18-4z" fill="#fff" />
              </>
            ) : (
              <path
                d="M84 128q16 12 32 0"
                stroke="#7a2d3a"
                strokeWidth="4.2"
                fill="none"
                strokeLinecap="round"
              />
            )}
          </g>
          {/* Sleek headset band & luminous cyan earpiece */}
          <path d="M44 90q0-55 56-55" stroke="#2c4a6e" strokeWidth="3.2" fill="none" />
          <rect
            x="40"
            y="90"
            width="9"
            height="28"
            rx="4"
            fill="#4fd0ff"
            className={isListeningOrActive ? 'rafiq-earpiece-active' : ''}
          />
        </svg>
      </button>
    </div>
  );
}
