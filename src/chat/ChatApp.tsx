import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, Check, Moon, RotateCcw, Settings2, Square, Sun, Trash2, X } from 'lucide-react';

type Role = 'user' | 'model';
type Message = { id: string; role: Role; text: string; at: number; error?: boolean };
type Settings = { name: string; dialect: string; tone: string; personality: string };

const KEYS = {
  messages: 'companion-chat:messages',
  settings: 'companion-chat:settings',
  theme: 'companion-chat:theme',
};

const DEFAULT_SETTINGS: Settings = {
  name: 'سَند',
  dialect: 'عربية بسيطة (فصحى سهلة)',
  tone: 'دافئ وحنون',
  personality: 'صديق مقرّب يحب الاستماع، فضولي بلطف، يشجّع ويطمئن، وعنده حس فكاهة خفيف.',
};

const DIALECTS = [
  'عربية بسيطة (فصحى سهلة)',
  'خليجية',
  'شامية',
  'مصرية',
  'عراقية',
  'مغاربية',
  'سودانية',
  'يمنية',
];

const TONES = ['دافئ وحنون', 'مرح وخفيف الظل', 'هادئ ومطمئن', 'متحمّس ومشجّع', 'حكيم ومتأمّل'];

const PRESETS: { label: string; personality: string; tone: string }[] = [
  {
    label: 'الصديق المقرّب',
    tone: 'دافئ وحنون',
    personality: 'صديق مقرّب يحب الاستماع، فضولي بلطف، يشجّع ويطمئن، وعنده حس فكاهة خفيف.',
  },
  {
    label: 'المستمع الهادئ',
    tone: 'هادئ ومطمئن',
    personality: 'مستمع صبور لا يستعجل الحلول، يعكس مشاعر المستخدم بلطف ويطرح أسئلة تساعده على الفهم.',
  },
  {
    label: 'المحفّز',
    tone: 'متحمّس ومشجّع',
    personality: 'رفيق يحب الإنجاز، يساعد على تحديد خطوات صغيرة، يحتفل بكل تقدّم ويذكّر بالأهداف بلطف.',
  },
];

const SUGGESTIONS = ['يومي كان متعب شوي 😮‍💨', 'عرّفني على نفسك', 'ساعدني أرتّب أفكاري', 'احكيلي شي يفرّحني'];

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}

function loadMessages(): Message[] {
  try {
    const raw = localStorage.getItem(KEYS.messages);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m) => m && typeof m.text === 'string') : [];
  } catch {
    return [];
  }
}

const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

const timeFmt = new Intl.DateTimeFormat('ar', { hour: 'numeric', minute: '2-digit' });

