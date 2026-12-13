import { Check, Loader2, ShieldCheck, Square, Volume2 } from 'lucide-react';
import type { Dictionary } from '../../packages/shared/i18n';
import type {
  ArabicDialect,
  LanguageMode,
  ThinkingMode,
  ToneStyle,
  UILanguage,
  UserSettings,
  VoicePreset,
  VoiceType,
} from '../../packages/shared/types';
import {
  VOICE_CHARACTER_TABLE,
  VOICE_TYPES_ORDER,
} from '../../packages/shared/voiceProfiles';

interface VoiceSettingsViewProps {
  t: Dictionary;
  lang: UILanguage;
  settings: UserSettings;
  voices: VoicePreset[];
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  playingId: string | null;
  loadingId: string | null;
  onPreviewVoice: (voiceId: string, voiceType?: VoiceType) => void;
}

const DIALECTS: ArabicDialect[] = [
  'ar-MSA',
  'ar-Gulf',
  'ar-Levantine',
  'ar-Egyptian',
  'ar-Maghrebi',
];
const TONES: ToneStyle[] = ['balanced', 'friendly', 'focused'];

export function VoiceSettingsView({
  t,
  lang,
  settings,
  voices,
  onUpdateSettings,
  playingId,
  loadingId,
  onPreviewVoice,
}: VoiceSettingsViewProps) {
  const toggles: Array<{
    key:
      | 'childPitchEnabled'
      | 'continuousVoice'
      | 'interruptible'
      | 'autoSpeakReplies'
      | 'noiseSuppression';
    id?: string;
    label: string;
    desc: string;
  }> = [
    {
      key: 'childPitchEnabled',
      id: 'child-pitch-toggle',
      label: t.childPitchLabel,
      desc: t.childPitchDesc,
    },
    { key: 'continuousVoice', label: t.continuousVoice, desc: t.continuousVoiceDesc },
    { key: 'interruptible', label: t.interruptibleLabel, desc: t.interruptibleDesc },
    { key: 'autoSpeakReplies', label: t.autoSpeakLabel, desc: t.autoSpeakDesc },
    { key: 'noiseSuppression', label: t.noiseSuppressionLabel, desc: t.noiseSuppressionDesc },
  ];

  const femaleVoices = voices.filter((v) => v.gender === 'female');
  const otherVoices = voices.filter((v) => v.gender !== 'female');
  const activePreviewKey = `preview-${settings.voiceId}`;
  const activePreviewPlaying = playingId === activePreviewKey;
  const activePreviewLoading = loadingId === activePreviewKey;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-8">
      <div className="max-w-4xl mx-auto space-y-10">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            {t.voiceTitle}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
            {t.voiceSubtitle}
          </p>
        </div>

        {/* Voice Character & Preset Dropdown */}
        <section className="space-y-4">
          <div className="space-y-2">
            <label
              htmlFor="voice-type-select"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {t.voiceCharacterLabel}
            </label>
            <select
              id="voice-type-select"
              value={settings.voiceType}
              onChange={(e) => {
                const nextType = e.target.value as VoiceType;
                const mapped = VOICE_CHARACTER_TABLE[nextType];
                onUpdateSettings({ voiceType: nextType, voiceId: mapped.voiceId });
              }}
              className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-white/[0.12] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            >
              {VOICE_TYPES_ORDER.map((typeKey) => {
                const profile = VOICE_CHARACTER_TABLE[typeKey];
                return (
                  <option key={typeKey} value={typeKey}>
                    {lang === 'ar'
                      ? `${profile.labelAr} (${profile.voiceId})`
                      : `${profile.labelEn} (${profile.voiceId})`}
                  </option>
                );
              })}
            </select>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.voiceCharacterHint}
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="voice-preset-select"
              className="block text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              {t.voiceSelectLabel}
            </label>
            <div className="flex items-center gap-2.5">
              <select
                id="voice-preset-select"
                value={settings.voiceId}
                onChange={(e) => onUpdateSettings({ voiceId: e.target.value })}
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-white/[0.12] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
              >
                {femaleVoices.length > 0 && (
                  <optgroup label={t.voiceGroupFemale}>
                    {femaleVoices.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {lang === 'ar'
                          ? `${voice.arabicLabel} (${voice.displayName})`
                          : `${voice.displayName} — ${voice.toneEn.split(',')[0]}`}
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherVoices.length > 0 && (
                  <optgroup label={t.voiceGroupOther}>
                    {otherVoices.map((voice) => (
                      <option key={voice.id} value={voice.id}>
                        {lang === 'ar'
                          ? `${voice.arabicLabel} (${voice.displayName})`
                          : voice.displayName}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <button
                type="button"
                onClick={() => onPreviewVoice(settings.voiceId, settings.voiceType)}
                className={`h-11 px-4 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activePreviewPlaying
                    ? 'border-sky-500 bg-sky-600 text-white'
                    : 'border-slate-200 dark:border-white/[0.14] bg-white dark:bg-[#161920] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                }`}
              >
                {activePreviewLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : activePreviewPlaying ? (
                  <Square className="h-3 w-3 fill-current" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                <span>{activePreviewPlaying ? t.voicePreviewStop : t.voicePreview}</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t.voiceRestartHint}
            </p>
          </div>

          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 pt-2">
            {t.voiceCatalogTitle}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {voices.map((voice) => {
              const selected = settings.voiceId === voice.id;
              const previewKey = `preview-${voice.id}`;
              const isPlaying = playingId === previewKey;
              const isLoading = loadingId === previewKey;
              return (
                <div
                  key={voice.id}
                  className={`rounded-2xl border p-4 flex items-start justify-between gap-3 transition-colors ${
                    selected
                      ? 'border-sky-500/80 bg-sky-500/[0.08] dark:bg-sky-400/[0.11]'
                      : 'border-slate-200/90 dark:border-white/[0.10] bg-white dark:bg-[#14171d]/90'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ voiceId: voice.id })}
                    className="flex-1 min-w-0 text-start cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-lg"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {lang === 'ar' ? voice.arabicLabel : voice.displayName}
                      </span>
                      {selected && <Check className="h-4 w-4 text-sky-600 dark:text-sky-400 shrink-0" />}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {lang === 'ar' ? voice.toneAr : voice.toneEn}
                    </p>
                    {voice.recommended && (
                      <p className="mt-1.5 text-xs text-sky-600 dark:text-sky-400 font-medium">
                        {t.voiceRecommended}
                      </p>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onPreviewVoice(voice.id)}
                    aria-label={`${isPlaying ? t.voicePreviewStop : t.voicePreview} ${voice.displayName}`}
                    className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      isPlaying
                        ? 'border-sky-600 bg-sky-600 text-white'
                        : 'border-slate-200 dark:border-white/[0.14] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    {isLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : isPlaying ? (
                      <Square className="h-3 w-3 fill-current" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>{isPlaying ? t.voicePreviewStop : t.voicePreview}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Acoustic Tuning Sliders */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-6 py-6 border-y border-slate-200/80 dark:border-white/[0.08]">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="voice-rate-slider" className="font-medium text-slate-900 dark:text-slate-100">
                {t.voiceSpeed}
              </label>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {settings.speechRate.toFixed(2)}×
              </span>
            </div>
            <input
              id="voice-rate-slider"
              type="range"
              min={0.75}
              max={1.4}
              step={0.05}
              value={settings.speechRate}
              onChange={(e) => onUpdateSettings({ speechRate: Number(e.target.value) })}
              className="w-full accent-sky-500 cursor-pointer"
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="voice-volume-slider" className="font-medium text-slate-900 dark:text-slate-100">
                {t.voiceVolume}
              </label>
              <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                {Math.round(settings.volume * 100)}%
              </span>
            </div>
            <input
              id="voice-volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={settings.volume}
              onChange={(e) => onUpdateSettings({ volume: Number(e.target.value) })}
              className="w-full accent-sky-500 cursor-pointer"
            />
          </div>
        </section>

        {/* Language, Dialect, Tone & Reasoning Depth */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="voice-language-select" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.voiceLanguage}
            </label>
            <select
              id="voice-language-select"
              value={settings.languageMode}
              onChange={(e) => onUpdateSettings({ languageMode: e.target.value as LanguageMode })}
              className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-white/[0.12] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            >
              <option value="auto">{t.langAuto}</option>
              <option value="ar">{t.langAr}</option>
              <option value="en">{t.langEn}</option>
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="voice-dialect-select" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.voiceDialect}
            </label>
            <select
              id="voice-dialect-select"
              value={settings.arabicDialect}
              onChange={(e) => onUpdateSettings({ arabicDialect: e.target.value as ArabicDialect })}
              className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-white/[0.12] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            >
              {DIALECTS.map((d) => (
                <option key={d} value={d}>
                  {t.dialects[d]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label htmlFor="voice-tone-select" className="block text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.voiceTone}
            </label>
            <select
              id="voice-tone-select"
              value={settings.toneStyle}
              onChange={(e) => onUpdateSettings({ toneStyle: e.target.value as ToneStyle })}
              className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#161920] border border-slate-200/90 dark:border-white/[0.12] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-sky-500"
            >
              {TONES.map((tone) => (
                <option key={tone} value={tone}>
                  {t.tones[tone]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">
              {t.thinkingLabel}
            </span>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-white/[0.05] h-11">
              {(['fast', 'deep'] as ThinkingMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onUpdateSettings({ thinkingMode: mode })}
                  className={`rounded-lg text-xs font-medium transition-colors whitespace-nowrap px-2 cursor-pointer ${
                    settings.thinkingMode === mode
                      ? 'bg-white dark:bg-[#222731] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {mode === 'fast' ? t.thinkingFast : t.thinkingDeep}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Behavior Switches */}
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 pb-2">
            {t.behaviorHeading}
          </h2>
          <div className="divide-y divide-slate-200/80 dark:divide-white/[0.08] border-y border-slate-200/80 dark:border-white/[0.08]">
            {toggles.map((item) => {
              const checked = settings[item.key];
              return (
                <div key={item.key} className="py-4 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {item.label}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {item.desc}
                    </p>
                  </div>
                  <button
                    id={item.id}
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    aria-label={item.label}
                    onClick={() => onUpdateSettings({ [item.key]: !checked })}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                      checked ? 'bg-[#3b86e6]' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 rounded-full bg-white transition-transform ${
                        checked
                          ? 'ltr:translate-x-6 rtl:-translate-x-6'
                          : 'ltr:translate-x-1 rtl:-translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        <p className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          <ShieldCheck className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
          <span>{t.audioConsentNote}</span>
        </p>
      </div>
    </div>
  );
}
