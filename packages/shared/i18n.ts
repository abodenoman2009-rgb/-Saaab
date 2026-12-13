import type { ArabicDialect, CompanionState, MemoryCategory, ToneStyle, UILanguage } from './types';

export interface Dictionary {
  brand: string;
  brandSubtitle: string;
  navCompanion: string;
  navMemory: string;
  navVoice: string;
  navUsage: string;
  navAccount: string;
  newChat: string;
  searchChats: string;
  noChats: string;
  noMatchingChats: string;
  conversationsHeading: string;
  messagesCount: (n: number) => string;
  modeText: string;
  modeVoice: string;
  modeMixed: string;
  deleteChat: string;
  renameChat: string;
  save: string;
  cancel: string;
  delete: string;
  confirmDeleteChat: string;
  openMenu: string;
  closeMenu: string;
  themeDark: string;
  themeLight: string;
  toggleTheme: string;
  toggleLang: string;
  states: Record<CompanionState, string>;
  heroHeadline: (name?: string) => string;
  heroSubline: string;
  startLiveVoice: string;
  endLiveVoice: string;
  stopAudio: string;
  stopGenerating: string;
  interrupt: string;
  muteMic: string;
  unmuteMic: string;
  dictate: string;
  stopDictate: string;
  transcribing: string;
  send: string;
  composerPlaceholder: string;
  liveBannerHint: string;
  youSaid: string;
  rafiqSpeaking: string;
  continueInText: string;
  retryConnection: string;
  offlineBanner: string;
  listen: string;
  loadingVoice: string;
  copy: string;
  copied: string;
  saveToMemory: string;
  savedToMemory: string;
  sensitiveBlocked: string;
  starters: Array<{ label: string; prompt: string }>;
  memoryTitle: string;
  memorySubtitle: string;
  memoryToggleLabel: string;
  memoryToggleDesc: string;
  memorySearchPlaceholder: string;
  memoryAddPlaceholder: string;
  memoryAddButton: string;
  memoryEmpty: string;
  memoryPrivacyNote: string;
  memoryPin: string;
  memoryUnpin: string;
  memoryAll: string;
  memoryExtractBtn: string;
  memoryExtracting: string;
  memoryCategories: Record<MemoryCategory, string>;
  voiceTitle: string;
  voiceSubtitle: string;
  voiceCatalogTitle: string;
  voiceCharacterLabel: string;
  voiceCharacterHint: string;
  voiceSelectLabel: string;
  voiceGroupFemale: string;
  voiceGroupOther: string;
  voiceRestartHint: string;
  switchingVoiceLabel: string;
  childPitchLabel: string;
  childPitchDesc: string;
  voicePreview: string;
  voicePreviewStop: string;
  voiceRecommended: string;
  voiceSpeed: string;
  voiceVolume: string;
  voiceLanguage: string;
  langAuto: string;
  langAr: string;
  langEn: string;
  voiceDialect: string;
  dialects: Record<ArabicDialect, string>;
  voiceTone: string;
  tones: Record<ToneStyle, string>;
  thinkingLabel: string;
  thinkingFast: string;
  thinkingDeep: string;
  behaviorHeading: string;
  continuousVoice: string;
  continuousVoiceDesc: string;
  interruptibleLabel: string;
  interruptibleDesc: string;
  autoSpeakLabel: string;
  autoSpeakDesc: string;
  noiseSuppressionLabel: string;
  noiseSuppressionDesc: string;
  audioConsentNote: string;
  usageTitle: string;
  usageSubtitle: string;
  usageTotalTokens: string;
  usageVoiceMinutes: string;
  usageTtsChars: string;
  usageEstimatedCost: string;
  usageRequests: string;
  usageTableKind: string;
  usageTableModel: string;
  usageTableTokens: string;
  usageTableAudio: string;
  usageTableCost: string;
  usageTableTime: string;
  usageEmpty: string;
  usageClear: string;
  accountTitle: string;
  accountSubtitle: string;
  guestNoticeTitle: string;
  guestNoticeBody: string;
  signInGoogle: string;
  orEmail: string;
  tabLogin: string;
  tabRegister: string;
  tabReset: string;
  emailLabel: string;
  passwordLabel: string;
  nameLabel: string;
  loginBtn: string;
  registerBtn: string;
  resetBtn: string;
  resetSent: string;
  verifyEmailNotice: string;
  resendVerify: string;
  profileHeading: string;
  preferredNameLabel: string;
  preferredNameHint: string;
  savedLabel: string;
  sessionsHeading: string;
  currentDevice: string;
  revokedLabel: string;
  signOut: string;
  signOutAll: string;
  privacyHeading: string;
  exportData: string;
  clearAllChats: string;
  clearAllMemories: string;
  deleteAccount: string;
  confirmClearChats: string;
  confirmClearMemories: string;
  confirmDeleteAccount: string;
  signInCtaSidebar: string;
  guestLabel: string;
  attachFile: string;
  replaceFile: string;
  removeFile: string;
  shareWithVoice: string;
  sharedWithVoice: string;
  analyzingMedia: string;
  cameraStart: string;
  cameraStop: string;
  cameraFlip: string;
  cameraSnapToChat: string;
  cameraLiveBadge: string;
  cameraNeedsVoiceHint: string;
  taskModeAnalyze: string;
  taskModeOcr: string;
  taskModeTranslate: string;
  taskModeSolve: string;
  taskModeSummarize: string;
  targetLangLabel: string;
  privacyMediaHint: string;
}

