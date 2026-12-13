import { useState } from 'react';
import { User } from 'lucide-react';
import type { CompanionState, ThemeMode } from '../../packages/shared/types';

interface CompanionAvatarProps {
  state: CompanionState;
  isSpeaking: boolean;
  audioLevelRef: { current: number };
  theme: ThemeMode;
  onClick?: () => void;
  ariaLabel: string;
}

const HERO_PORTRAIT_SRC = '/assets/aistudio/336adbd0-8397-40a0-822d-a279ad78a652_cab96286.jpg';

export function CompanionAvatar({
  state,
  isSpeaking,
  theme,
  onClick,
  ariaLabel,
}: CompanionAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const activeMode = isSpeaking ? 'speaking' : state;
  const isActive =
    activeMode === 'speaking' ||
    activeMode === 'listening' ||
    activeMode === 'thinking' ||
    activeMode === 'connecting' ||
    activeMode === 'reconnecting';

  const haloBorderClass =
    activeMode === 'error'
      ? 'border-red-400/50 shadow-[0_0_32px_rgba(239,68,68,0.22)]'
      : isActive
        ? 'border-[#7bc8ff]/55 shadow-[0_0_40px_rgba(96,186,255,0.28)]'
        : theme === 'dark'
          ? 'border-white/25 shadow-[0_0_24px_rgba(96,186,255,0.12)]'
          : 'border-slate-900/15 shadow-[0_0_24px_rgba(38,114,214,0.10)]';

  return (
    <div
      data-testid="companion-avatar-stage"
      data-state={activeMode}
      className="relative flex flex-col items-center justify-center select-none"
    >
      {/* Soft ambient illumination behind the portrait */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[260px] h-[260px] sm:w-[320px] sm:h-[320px] rounded-full blur-3xl transition-opacity duration-500 ${
          isActive ? 'opacity-85 bg-[#5eb8ff]/22' : 'opacity-45 bg-[#5eb8ff]/12'
        }`}
      />

      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className="group relative z-10 inline-flex items-center justify-center rounded-full cursor-pointer transition-transform duration-200 hover:scale-[1.015] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#64bfff] focus-visible:ring-offset-4 focus-visible:ring-offset-transparent"
      >
        {/* Outer delicate halo ring matching the reference circle */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-2 sm:-inset-3 rounded-full border transition-all duration-500 ${haloBorderClass} ${
            isSpeaking ? 'scale-[1.02]' : ''
          }`}
        />

        {/* Framed portrait crop (strictly isolates bust/head/shoulders; hides baked-in mockup UI) */}
        <div className="relative w-[206px] h-[184px] sm:w-[258px] sm:h-[228px] lg:w-[274px] lg:h-[240px] overflow-hidden rounded-t-full [mask-image:radial-gradient(ellipse_76%_79%_at_50%_42%,black_52%,transparent_94%)]">
          {!imgFailed ? (
            <img
              src={HERO_PORTRAIT_SRC}
              alt={ariaLabel}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              style={{ transform: 'translate(-50%, -10.1%)' }}
              className="pointer-events-none absolute left-1/2 top-0 w-[154%] max-w-none h-auto select-none object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-gradient-to-b from-[#232730] to-[#111318] text-slate-300">
              <User className="w-20 h-20 opacity-75" />
            </div>
          )}

          {/* Subtle bottom fade scrim so portrait melts cleanly into the heading */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#0b0d11] via-[#0b0d11]/85 to-transparent dark:opacity-100 opacity-0"
          />
        </div>
      </button>
    </div>
  );
}