export default function ChatApp() {
  const [messages, setMessages] = useState<Message[]>(loadMessages);
  const [settings, setSettings] = useState<Settings>(() => load(KEYS.settings, DEFAULT_SETTINGS));
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickRef = useRef(true);

  // Persist
  useEffect(() => {
    if (streaming) return; // save once the reply has finished
    try {
      localStorage.setItem(KEYS.messages, JSON.stringify(messages));
    } catch {
      /* storage full or disabled */
    }
  }, [messages, streaming]);

  useEffect(() => {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem(KEYS.theme, dark ? 'dark' : 'light');
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#16120f' : '#f6efe6'));
  }, [dark]);

  // Auto-scroll while the user is near the bottom
  useEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };

  // Auto-grow textarea
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 160) + 'px';
  }, [input]);

  const send = useCallback(
    async (text: string, history: Message[]) => {
      const trimmed = text.trim();
      if (!trimmed || streaming) return;

      const userMsg: Message = { id: uid(), role: 'user', text: trimmed, at: Date.now() };
      const replyId = uid();
      const convo = [...history.filter((m) => !m.error), userMsg];
      setMessages([...history, userMsg, { id: replyId, role: 'model', text: '', at: Date.now() }]);
      setInput('');
      setStreaming(true);
      stickRef.current = true;

      const controller = new AbortController();
      abortRef.current = controller;

      const patch = (fn: (m: Message) => Message) =>
        setMessages((prev) => prev.map((m) => (m.id === replyId ? fn(m) : m)));

      try {
        const res = await fetch('/companion-api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: convo.map(({ role, text }) => ({ role, text })),
            settings,
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          let msg = 'تعذّر الوصول للرفيق الآن. حاول مرة أخرى.';
          try {
            const data = await res.json();
            if (data?.error) msg = data.error;
          } catch {
            /* ignore */
          }
          patch((m) => ({ ...m, text: msg, error: true }));
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          if (chunk) patch((m) => ({ ...m, text: m.text + chunk }));
        }
        patch((m) => (m.text.trim() ? m : { ...m, text: 'لم يصلني رد، جرّب مرة أخرى.', error: true }));
      } catch (err) {
        if ((err as Error).name === 'AbortError') {
          patch((m) => (m.text.trim() ? m : { ...m, text: 'تم إيقاف الرد.', error: true }));
        } else {
          patch((m) => ({ ...m, text: 'انقطع الاتصال. تأكد من الإنترنت وحاول مرة أخرى.', error: true }));
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [settings, streaming],
  );

  const onSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    send(input, messages);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const isTouch = matchMedia('(pointer: coarse)').matches;
    if (e.key === 'Enter' && !e.shiftKey && !isTouch && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onSubmit();
    }
  };

  const retryLast = () => {
    // Find the last user message and resend it with history before it.
    const idx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (idx === -1) return;
    const at = messages.length - 1 - idx;
    send(messages[at].text, messages.slice(0, at));
  };

  const clearChat = () => {
    abortRef.current?.abort();
    setMessages([]);
    localStorage.removeItem(KEYS.messages);
    setConfirmClear(false);
  };

  const name = settings.name.trim() || DEFAULT_SETTINGS.name;
  const last = messages[messages.length - 1];
  const waitingFirstToken = streaming && last?.role === 'model' && last.text === '';

  return (
    <div className="chat-grain flex h-dvh flex-col bg-paper text-ink dark:bg-cocoa dark:text-cream">
      {/* Header */}
      <header className="z-10 flex items-center gap-3 border-b border-ink/8 bg-paper/80 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur-md dark:border-cream/8 dark:bg-cocoa/80">
        <Avatar name={name} size="md" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-name text-2xl leading-tight">{name}</h1>
          <p className="text-xs text-ink-soft dark:text-cream/55">
            {streaming ? (
              <span className="text-ember">يكتب الآن…</span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-sage" /> رفيقك الذكي · متاح دائماً
              </span>
            )}
          </p>
        </div>
        <IconButton label={dark ? 'الوضع الفاتح' : 'الوضع الداكن'} onClick={() => setDark((d) => !d)}>
          {dark ? <Sun size={19} /> : <Moon size={19} />}
        </IconButton>
        <IconButton label="مسح المحادثة" onClick={() => setConfirmClear(true)} disabled={messages.length === 0}>
          <Trash2 size={19} />
        </IconButton>
        <IconButton label="الإعدادات" onClick={() => setShowSettings(true)}>
          <Settings2 size={19} />
        </IconButton>
      </header>

      {/* Messages */}
      <main ref={listRef} onScroll={onScroll} className="scroll-soft flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-2xl flex-col gap-3 px-4 py-6">
          {messages.length === 0 ? (
            <EmptyState name={name} onPick={(s) => send(s, messages)} />
          ) : (
            messages.map((m, i) => {
              const showTyping = waitingFirstToken && i === messages.length - 1;
              return (
                <Bubble
                  key={m.id}
                  message={m}
                  typing={showTyping}
                  onRetry={!streaming && m.error && i === messages.length - 1 ? retryLast : undefined}
                />
              );
            })
          )}
        </div>
      </main>

      {/* Composer */}
      <footer className="border-t border-ink/8 bg-paper/85 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md dark:border-cream/8 dark:bg-cocoa/85">
        <form onSubmit={onSubmit} className="mx-auto flex max-w-2xl items-end gap-2">
          <div className="flex-1 rounded-3xl border border-ink/10 bg-white/70 px-4 py-2.5 shadow-sm transition focus-within:border-ember/50 focus-within:ring-4 focus-within:ring-ember/10 dark:border-cream/10 dark:bg-cocoa-2">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={`اكتب لـ${name}…`}
              aria-label="رسالتك"
              className="block max-h-40 w-full resize-none bg-transparent text-[16px] leading-relaxed outline-none placeholder:text-ink-soft/70 dark:placeholder:text-cream/35"
            />
          </div>
          {streaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              aria-label="إيقاف الرد"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink text-paper transition active:scale-95 dark:bg-cream dark:text-cocoa"
            >
              <Square size={16} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="إرسال"
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ember text-white shadow-md shadow-ember/25 transition hover:bg-ember-deep active:scale-95 disabled:bg-ink/15 disabled:shadow-none dark:disabled:bg-cream/15"
            >
              <ArrowUp size={21} strokeWidth={2.4} />
            </button>
          )}
        </form>
        <p className="mx-auto mt-2 max-w-2xl text-center text-[11px] text-ink-soft/80 dark:text-cream/40">
          {name} رفيق ذكاء اصطناعي وليس إنساناً · المحادثة محفوظة على جهازك فقط
        </p>
      </footer>

      {showSettings && (
        <SettingsSheet
          settings={settings}
          onClose={() => setShowSettings(false)}
          onSave={(s) => {
            setSettings(s);
            setShowSettings(false);
          }}
        />
      )}

      {confirmClear && (
        <Dialog onClose={() => setConfirmClear(false)}>
          <h2 className="text-lg font-semibold">مسح المحادثة؟</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft dark:text-cream/60">
            سيتم حذف كل الرسائل من هذا الجهاز، وسينسى {name} ما تحدّثتما عنه. لا يمكن التراجع عن ذلك.
          </p>
          <div className="mt-5 flex gap-2">
            <button
              onClick={clearChat}
              className="flex-1 rounded-full bg-ember py-2.5 font-medium text-white transition hover:bg-ember-deep"
            >
              نعم، امسح
            </button>
            <button
              onClick={() => setConfirmClear(false)}
              className="flex-1 rounded-full border border-ink/15 py-2.5 font-medium transition hover:bg-ink/5 dark:border-cream/15 dark:hover:bg-cream/5"
            >
              إلغاء
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

/* ---------- pieces ---------- */

function Avatar({ name, size }: { name: string; size: 'md' | 'lg' }) {
  const letter = Array.from(name.replace(/[ً-ْ]/g, '').trim())[0] ?? '؟';
  const cls = size === 'lg' ? 'h-20 w-20 text-4xl' : 'h-11 w-11 text-xl';
  return (
    <div
      className={`${cls} relative grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-ember to-[#e39a5f] font-name text-white shadow-inner`}
      aria-hidden
    >
      <span className="-mt-1">{letter}</span>
      <span className="absolute -bottom-0.5 -end-0.5 h-3 w-3 rounded-full border-2 border-paper bg-sage dark:border-cocoa" />
    </div>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-ink/6 hover:text-ink active:scale-95 disabled:opacity-35 dark:text-cream/60 dark:hover:bg-cream/8 dark:hover:text-cream"
    >
      {children}
    </button>
  );
}

function EmptyState({ name, onPick }: { name: string; onPick: (s: string) => void }) {
  return (
    <div className="fade-in flex flex-col items-center pt-[8vh] text-center">
      <Avatar name={name} size="lg" />
      <h2 className="mt-5 font-name text-3xl">أهلاً، أنا {name} 🌿</h2>
      <p className="mt-2 max-w-sm text-[15px] leading-relaxed text-ink-soft dark:text-cream/60">
        رفيقك الذكي. احكيلي عن يومك، عن شي يشغل بالك، أو أي شي حابب تشاركه — وأنا هنا أسمعك وأتذكّر.
      </p>
      <div className="mt-7 flex max-w-md flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => onPick(s)}
            className="rounded-full border border-ink/10 bg-white/60 px-4 py-2 text-sm transition hover:border-ember/40 hover:bg-white active:scale-[0.97] dark:border-cream/10 dark:bg-cocoa-2 dark:hover:border-ember/50 dark:hover:bg-cocoa-3"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function Bubble({ message, typing, onRetry }: { message: Message; typing?: boolean; onRetry?: () => void }) {
  const mine = message.role === 'user';
  return (
    <div className={`bubble-in flex flex-col ${mine ? 'items-start' : 'items-end'}`}>
      <div
        dir="auto"
        className={
          mine
            ? 'max-w-[85%] rounded-[1.4rem] rounded-ss-md bg-ember px-4 py-2.5 text-[15.5px] leading-relaxed text-white shadow-sm shadow-ember/20 whitespace-pre-wrap break-words'
            : `max-w-[88%] rounded-[1.4rem] rounded-se-md px-4 py-2.5 text-[15.5px] leading-relaxed shadow-sm break-words ${
                message.error
                  ? 'border border-ember/30 bg-ember/8 text-ember-deep dark:text-[#f0a07e]'
                  : 'border border-ink/6 bg-white/85 dark:border-cream/6 dark:bg-cocoa-2'
              }`
        }
      >
        {typing ? (
          <span className="flex gap-1 py-1.5" aria-label="يكتب">
            <span className="typing-dot h-2 w-2 rounded-full bg-ink-soft dark:bg-cream/50" />
            <span className="typing-dot h-2 w-2 rounded-full bg-ink-soft dark:bg-cream/50" />
            <span className="typing-dot h-2 w-2 rounded-full bg-ink-soft dark:bg-cream/50" />
          </span>
        ) : mine ? (
          message.text
        ) : (
          <div className="prose-chat">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.text}</ReactMarkdown>
          </div>
        )}
      </div>
      <div className="mt-1 flex items-center gap-2 px-2 text-[11px] text-ink-soft/70 dark:text-cream/35">
        <span>{timeFmt.format(message.at)}</span>
        {onRetry && (
          <button onClick={onRetry} className="inline-flex items-center gap-1 text-ember hover:underline">
            <RotateCcw size={12} /> إعادة المحاولة
          </button>
        )}
      </div>
    </div>
  );
}

function Dialog({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fade-in fixed inset-0 z-50 grid place-items-center bg-black/40 p-6 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-paper p-6 shadow-2xl dark:bg-cocoa-2"
      >
        {children}
      </div>
    </div>
  );
}

function SettingsSheet({
  settings,
  onSave,
  onClose,
}: {
  settings: Settings;
  onSave: (s: Settings) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(settings);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft((d) => ({ ...d, [k]: v }));

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const field = 'w-full rounded-2xl border border-ink/12 bg-white/70 px-4 py-3 text-[16px] outline-none transition focus:border-ember/50 focus:ring-4 focus:ring-ember/10 dark:border-cream/12 dark:bg-cocoa-3';
  const label = 'mb-2 block text-sm font-medium';

  return (
    <div className="fade-in fixed inset-0 z-40 flex items-end justify-center bg-black/40 backdrop-blur-sm sm:items-center sm:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="إعدادات الرفيق"
        onClick={(e) => e.stopPropagation()}
        className="sheet-in flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-[2rem] bg-paper shadow-2xl sm:rounded-[2rem] dark:bg-cocoa-2"
      >
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <div>
            <h2 className="font-name text-2xl">إعدادات الرفيق</h2>
            <p className="text-xs text-ink-soft dark:text-cream/50">خصّص اسم رفيقك وشخصيته وطريقة كلامه</p>
          </div>
          <IconButton label="إغلاق" onClick={onClose}>
            <X size={20} />
          </IconButton>
        </div>

        <div className="scroll-soft flex-1 space-y-6 overflow-y-auto px-6 py-4">
          <div>
            <label className={label} htmlFor="c-name">الاسم</label>
            <input
              id="c-name"
              className={field}
              maxLength={40}
              value={draft.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder={DEFAULT_SETTINGS.name}
            />
          </div>

          <div>
            <span className={label}>شخصيات جاهزة</span>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => {
                const active = draft.personality === p.personality && draft.tone === p.tone;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, personality: p.personality, tone: p.tone }))}
                    className={`rounded-full border px-4 py-2 text-sm transition ${
                      active
                        ? 'border-ember bg-ember/10 text-ember-deep dark:text-[#f0a07e]'
                        : 'border-ink/12 hover:border-ember/40 dark:border-cream/12'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className={label} htmlFor="c-personality">الشخصية</label>
            <textarea
              id="c-personality"
              rows={3}
              maxLength={600}
              className={`${field} resize-none leading-relaxed`}
              value={draft.personality}
              onChange={(e) => set('personality', e.target.value)}
              placeholder="صف شخصية رفيقك بكلماتك…"
            />
          </div>

          <div>
            <span className={label}>النبرة</span>
            <div className="flex flex-wrap gap-2">
              {TONES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => set('tone', t)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm transition ${
                    draft.tone === t
                      ? 'border-ember bg-ember text-white'
                      : 'border-ink/12 hover:border-ember/40 dark:border-cream/12'
                  }`}
                >
                  {draft.tone === t && <Check size={14} />} {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className={label} htmlFor="c-dialect">اللهجة</label>
            <select id="c-dialect" className={field} value={draft.dialect} onChange={(e) => set('dialect', e.target.value)}>
              {DIALECTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setDraft(DEFAULT_SETTINGS)}
            className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ember dark:text-cream/55"
          >
            <RotateCcw size={14} /> استعادة الإعدادات الافتراضية
          </button>
        </div>

        <div className="border-t border-ink/8 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 dark:border-cream/8">
          <button
            onClick={() => onSave({ ...draft, name: draft.name.trim() || DEFAULT_SETTINGS.name })}
            className="w-full rounded-full bg-ember py-3.5 font-medium text-white shadow-md shadow-ember/25 transition hover:bg-ember-deep active:scale-[0.99]"
          >
            حفظ
          </button>
        </div>
      </div>
    </div>
  );
}