export const TRANSLATIONS: Record<UILanguage, Dictionary> = {
  ar: {
    brand: 'رفيقة',
    brandSubtitle: 'Rafiqa AI',
    navCompanion: 'المحادثة',
    navMemory: 'الذاكرة',
    navVoice: 'الصوت',
    navUsage: 'الاستهلاك',
    navAccount: 'الحساب',
    newChat: 'محادثة جديدة',
    searchChats: 'ابحث في المحادثات…',
    noChats: 'لا توجد محادثات محفوظة بعد.',
    noMatchingChats: 'لا توجد نتائج مطابقة.',
    conversationsHeading: 'السجل',
    messagesCount: (n) => (n === 1 ? 'رسالة واحدة' : n === 2 ? 'رسالتان' : `${n} رسائل`),
    modeText: 'كتابي',
    modeVoice: 'صوتي',
    modeMixed: 'صوت ونص',
    deleteChat: 'حذف المحادثة',
    renameChat: 'إعادة تسمية',
    save: 'حفظ',
    cancel: 'إلغاء',
    delete: 'حذف',
    confirmDeleteChat: 'هل تريد حذف هذه المحادثة نهائياً؟',
    openMenu: 'فتح القائمة الجانبية',
    closeMenu: 'إغلاق القائمة الجانبية',
    themeDark: 'داكن',
    themeLight: 'فاتح',
    toggleTheme: 'تبديل المظهر',
    toggleLang: 'English',
    states: {
      idle: 'جاهزة للمحادثة',
      connecting: 'جاري الاتصال الصوتي…',
      listening: 'تستمع إليك الآن',
      thinking: 'تفكّر في الرد…',
      speaking: 'تتحدث الآن',
      reconnecting: 'إعادة الاتصال…',
      error: 'تعذّر إكمال الاتصال',
    },
    heroHeadline: (name) => (name ? `أهلاً ${name}، كيف يومك؟` : 'أهلاً بك، أنا رفيقة.'),
    heroSubline: 'تحدث معي بالصوت مباشرة أو اكتب ما يدور في ذهنك، وسنكمل الحديث بسلاسة في السجل نفسه.',
    startLiveVoice: 'ابدأ محادثة صوتية',
    endLiveVoice: 'إنهاء المكالمة',
    stopAudio: 'إيقاف الصوت',
    stopGenerating: 'إيقاف التوليد',
    interrupt: 'مقاطعة',
    muteMic: 'كتم الميكروفون',
    unmuteMic: 'إلغاء الكتم',
    dictate: 'إملاء صوتي',
    stopDictate: 'إنهاء التسجيل',
    transcribing: 'جاري تحويل الصوت إلى نص…',
    send: 'إرسال',
    composerPlaceholder: 'اكتب رسالتك هنا أو استخدم الميكروفون…',
    liveBannerHint: 'تحدث بحرية — يمكنك مقاطعتي في أي لحظة وسيُحفظ النص تلقائياً داخل المحادثة.',
    youSaid: 'أنت',
    rafiqSpeaking: 'رفيقة',
    continueInText: 'المتابعة كتابةً',
    retryConnection: 'إعادة المحاولة',
    offlineBanner: 'انقطع الاتصال بالإنترنت. ستُستأنف الخدمة تلقائياً فور عودته.',
    listen: 'استماع',
    loadingVoice: 'جاري تجهيز الصوت…',
    copy: 'نسخ',
    copied: 'تم النسخ',
    saveToMemory: 'حفظ في الذاكرة',
    savedToMemory: 'تم الحفظ',
    sensitiveBlocked: 'لم يُحفظ النص لحماية خصوصيتك لاحتوائه على بيانات قد تكون حساسة.',
    starters: [
      {
        label: 'نظّم أولويات يومي',
        prompt: 'مرحباً رفيقة، ساعديني في ترتيب يوم عمل هادئ ومنتج في ثلاث أولويات واضحة.',
      },
      {
        label: 'اشرح فكرة ببساطة',
        prompt: 'اشرح لي فكرة قواعد البيانات المتجهية (Vector Databases) بأسلوب مبسط ومثال يومي.',
      },
      {
        label: 'صِغ رسالة مهنية',
        prompt: 'أريد صياغة بريد إلكتروني مهذب ومختصر لمتابعة عرض مشروع لم أتلقَّ عليه رداً منذ أسبوع.',
      },
      {
        label: 'مراجعة فكرة مشروع',
        prompt: 'أفكر في إطلاق منتج رقمي صغير. اطرح عليّ أهم ثلاثة أسئلة لأتحقق من جدواه.',
      },
    ],
    memoryTitle: 'الذاكرة الشخصية',
    memorySubtitle: 'المعلومات التي تسمح لرفيقة بتذكّرها لفهمك بشكل أفضل عبر جميع المحادثات النصية والصوتية.',
    memoryToggleLabel: 'استخدام الذاكرة في المحادثات',
    memoryToggleDesc: 'عند التعطيل، لن تستعين رفيقة بذاكرتك المحفوظة ولن تقترح حفظ تفاصيل جديدة.',
    memorySearchPlaceholder: 'ابحث في ذكرياتك (يدعم الجذور العربية والإنجليزية)…',
    memoryAddPlaceholder: 'مثال: اسمي كريم وأعمل على تطبيق تعليمي بلغة TypeScript…',
    memoryAddButton: 'إضافة ذكرى',
    memoryEmpty: 'ذاكرتك فارغة حالياً. أضف معلومة تفضل أن تتذكرها رفيقة أو احفظ نقاطاً مباشرة من أي محادثة.',
    memoryPrivacyNote: 'لا تقوم رفيقة بحفظ كلمات المرور أو رموز التحقق أو أرقام البطاقات تلقائياً. يمكنك تعديل أو حذف أي ذكرى في أي وقت.',
    memoryPin: 'تثبيت',
    memoryUnpin: 'إلغاء التثبيت',
    memoryAll: 'الكل',
    memoryExtractBtn: 'استخلاص من المحادثة الحالية',
    memoryExtracting: 'جاري المراجعة…',
    memoryCategories: {
      identity: 'التعريف والاسم',
      preference: 'تفضيلات الحديث',
      goal: 'الأهداف',
      project: 'المشاريع',
      fact: 'معلومات عامة',
    },
    voiceTitle: 'إعدادات الصوت والمحادثة',
    voiceSubtitle: 'اختاري أو اختر الصوت الأنثوي الناعم المناسب واضبط السرعة واللهجة العربية وسلوك المحادثة المباشرة.',
    voiceCatalogTitle: 'الأصوات المتاحة',
    voiceCharacterLabel: 'شخصية الصوت (رجل / امرأة / طفل / طفلة)',
    voiceCharacterHint: 'يمكنك أيضاً تغيير الشخصية بالصوت أثناء المكالمة مثل: «غيّر صوتك إلى بنت» أو «تكلّم بصوت طفل».',
    voiceSelectLabel: 'اختر الصوت المباشر',
    voiceGroupFemale: 'أصوات أنثوية ناعمة',
    voiceGroupOther: 'أصوات أخرى',
    voiceRestartHint: 'يُحفظ اختيارك تلقائياً في المتصفح، وعند تغييره أثناء مكالمة نشطة تُعاد بدء الجلسة بالصوت الجديد.',
    switchingVoiceLabel: 'جارٍ تغيير الصوت...',
    childPitchLabel: 'تأثير صوت الطفل',
    childPitchDesc: 'يرفع نبرة الصوت الوارد قليلاً (+3 إلى +3.5 semitones) عبر AudioWorklet عند اختيار صوت طفل أو طفلة دون تغيير سرعة الكلام.',
    voicePreview: 'معاينة',
    voicePreviewStop: 'إيقاف',
    voiceRecommended: 'مقترح',
    voiceSpeed: 'سرعة الكلام',
    voiceVolume: 'مستوى الصوت',
    voiceLanguage: 'لغة الاستماع والرد',
    langAuto: 'تلقائي (عربي / إنجليزي)',
    langAr: 'العربية',
    langEn: 'الإنجليزية',
    voiceDialect: 'اللهجة العربية المفضلة',
    dialects: {
      'ar-MSA': 'عربية واضحة معاصرة (افتراضي)',
      'ar-Gulf': 'خليجية مهذبة',
      'ar-Levantine': 'شامية لطيفة',
      'ar-Egyptian': 'مصرية راقية',
      'ar-Maghrebi': 'مغاربية مبسطة',
    },
    voiceTone: 'نبرة الحوار',
    tones: {
      balanced: 'متوازنة (ودودة وجادة عند اللزوم)',
      friendly: 'ودودة ودافئة',
      focused: 'هادئة ومباشرة',
    },
    thinkingLabel: 'عمق التحليل في المحادثة الكتابية',
    thinkingFast: 'سريع وطبيعي',
    thinkingDeep: 'عميق للبرمجة والتحليل',
    behaviorHeading: 'التجربة الصوتية والخصوصية',
    continuousVoice: 'محادثة متتابعة تلقائياً',
    continuousVoiceDesc: 'العودة للاستماع فور انتهاء رفيقة من الإجابة دون الضغط مجدداً.',
    interruptibleLabel: 'السماح بمقاطعة رفيقة',
    interruptibleDesc: 'إيقاف الصوت فوراً عند بدء حديثك أثناء الرد.',
    autoSpeakLabel: 'قراءة الردود الكتابية تلقائياً',
    autoSpeakDesc: 'تشغيل الصوت تلقائياً بعد اكتمال كل إجابة مكتوبة.',
    noiseSuppressionLabel: 'عزل الضوضاء وإلغاء الصدى',
    noiseSuppressionDesc: 'تفعيل مرشحات الصوت المدمجة في المتصفح لتحسين وضوح الكلام.',
    audioConsentNote: 'لا يتم حفظ أي تسجيلات صوتية على الخادم. يُعالج الصوت لحظياً لتوليد الرد وعرض النص داخل المحادثة فقط.',
    usageTitle: 'مراقبة الاستهلاك',
    usageSubtitle: 'سجل فعلي لاستهلاك النماذج والرموز والصوت بناءً على محادثاتك الحقيقية فقط.',
    usageTotalTokens: 'إجمالي الرموز',
    usageVoiceMinutes: 'دقائق الصوت المباشر',
    usageTtsChars: 'أحرف التحويل الصوتي',
    usageEstimatedCost: 'التكلفة التقديرية',
    usageRequests: 'الطلبات المسجلة',
    usageTableKind: 'النوع',
    usageTableModel: 'النموذج',
    usageTableTokens: 'إدخال / إخراج',
    usageTableAudio: 'الصوت / الأحرف',
    usageTableCost: 'التقدير (USD)',
    usageTableTime: 'الوقت',
    usageEmpty: 'لم تُسجّل عمليات بعد. ابدأ محادثة نصية أو صوتية ليظهر الاستهلاك الفعلي هنا.',
    usageClear: 'مسح السجل',
    accountTitle: 'الحساب والأمان',
    accountSubtitle: 'مزامنة محادثاتك وذاكرتك الشخصية عبر الأجهزة وإدارة جلسات الدخول وخصوصية البيانات.',
    guestNoticeTitle: 'أنت تستخدم الوضع المحلي السريع',
    guestNoticeBody: 'تُحفظ محادثاتك وإعداداتك حالياً على هذا المتصفح فقط. سجّل الدخول لمزامنة سجلك وذاكرتك بأمان في قاعدة البيانات السحابية.',
    signInGoogle: 'المتابعة بحساب Google',
    orEmail: 'أو بالبريد الإلكتروني',
    tabLogin: 'تسجيل الدخول',
    tabRegister: 'إنشاء حساب',
    tabReset: 'استعادة كلمة المرور',
    emailLabel: 'البريد الإلكتروني',
    passwordLabel: 'كلمة المرور',
    nameLabel: 'الاسم الكامل',
    loginBtn: 'دخول آمن',
    registerBtn: 'إنشاء حساب وإرسال رابط التحقق',
    resetBtn: 'إرسال رابط إعادة التعيين',
    resetSent: 'تم إرسال رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.',
    verifyEmailNotice: 'بريدك الإلكتروني بانتظار التحقق لتفعيل المزامنة السحابية الكاملة. تفقّد بريدك الوارد ثم حدّث الصفحة.',
    resendVerify: 'إعادة إرسال رسالة التحقق',
    profileHeading: 'الملف الشخصي',
    preferredNameLabel: 'الاسم الذي تناديك به رفيقة',
    preferredNameHint: 'يظهر في التحية ويُستخدم بطبيعية أثناء الحديث الصوتي والكتابي.',
    savedLabel: 'تم الحفظ',
    sessionsHeading: 'الأجهزة والجلسات',
    currentDevice: 'الجهاز الحالي',
    revokedLabel: 'منتهية',
    signOut: 'تسجيل الخروج',
    signOutAll: 'تسجيل الخروج من جميع الأجهزة',
    privacyHeading: 'البيانات والخصوصية',
    exportData: 'تصدير بياناتي (JSON)',
    clearAllChats: 'حذف جميع المحادثات',
    clearAllMemories: 'مسح الذاكرة بالكامل',
    deleteAccount: 'حذف الحساب نهائياً',
    confirmClearChats: 'سيتم حذف جميع المحادثات والرسائل نهائياً. هل تريد المتابعة؟',
    confirmClearMemories: 'سيتم حذف جميع الذكريات المحفوظة نهائياً. هل تريد المتابعة؟',
    confirmDeleteAccount: 'سيتم حذف حسابك وجميع بياناتك المحفوظة نهائياً ولا يمكن التراجع.',
    signInCtaSidebar: 'تسجيل الدخول',
    guestLabel: 'حفظ محلي',
    attachFile: 'إرفاق صورة أو ملف',
    replaceFile: 'استبدال',
    removeFile: 'حذف',
    shareWithVoice: 'تحدّث عن المرفق صوتياً',
    sharedWithVoice: 'تمت مشاركة المرفق مع الصوت',
    analyzingMedia: 'جارٍ قراءة وتحليل المرفق…',
    cameraStart: 'الكاميرا المباشرة',
    cameraStop: 'إيقاف الكاميرا',
    cameraFlip: 'تبديل الكاميرا',
    cameraSnapToChat: 'التقاط صورة للمحادثة',
    cameraLiveBadge: 'رؤية مباشرة نشطة',
    cameraNeedsVoiceHint: 'ابدئي أو ابدأ المحادثة الصوتية لتتحدث مع رفيقة عمّا تراه الكاميرا، أو التقط صورة للمحادثة.',
    taskModeAnalyze: 'تحليل شامل',
    taskModeOcr: 'استخراج النص (OCR)',
    taskModeTranslate: 'ترجمة',
    taskModeSolve: 'شرح وحل خطوة بخطوة',
    taskModeSummarize: 'تلخيص',
    targetLangLabel: 'إلى اللغة:',
    privacyMediaHint: 'لا تُحفظ الصور أو الملفات على الخادم؛ تُعالج مؤقتاً للتحليل فقط.',
  },
  en: {
    brand: 'Rafiqa AI',
    brandSubtitle: 'رفيقة',
    navCompanion: 'Companion',
    navMemory: 'Memory',
    navVoice: 'Voice',
    navUsage: 'Usage',
    navAccount: 'Account',
    newChat: 'New chat',
    searchChats: 'Search conversations…',
    noChats: 'No saved conversations yet.',
    noMatchingChats: 'No matching conversations.',
    conversationsHeading: 'History',
    messagesCount: (n) => (n === 1 ? '1 message' : `${n} messages`),
    modeText: 'Text',
    modeVoice: 'Voice',
    modeMixed: 'Voice & text',
    deleteChat: 'Delete conversation',
    renameChat: 'Rename',
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    confirmDeleteChat: 'Permanently delete this conversation?',
    openMenu: 'Open sidebar menu',
    closeMenu: 'Close sidebar menu',
    themeDark: 'Dark',
    themeLight: 'Light',
    toggleTheme: 'Toggle theme',
    toggleLang: 'العربية',
    states: {
      idle: 'Ready to talk',
      connecting: 'Connecting voice…',
      listening: 'Listening',
      thinking: 'Thinking…',
      speaking: 'Speaking',
      reconnecting: 'Reconnecting…',
      error: 'Connection interrupted',
    },
    heroHeadline: (name) => (name ? `Welcome back, ${name}.` : 'Hi, I am Rafiqa.'),
    heroSubline: 'Speak naturally with live voice or type below — both flow seamlessly inside the same thread and memory.',
    startLiveVoice: 'Start live voice',
    endLiveVoice: 'End voice',
    stopAudio: 'Stop audio',
    stopGenerating: 'Stop generating',
    interrupt: 'Interrupt',
    muteMic: 'Mute microphone',
    unmuteMic: 'Unmute microphone',
    dictate: 'Dictate message',
    stopDictate: 'Stop recording',
    transcribing: 'Transcribing audio…',
    send: 'Send',
    composerPlaceholder: 'Message Rafiqa or use the microphone…',
    liveBannerHint: 'Speak freely — you can interrupt anytime, and transcripts save directly to this conversation.',
    youSaid: 'You',
    rafiqSpeaking: 'Rafiqa',
    continueInText: 'Continue in text',
    retryConnection: 'Retry',
    offlineBanner: 'You are offline. Connection will resume once internet returns.',
    listen: 'Listen',
    loadingVoice: 'Generating audio…',
    copy: 'Copy',
    copied: 'Copied',
    saveToMemory: 'Remember',
    savedToMemory: 'Saved',
    sensitiveBlocked: 'Skipped saving to protect your privacy because the text may contain sensitive details.',
    starters: [
      {
        label: 'Plan my priorities',
        prompt: 'Help me organize a calm, focused workday around three clear priorities.',
      },
      {
        label: 'Explain a concept simply',
        prompt: 'Explain vector databases in simple terms using an everyday analogy.',
      },
      {
        label: 'Draft a polite follow-up',
        prompt: 'Write a warm, concise follow-up email about a project proposal sent last week.',
      },
      {
        label: 'Stress-test an idea',
        prompt: 'I am exploring a small digital product idea. Ask me the three sharpest questions to validate it.',
      },
    ],
    memoryTitle: 'Personal memory',
    memorySubtitle: 'Details you let Rafiqa remember across both text and voice conversations.',
    memoryToggleLabel: 'Use memory in conversations',
    memoryToggleDesc: 'When off, Rafiqa will not read saved memories or suggest new ones.',
    memorySearchPlaceholder: 'Search memories (Arabic & English aware)…',
    memoryAddPlaceholder: 'Example: My name is Karim and I am building a TypeScript learning app…',
    memoryAddButton: 'Add memory',
    memoryEmpty: 'Your memory vault is empty. Add a preference or goal here, or save highlights straight from any reply.',
    memoryPrivacyNote: 'Passwords, verification codes, API keys, and payment card numbers are blocked from automatic storage. You can edit or delete any memory anytime.',
    memoryPin: 'Pin',
    memoryUnpin: 'Unpin',
    memoryAll: 'All',
    memoryExtractBtn: 'Extract from active chat',
    memoryExtracting: 'Reviewing…',
    memoryCategories: {
      identity: 'Identity',
      preference: 'Preferences',
      goal: 'Goals',
      project: 'Projects',
      fact: 'General facts',
    },
    voiceTitle: 'Voice & conversation',
    voiceSubtitle: 'Choose a soft natural female voice, tune speed and volume, and configure live voice behavior.',
    voiceCatalogTitle: 'Available voices',
    voiceCharacterLabel: 'Voice character (man / woman / boy / girl)',
    voiceCharacterHint: 'You can also switch by speaking mid-call, e.g. “switch your voice to a child” or “speak as a man”.',
    voiceSelectLabel: 'Select live voice',
    voiceGroupFemale: 'Soft female voices',
    voiceGroupOther: 'Other voices',
    voiceRestartHint: 'Saved automatically in your browser. Switching voices during an active call restarts the session with the new voice.',
    switchingVoiceLabel: 'Switching voice...',
    childPitchLabel: 'Child voice effect',
    childPitchDesc: 'Applies a subtle upward pitch shift (+3 to +3.5 semitones) via AudioWorklet on child voices without changing speech speed.',
    voicePreview: 'Preview',
    voicePreviewStop: 'Stop',
    voiceRecommended: 'Recommended',
    voiceSpeed: 'Speech rate',
    voiceVolume: 'Playback volume',
    voiceLanguage: 'Spoken & reply language',
    langAuto: 'Automatic (Arabic / English)',
    langAr: 'Arabic',
    langEn: 'English',
    voiceDialect: 'Preferred Arabic dialect',
    dialects: {
      'ar-MSA': 'Clear Modern Arabic (default)',
      'ar-Gulf': 'Polite Gulf',
      'ar-Levantine': 'Gentle Levantine',
      'ar-Egyptian': 'Refined Egyptian',
      'ar-Maghrebi': 'Clear Maghrebi',
    },
    voiceTone: 'Conversational tone',
    tones: {
      balanced: 'Balanced (warm & poised)',
      friendly: 'Warm & friendly',
      focused: 'Calm & direct',
    },
    thinkingLabel: 'Text reasoning depth',
    thinkingFast: 'Fast & natural',
    thinkingDeep: 'Deep coding & analysis',
    behaviorHeading: 'Live voice & privacy',
    continuousVoice: 'Continuous conversation',
    continuousVoiceDesc: 'Automatically return to listening after Rafiqa finishes speaking.',
    interruptibleLabel: 'Allow barge-in interruptions',
    interruptibleDesc: 'Immediately pause Rafiqa when you start talking mid-reply.',
    autoSpeakLabel: 'Auto-speak text replies',
    autoSpeakDesc: 'Play natural voice synthesis automatically for new written responses.',
    noiseSuppressionLabel: 'Noise suppression & echo cancellation',
    noiseSuppressionDesc: 'Use built-in browser filters to keep captured voice crisp.',
    audioConsentNote: 'Raw audio recordings are never archived on the server. Audio streams live purely to generate replies and transcripts.',
    usageTitle: 'API usage',
    usageSubtitle: 'Actual token, speech synthesis, and live voice volume logged from your real requests.',
    usageTotalTokens: 'Total tokens',
    usageVoiceMinutes: 'Live voice minutes',
    usageTtsChars: 'TTS characters',
    usageEstimatedCost: 'Estimated cost',
    usageRequests: 'Logged requests',
    usageTableKind: 'Type',
    usageTableModel: 'Model',
    usageTableTokens: 'Input / output',
    usageTableAudio: 'Audio / chars',
    usageTableCost: 'Est. USD',
    usageTableTime: 'Time',
    usageEmpty: 'No usage recorded yet. Send a message or start a voice session to see real figures here.',
    usageClear: 'Clear log',
    accountTitle: 'Account & security',
    accountSubtitle: 'Sync your conversations and memories across devices, review active sessions, and manage your data.',
    guestNoticeTitle: 'Using local browser workspace',
    guestNoticeBody: 'Your conversations and preferences are stored only in this browser right now. Sign in to sync securely across devices in the cloud database.',
    signInGoogle: 'Continue with Google',
    orEmail: 'or with email',
    tabLogin: 'Sign in',
    tabRegister: 'Create account',
    tabReset: 'Reset password',
    emailLabel: 'Email address',
    passwordLabel: 'Password',
    nameLabel: 'Full name',
    loginBtn: 'Sign in securely',
    registerBtn: 'Create account & send verification',
    resetBtn: 'Send reset link',
    resetSent: 'A password reset link has been sent to your email.',
    verifyEmailNotice: 'Please verify your email address via the link sent to your inbox to enable full cloud sync.',
    resendVerify: 'Resend verification email',
    profileHeading: 'Profile',
    preferredNameLabel: 'Name Rafiqa calls you',
    preferredNameHint: 'Used naturally in greetings and across voice and text conversations.',
    savedLabel: 'Saved',
    sessionsHeading: 'Devices & sessions',
    currentDevice: 'This device',
    revokedLabel: 'Signed out',
    signOut: 'Sign out',
    signOutAll: 'Sign out all devices',
    privacyHeading: 'Data & privacy',
    exportData: 'Export my data (JSON)',
    clearAllChats: 'Delete all conversations',
    clearAllMemories: 'Clear all memories',
    deleteAccount: 'Delete account permanently',
    confirmClearChats: 'This permanently deletes all saved conversations and messages. Continue?',
    confirmClearMemories: 'This permanently deletes all saved memories. Continue?',
    confirmDeleteAccount: 'This permanently removes your account and all cloud data.',
    signInCtaSidebar: 'Sign in',
    guestLabel: 'Local mode',
    attachFile: 'Attach image or file',
    replaceFile: 'Replace',
    removeFile: 'Remove',
    shareWithVoice: 'Discuss in live voice',
    sharedWithVoice: 'Shared with live voice',
    analyzingMedia: 'Reading & analyzing attachment…',
    cameraStart: 'Live Camera',
    cameraStop: 'Stop Camera',
    cameraFlip: 'Flip Camera',
    cameraSnapToChat: 'Snap to chat',
    cameraLiveBadge: 'Live Vision active',
    cameraNeedsVoiceHint: 'Start live voice to talk about what the camera sees, or snap a frame into chat.',
    taskModeAnalyze: 'Analyze',
    taskModeOcr: 'Extract text (OCR)',
    taskModeTranslate: 'Translate',
    taskModeSolve: 'Solve step-by-step',
    taskModeSummarize: 'Summarize',
    targetLangLabel: 'Into:',
    privacyMediaHint: 'Files stay temporary for this turn and are never archived permanently.',
  },
};
