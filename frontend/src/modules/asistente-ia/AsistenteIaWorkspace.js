import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  BookOpen,
  Code2,
  Globe,
  Lightbulb,
  Send,
  Mic,
  MicOff,
  Volume2,
  Square,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Trash2,
  RotateCcw,
  Settings2,
  MessageSquare,
  Check,
  Copy,
  AlertCircle,
  X,
  Zap,
  ListChecks,
  Paperclip,
  Image as ImageIcon,
  FileAudio,
  FileText,
} from 'lucide-react';
import {
  AI_PROVIDERS,
  loadAdapterConfig,
  saveAdapterConfig,
  sendAssistantMessage,
} from './aiAdapter';

const STORAGE_CHATS_KEY = 'fenix_ai_sandbox_chats_v1';
const STORAGE_PREFS_KEY = 'fenix_ai_sandbox_prefs_v1';

const NOTEBOOKS = [
  { id: 'General', label: 'General', icon: BookOpen, defaultMode: 'rapido' },
  { id: 'Programación', label: 'Programación', icon: Code2, defaultMode: 'pasos' },
  { id: 'Investigación Web', label: 'Investigación Web', icon: Globe, defaultMode: 'web' },
  { id: 'Ideas', label: 'Ideas', icon: Lightbulb, defaultMode: 'rapido' },
];

const MODES = [
  { id: 'rapido', label: 'Chat rápido', icon: Zap },
  { id: 'pasos', label: 'Tarea / Paso a paso', icon: ListChecks },
  { id: 'web', label: 'Investigación Web', icon: Globe },
];

const STYLES = ['Directa', 'Detallada', 'Didáctica', 'Técnica'];
const SPEEDS = [0.9, 1.0, 1.25, 1.5];

const WELCOME_SUGGESTIONS = [
  {
    text: 'Buscar información actualizada en la web',
    mode: 'web',
    notebook: 'Investigación Web',
    icon: Globe,
  },
  {
    text: 'Ayudarme con código o una tarea',
    mode: 'pasos',
    notebook: 'Programación',
    icon: Code2,
  },
  {
    text: 'Explicarme un tema paso a paso',
    mode: 'pasos',
    notebook: 'General',
    icon: BookOpen,
  },
  {
    text: 'Conversar y generar ideas',
    mode: 'rapido',
    notebook: 'Ideas',
    icon: Lightbulb,
  },
];

function createEmptyChat(notebook = 'General', mode = 'rapido') {
  return {
    id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: 'Nueva conversación',
    notebook,
    mode,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messages: [],
  };
}

function cleanTextForSpeech(text = '') {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' bloque de código ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const MAX_ATTACHMENTS = 4;
const MAX_FILE_SIZE_BYTES = 6 * 1024 * 1024; // 6 MB por archivo
const TEXT_FILE_REGEX = /\.(txt|md|csv|json|js|ts|jsx|tsx|py|html|css|sql|xml|yaml|yml|log|env)$/i;

function formatBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

function readAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el texto del documento.'));
    reader.readAsText(file, 'utf-8');
  });
}

async function processSelectedFile(file) {
  const mime = String(file.type || '').toLowerCase();
  const isImage = mime.startsWith('image/');
  const isAudio = mime.startsWith('audio/');
  const isPdf = mime === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isText = mime.startsWith('text/') || TEXT_FILE_REGEX.test(file.name);

  let kind = 'document';
  if (isImage) kind = 'image';
  else if (isAudio) kind = 'audio';
  else if (isPdf) kind = 'pdf';

  let base64Data = '';
  let previewUrl = '';
  let textContent = '';

  if (isImage || isAudio || isPdf) {
    const dataUrl = await readAsDataUrl(file);
    const commaIdx = dataUrl.indexOf(',');
    base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
    if (isImage || isAudio) {
      previewUrl = dataUrl;
    }
  } else if (isText) {
    textContent = (await readAsText(file)).slice(0, 25000);
  } else {
    // Otros documentos binarios (.docx, .xlsx, etc.): enviar base64 si cabe o metadatos
    const dataUrl = await readAsDataUrl(file);
    const commaIdx = dataUrl.indexOf(',');
    base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
  }

  return {
    id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: file.name,
    kind,
    mimeType: file.type || (isPdf ? 'application/pdf' : 'application/octet-stream'),
    size: file.size || 0,
    base64Data,
    previewUrl,
    textContent,
  };
}

function sanitizeChatsForStorage(chatList) {
  return chatList.slice(0, 30).map((chat) => ({
    ...chat,
    messages: (chat.messages || []).map((msg) => ({
      ...msg,
      attachments: Array.isArray(msg.attachments)
        ? msg.attachments.map((att) => ({
            id: att.id,
            name: att.name,
            kind: att.kind,
            mimeType: att.mimeType,
            size: att.size,
            // Conservar solo miniaturas ligeras de imagen (<180KB) en localStorage para no agotar cuota
            previewUrl:
              att.kind === 'image' && att.previewUrl && att.previewUrl.length < 240000
                ? att.previewUrl
                : '',
            textContent: att.textContent ? att.textContent.slice(0, 2000) : '',
          }))
        : [],
    })),
  }));
}

function FormattedMessageText({ text }) {
  const paragraphs = String(text || '').split('\n');
  return (
    <div className="space-y-1.5 text-sm leading-relaxed text-neutral-100 break-words">
      {paragraphs.map((line, idx) => {
        if (!line.trim()) return <div key={idx} className="h-1.5" />;
        // Renderizar negritas **texto** y código `codigo` de forma segura
        const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={idx} className="whitespace-pre-wrap">
            {parts.map((part, pIdx) => {
              if (part.startsWith('**') && part.endsWith('**')) {
                return (
                  <strong key={pIdx} className="font-semibold text-white">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              if (part.startsWith('`') && part.endsWith('`')) {
                return (
                  <code
                    key={pIdx}
                    className="px-1.5 py-0.5 rounded bg-black/50 border border-white/10 text-red-300 font-mono text-xs"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              return <React.Fragment key={pIdx}>{part}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export default function AsistenteIaWorkspace() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [chats, setChats] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [activeNotebook, setActiveNotebook] = useState('General');
  const [mode, setMode] = useState('rapido');
  const [style, setStyle] = useState('Directa');

  // Preferencias de voz
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speechRate, setSpeechRate] = useState(1.0);
  const [speakingMessageId, setSpeakingMessageId] = useState(null);
  const [speechSupported, setSpeechSupported] = useState(false);

  // Dictado STT
  const [isListening, setIsListening] = useState(false);
  const [sttSupported, setSttSupported] = useState(false);
  const [micNotice, setMicNotice] = useState('');
  const recognitionRef = useRef(null);

  // Entrada, adjuntos y estado de respuesta
  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isResponding, setIsResponding] = useState(false);
  const [statusLabel, setStatusLabel] = useState('');
  const [errorState, setErrorState] = useState(null);
  const [lastFailedTurn, setLastFailedTurn] = useState(null);
  const [openSourcesIds, setOpenSourcesIds] = useState({});
  const [copiedId, setCopiedId] = useState(null);
  const sendingRef = useRef(false);

  // Adaptador IA (Motor desacoplado)
  const [adapterConfig, setAdapterConfig] = useState(loadAdapterConfig);
  const [showAdapterModal, setShowAdapterModal] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  const messagesEndRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);

  // Inicialización de localStorage y capacidades de voz del navegador
  useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      const savedPrefs = localStorage.getItem(STORAGE_PREFS_KEY);
      if (savedPrefs) {
        const p = JSON.parse(savedPrefs);
        if (p.mode) setMode(p.mode);
        if (p.style) setStyle(p.style);
        if (typeof p.autoSpeak === 'boolean') setAutoSpeak(p.autoSpeak);
        if (p.speechRate) setSpeechRate(Number(p.speechRate) || 1.0);
        if (p.notebook) setActiveNotebook(p.notebook);
      }

      const savedChats = localStorage.getItem(STORAGE_CHATS_KEY);
      if (savedChats) {
        const parsedChats = JSON.parse(savedChats);
        if (Array.isArray(parsedChats) && parsedChats.length > 0) {
          setChats(parsedChats);
          setActiveChatId(parsedChats[0].id);
          setActiveNotebook(parsedChats[0].notebook || 'General');
          setMode(parsedChats[0].mode || 'rapido');
        } else {
          const initial = createEmptyChat('General', 'rapido');
          setChats([initial]);
          setActiveChatId(initial.id);
        }
      } else {
        const initial = createEmptyChat('General', 'rapido');
        setChats([initial]);
        setActiveChatId(initial.id);
      }
    } catch {
      const fallback = createEmptyChat('General', 'rapido');
      setChats([fallback]);
      setActiveChatId(fallback.id);
    }

    setSpeechSupported('speechSynthesis' in window);
    setSttSupported(
      Boolean(window.SpeechRecognition || window.webkitSpeechRecognition)
    );

    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }

    setHydrated(true);

    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // noop
        }
      }
    };
  }, []);

  // Guardar chats en localStorage (sin binarios pesados para respetar el límite de 5 MB)
  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        STORAGE_CHATS_KEY,
        JSON.stringify(sanitizeChatsForStorage(chats))
      );
    } catch {
      // noop
    }
  }, [chats, hydrated]);

  // Guardar preferencias en localStorage
  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        STORAGE_PREFS_KEY,
        JSON.stringify({ mode, style, autoSpeak, speechRate, notebook: activeNotebook })
      );
    } catch {
      // noop
    }
  }, [mode, style, autoSpeak, speechRate, activeNotebook, hydrated]);

  const activeChat = chats.find((c) => c.id === activeChatId) || chats[0] || null;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeChat?.messages?.length, isResponding, statusLabel]);

  // Reproducción TTS en español
  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }, []);

  const speakMessage = useCallback(
    (msgId, rawText) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

      if (speakingMessageId === msgId) {
        stopSpeaking();
        return;
      }

      window.speechSynthesis.cancel();
      const textToRead = cleanTextForSpeech(rawText);
      if (!textToRead) return;

      const utterance = new SpeechSynthesisUtterance(textToRead);
      utterance.lang = 'es-ES';
      utterance.rate = speechRate;

      const voices = window.speechSynthesis.getVoices() || [];
      const spanishVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith('es-ve')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('es-419')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('es'));
      if (spanishVoice) utterance.voice = spanishVoice;

      utterance.onend = () => setSpeakingMessageId(null);
      utterance.onerror = () => setSpeakingMessageId(null);

      setSpeakingMessageId(msgId);
      window.speechSynthesis.speak(utterance);
    },
    [speakingMessageId, speechRate, stopSpeaking]
  );

  // Dictado por voz (STT)
  const toggleListening = () => {
    if (typeof window === 'undefined') return;
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMicNotice(
        'Tu navegador actual no soporta reconocimiento de voz (SpeechRecognition). Prueba en Google Chrome o Microsoft Edge.'
      );
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'es-VE';
    recognition.interimResults = true;
    recognition.continuous = false;

    const baseText = input.trim() ? `${input.trim()} ` : '';

    recognition.onstart = () => {
      setIsListening(true);
      setMicNotice('');
    };

    recognition.onresult = (event) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setInput(`${baseText}${transcript}`.trimStart());
    };

    recognition.onerror = (ev) => {
      setIsListening(false);
      if (ev.error === 'aborted') return;
      const messagesByError = {
        'no-speech':
          'No se detectó voz en el micrófono. Pulsa el micrófono y habla de inmediato, o escribe tu pregunta.',
        'audio-capture':
          'No se detectó ningún micrófono conectado o disponible en tu PC.',
        'not-allowed':
          'Permiso de micrófono denegado. Habilítalo en el ícono de candado/configuración del navegador.',
        'service-not-allowed':
          'Permiso de micrófono denegado por el navegador.',
        network:
          'El dictado por voz del navegador falló por conexión de red. Puedes escribir tu pregunta normalmente.',
      };
      setMicNotice(
        messagesByError[ev.error] ||
          `No se pudo capturar audio del micrófono (${ev.error}). Puedes escribir tu pregunta normalmente.`
      );
    };

    recognition.onend = () => {
      setIsListening(false);
      inputRef.current?.focus();
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  // Crear nuevo chat
  const handleNewChat = (targetNotebook = activeNotebook, targetMode = mode) => {
    stopSpeaking();
    const fresh = createEmptyChat(targetNotebook, targetMode);
    setChats((prev) => [fresh, ...prev]);
    setActiveChatId(fresh.id);
    setActiveNotebook(targetNotebook);
    setMode(targetMode);
    setErrorState(null);
    setLastFailedTurn(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
    inputRef.current?.focus();
  };

  const handleSelectNotebook = (nb) => {
    setActiveNotebook(nb.id);
    if (nb.defaultMode) setMode(nb.defaultMode);
    if (activeChat && activeChat.messages.length === 0) {
      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChat.id ? { ...c, notebook: nb.id, mode: nb.defaultMode } : c
        )
      );
    } else {
      handleNewChat(nb.id, nb.defaultMode);
    }
  };

  const handleDeleteChat = (e, chatId) => {
    e.stopPropagation();
    stopSpeaking();
    setChats((prev) => {
      const remaining = prev.filter((c) => c.id !== chatId);
      if (remaining.length === 0) {
        const fresh = createEmptyChat(activeNotebook, mode);
        setActiveChatId(fresh.id);
        return [fresh];
      }
      if (chatId === activeChatId) {
        setActiveChatId(remaining[0].id);
        setActiveNotebook(remaining[0].notebook || 'General');
        setMode(remaining[0].mode || 'rapido');
      }
      return remaining;
    });
  };

  const handleFilesSelected = async (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    setMicNotice('');
    const availableSlots = MAX_ATTACHMENTS - pendingAttachments.length;
    if (availableSlots <= 0) {
      setMicNotice(`Máximo ${MAX_ATTACHMENTS} archivos adjuntos por mensaje.`);
      return;
    }

    const accepted = [];
    for (const file of incoming.slice(0, availableSlots)) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        setMicNotice(
          `"${file.name}" supera el límite de ${formatBytes(MAX_FILE_SIZE_BYTES)} por archivo.`
        );
        continue;
      }
      try {
        const processed = await processSelectedFile(file);
        accepted.push(processed);
      } catch {
        setMicNotice(`No se pudo cargar "${file.name}".`);
      }
    }

    if (accepted.length > 0) {
      setPendingAttachments((prev) => [...prev, ...accepted].slice(0, MAX_ATTACHMENTS));
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removePendingAttachment = (attId) => {
    setPendingAttachments((prev) => prev.filter((a) => a.id !== attId));
  };

  const handlePaste = (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter(Boolean);
    if (files.length > 0) {
      e.preventDefault();
      handleFilesSelected(files);
    }
  };

  // Enviar mensaje al adaptador IA
  const submitMessage = async (
    rawText,
    {
      overrideMode = null,
      overrideNotebook = null,
      overrideAdapterConfig = null,
      isRetry = false,
    } = {}
  ) => {
    const attachmentsToSend = !isRetry ? pendingAttachments : [];
    const trimmed = String(rawText || '').trim();
    const effectiveContent =
      trimmed ||
      (attachmentsToSend.length > 0 ? 'Analiza estos archivos adjuntos.' : '');

    if (
      (!effectiveContent && attachmentsToSend.length === 0) ||
      sendingRef.current ||
      isResponding ||
      !activeChat
    ) {
      return;
    }

    sendingRef.current = true;
    stopSpeaking();
    setErrorState(null);
    setMicNotice('');

    const usedMode = overrideMode || mode;
    const usedNotebook = overrideNotebook || activeNotebook;

    let updatedMessages = activeChat.messages;

    if (!isRetry) {
      const userMsg = {
        id: `msg_${Date.now()}_u`,
        role: 'user',
        content: effectiveContent,
        attachments: attachmentsToSend,
        timestamp: new Date().toISOString(),
      };
      updatedMessages = [...activeChat.messages, userMsg];

      const titleBase =
        trimmed ||
        (attachmentsToSend[0] ? `Adjunto: ${attachmentsToSend[0].name}` : 'Nueva conversación');
      const newTitle =
        activeChat.messages.length === 0
          ? titleBase.slice(0, 42) + (titleBase.length > 42 ? '…' : '')
          : activeChat.title;

      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChat.id
            ? {
                ...c,
                title: newTitle,
                notebook: usedNotebook,
                mode: usedMode,
                updatedAt: new Date().toISOString(),
                messages: updatedMessages,
              }
            : c
        )
      );
      setInput('');
      setPendingAttachments([]);
    } else if (lastFailedTurn?.messages?.length) {
      updatedMessages = lastFailedTurn.messages;
    }

    setLastFailedTurn({
      text: effectiveContent,
      mode: usedMode,
      notebook: usedNotebook,
      messages: updatedMessages,
    });

    setIsResponding(true);
    setStatusLabel(
      attachmentsToSend.length > 0
        ? 'Procesando archivos adjuntos…'
        : 'Analizando tu solicitud…'
    );

    try {
      const aiRes = await sendAssistantMessage({
        messages: updatedMessages,
        mode: usedMode,
        style,
        notebook: usedNotebook,
        adapterConfig: overrideAdapterConfig || adapterConfig,
        onStatusChange: (status) => setStatusLabel(status),
      });

      const assistantMsgId = `msg_${Date.now()}_a`;
      const assistantMsg = {
        id: assistantMsgId,
        role: 'assistant',
        content: aiRes.reply,
        followUpOptions: aiRes.followUpOptions || [],
        sources: aiRes.sources || [],
        usedWebSearch: Boolean(aiRes.usedWebSearch),
        provider: aiRes.provider,
        model: aiRes.model,
        timestamp: new Date().toISOString(),
      };

      setChats((prev) =>
        prev.map((c) =>
          c.id === activeChat.id
            ? {
                ...c,
                updatedAt: new Date().toISOString(),
                messages: [...updatedMessages, assistantMsg],
              }
            : c
        )
      );
      setLastFailedTurn(null);

      if (autoSpeak) {
        speakMessage(assistantMsgId, aiRes.reply);
      }
    } catch (err) {
      setErrorState({
        message: err?.message || 'No se pudo conectar con el servicio de IA.',
        code: err?.code || 'AI_ERROR',
      });
    } finally {
      sendingRef.current = false;
      setIsResponding(false);
      setStatusLabel('');
    }
  };

  const handleRetry = () => {
    if (!lastFailedTurn) return;
    submitMessage(lastFailedTurn.text, {
      overrideMode: lastFailedTurn.mode,
      overrideNotebook: lastFailedTurn.notebook,
      isRetry: true,
    });
  };

  const handleActivateDemoFallback = () => {
    const nextCfg = { ...adapterConfig, providerId: 'sandbox-demo' };
    setAdapterConfig(nextCfg);
    saveAdapterConfig(nextCfg);
    setErrorState(null);
    if (lastFailedTurn) {
      submitMessage(lastFailedTurn.text, {
        overrideMode: lastFailedTurn.mode,
        overrideNotebook: lastFailedTurn.notebook,
        overrideAdapterConfig: nextCfg,
        isRetry: true,
      });
    }
  };

  const handleCopy = (id, text) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  const currentProviderMeta =
    AI_PROVIDERS.find((p) => p.id === adapterConfig.providerId) || AI_PROVIDERS[0];

  return (
    <div className="flex h-[calc(100vh-4rem)] bg-[#0b0b0e] text-white overflow-hidden relative">
      {/* OVERLAY MÓVIL */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/70 z-20 lg:hidden"
        />
      )}

      {/* BARRA LATERAL COLAPSABLE */}
      <aside
        className={`${
          sidebarOpen ? 'w-72 translate-x-0' : 'w-0 -translate-x-full lg:w-0'
        } fixed lg:relative inset-y-0 left-0 z-30 bg-[#111116] border-r border-white/10 transition-all duration-200 flex flex-col overflow-hidden shrink-0`}
      >
        <div className="p-3.5 border-b border-white/10 flex items-center justify-between gap-2 min-w-[18rem]">
          <button
            type="button"
            onClick={() => handleNewChat()}
            className="flex-1 flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-[#dc2626] to-[#b91c1c] hover:brightness-110 text-white text-xs font-bold shadow-lg shadow-red-950/40 transition"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo chat</span>
          </button>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 hover:text-white transition"
            title="Ocultar barra lateral"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </div>

        {/* Cuadernos Temáticos */}
        <div className="p-3.5 border-b border-white/10 space-y-2 min-w-[18rem]">
          <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 px-1">
            Cuadernos temáticos
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {NOTEBOOKS.map((nb) => {
              const Icon = nb.icon;
              const isSelected = activeNotebook === nb.id;
              return (
                <button
                  key={nb.id}
                  type="button"
                  onClick={() => handleSelectNotebook(nb)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium border transition text-left ${
                    isSelected
                      ? 'bg-[#dc2626]/15 border-[#dc2626]/60 text-white'
                      : 'bg-white/[0.03] border-white/10 text-neutral-300 hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isSelected ? 'text-[#dc2626]' : 'text-neutral-400'
                    }`}
                  />
                  <span className="truncate">{nb.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Historial en localStorage */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5 min-w-[18rem]">
          <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-400 px-1 mb-1">
            Historial local
          </p>
          {chats.map((chat) => {
            const isActive = chat.id === activeChat?.id;
            return (
              <div
                key={chat.id}
                onClick={() => {
                  stopSpeaking();
                  setActiveChatId(chat.id);
                  setActiveNotebook(chat.notebook || 'General');
                  setMode(chat.mode || 'rapido');
                  setErrorState(null);
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setSidebarOpen(false);
                  }
                }}
                className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs cursor-pointer transition ${
                  isActive
                    ? 'bg-[#b91c1c]/20 border-[#dc2626]/50 text-white'
                    : 'bg-transparent border-transparent hover:bg-white/5 text-neutral-300'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MessageSquare
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isActive ? 'text-[#dc2626]' : 'text-neutral-500'
                    }`}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{chat.title}</p>
                    <p className="text-[10px] text-neutral-500 truncate">
                      {chat.notebook} • {chat.messages.length} msgs
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteChat(e, chat.id)}
                  className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/20 text-neutral-400 hover:text-red-400 transition"
                  title="Eliminar conversación"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        {/* Pie del sandbox aislado */}
        <div className="p-3 border-t border-white/10 text-[11px] text-neutral-400 bg-black/20 min-w-[18rem]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              Sandbox aislado
            </span>
            <span className="text-[10px] text-neutral-500 font-mono">localStorage</span>
          </div>
        </div>
      </aside>

      {/* ÁREA CENTRAL CONVERSACIONAL */}
      <section className="flex-1 flex flex-col min-w-0 bg-[#0b0b0e]">
        {/* BARRA SUPERIOR DE CONTROLES */}
        <header className="px-3 sm:px-5 py-2.5 bg-[#111116]/90 backdrop-blur border-b border-white/10 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-neutral-300 hover:text-white transition"
                title="Mostrar barra lateral"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            <div className="flex items-center gap-2 pr-2 border-r border-white/10">
              <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#dc2626] to-[#b91c1c] flex items-center justify-center shadow">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div className="hidden sm:block">
                <h1 className="text-xs font-bold text-white leading-none">Asistente IA</h1>
                <span className="text-[10px] text-neutral-400">{activeNotebook}</span>
              </div>
            </div>

            {/* Selector de Modo */}
            <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/10">
              {MODES.map((m) => {
                const MIcon = m.icon;
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition ${
                      active
                        ? 'bg-[#dc2626] text-white shadow'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    <MIcon className="w-3 h-3" />
                    <span className="hidden md:inline">{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Selector de Estilo */}
            <select
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              aria-label="Estilo de respuesta"
              className="px-2.5 py-1.5 rounded-xl bg-[#0b0b0e] border border-white/10 text-xs text-neutral-200 focus:outline-none focus:border-[#dc2626]"
            >
              {STYLES.map((s) => (
                <option key={s} value={s}>
                  Estilo: {s}
                </option>
              ))}
            </select>
          </div>

          {/* Controles de Audio (Auto-leer + Velocidad) y Motor IA */}
          <div className="flex items-center gap-2 flex-wrap">
            {speechSupported && (
              <div className="flex items-center gap-1.5 bg-black/40 px-2.5 py-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoSpeak;
                    setAutoSpeak(next);
                    if (!next) stopSpeaking();
                  }}
                  className={`flex items-center gap-1.5 text-[11px] font-semibold transition ${
                    autoSpeak ? 'text-red-400' : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Leer automáticamente las respuestas de la asistente"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Auto-leer:</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      autoSpeak
                        ? 'bg-[#dc2626]/20 text-red-300 border border-[#dc2626]/40'
                        : 'bg-white/5 text-neutral-400'
                    }`}
                  >
                    {autoSpeak ? 'ON' : 'OFF'}
                  </span>
                </button>

                <span className="text-white/15">|</span>

                <select
                  value={speechRate}
                  onChange={(e) => setSpeechRate(Number(e.target.value))}
                  aria-label="Velocidad de voz"
                  className="bg-transparent text-[11px] font-mono text-neutral-200 focus:outline-none cursor-pointer"
                >
                  {SPEEDS.map((sp) => (
                    <option key={sp} value={sp} className="bg-[#111116]">
                      {sp}x
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowAdapterModal(true)}
              className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-neutral-200 flex items-center gap-1.5 transition"
              title="Cambiar modelo o proveedor IA"
            >
              <Settings2 className="w-3.5 h-3.5 text-[#dc2626]" />
              <span className="hidden sm:inline truncate max-w-[140px]">
                {currentProviderMeta.provider === 'sandbox-demo'
                  ? 'Modo Demo'
                  : currentProviderMeta.model}
              </span>
            </button>
          </div>
        </header>

        {/* ZONA DE MENSAJES */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {/* PANTALLA DE BIENVENIDA DINÁMICA */}
            {(!activeChat || activeChat.messages.length === 0) && (
              <div className="py-8 sm:py-12 space-y-8">
                <div className="p-6 rounded-2xl bg-[#111116] border border-white/10 space-y-3 shadow-xl">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#dc2626]/15 border border-[#dc2626]/30 text-red-300 text-[11px] font-semibold">
                    <Sparkles className="w-3.5 h-3.5 text-[#dc2626]" />
                    <span>Asistente IA Interactiva • Cuaderno {activeNotebook}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold text-white">
                    ¡Hola! Qué gusto saludarte. ¿Qué te gustaría hacer hoy?
                  </h2>
                  <p className="text-sm text-neutral-300 leading-relaxed">
                    Puedo investigar información actualizada en la web, guiarte paso a paso con alguna tarea o código, o acompañarte a organizar ideas. También puedes hablarme usando el micrófono o escuchar mis respuestas en voz alta.
                  </p>
                </div>

                {/* 4 BOTONES DE SUGERENCIA RÁPIDOS */}
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400 px-1">
                    Sugerencias rápidas para comenzar
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {WELCOME_SUGGESTIONS.map((sug) => {
                      const SIcon = sug.icon;
                      return (
                        <button
                          key={sug.text}
                          type="button"
                          onClick={() => {
                            setMode(sug.mode);
                            setActiveNotebook(sug.notebook);
                            submitMessage(sug.text, {
                              overrideMode: sug.mode,
                              overrideNotebook: sug.notebook,
                            });
                          }}
                          className="p-4 rounded-xl bg-[#111116] hover:bg-[#181820] border border-white/10 hover:border-[#dc2626]/60 text-left flex items-start gap-3 transition group"
                        >
                          <div className="w-9 h-9 rounded-lg bg-[#dc2626]/15 border border-[#dc2626]/30 text-[#dc2626] flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                            <SIcon className="w-4 h-4" />
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-white">{sug.text}</p>
                            <p className="text-[11px] text-neutral-400 mt-0.5">
                              Modo: {MODES.find((m) => m.id === sug.mode)?.label}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* CONVERSACIÓN */}
            {activeChat?.messages.map((msg, idx) => {
              const isUser = msg.role === 'user';
              const isLastAssistant =
                !isUser && idx === activeChat.messages.length - 1;
              const isSourcesOpen = Boolean(openSourcesIds[msg.id]);

              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[84%] space-y-2.5 ${
                      isUser ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`rounded-2xl px-4 py-3.5 border ${
                        isUser
                          ? 'bg-gradient-to-br from-[#dc2626] to-[#b91c1c] border-red-400/30 text-white shadow-lg shadow-red-950/30'
                          : 'bg-[#111116] border-white/10 text-neutral-100 shadow-lg'
                      }`}
                    >
                      {!isUser && (
                        <div className="flex items-center justify-between gap-4 pb-2 mb-2 border-b border-white/10">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-red-400">
                            <Sparkles className="w-3.5 h-3.5" />
                            Asistente IA
                            {msg.usedWebSearch && (
                              <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px]">
                                Web verificada
                              </span>
                            )}
                          </span>

                          <div className="flex items-center gap-1.5">
                            {speechSupported && (
                              <button
                                type="button"
                                onClick={() => speakMessage(msg.id, msg.content)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition ${
                                  speakingMessageId === msg.id
                                    ? 'bg-[#dc2626] text-white'
                                    : 'bg-white/5 hover:bg-white/10 text-neutral-300'
                                }`}
                              >
                                {speakingMessageId === msg.id ? (
                                  <>
                                    <Square className="w-3 h-3 fill-current" />
                                    <span>Detener</span>
                                  </>
                                ) : (
                                  <>
                                    <Volume2 className="w-3 h-3" />
                                    <span>Escuchar</span>
                                  </>
                                )}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => handleCopy(msg.id, msg.content)}
                              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white transition"
                              title="Copiar respuesta"
                            >
                              {copiedId === msg.id ? (
                                <Check className="w-3 h-3 text-emerald-400" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </div>
                      )}

                      {isUser ? (
                        <div className="space-y-2.5">
                          {Array.isArray(msg.attachments) && msg.attachments.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {msg.attachments.map((att) => (
                                <div
                                  key={att.id}
                                  className="rounded-xl bg-black/30 border border-white/20 p-2 text-xs max-w-[240px]"
                                >
                                  {att.kind === 'image' && att.previewUrl ? (
                                    <img
                                      src={att.previewUrl}
                                      alt={att.name}
                                      className="max-h-36 w-auto rounded-lg object-cover mb-1.5"
                                    />
                                  ) : null}
                                  {att.kind === 'audio' && att.previewUrl ? (
                                    <audio
                                      controls
                                      src={att.previewUrl}
                                      className="h-8 max-w-[210px] mb-1"
                                    />
                                  ) : null}
                                  <div className="flex items-center gap-1.5 text-[11px] text-white/90">
                                    {att.kind === 'image' ? (
                                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                                    ) : att.kind === 'audio' ? (
                                      <FileAudio className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <FileText className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                    <span className="truncate font-medium">{att.name}</span>
                                    <span className="text-[10px] text-white/65 shrink-0">
                                      ({formatBytes(att.size)})
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          <p className="text-sm whitespace-pre-wrap leading-relaxed">
                            {msg.content}
                          </p>
                        </div>
                      ) : (
                        <FormattedMessageText text={msg.content} />
                      )}

                      {/* ACORDEÓN DE FUENTES ANALIZADAS */}
                      {!isUser && msg.sources && msg.sources.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-white/10">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSourcesIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="w-full flex items-center justify-between text-xs font-semibold text-neutral-300 hover:text-white py-1 transition"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <Globe className="w-3.5 h-3.5 text-[#dc2626]" />
                              Fuentes analizadas ({msg.sources.length})
                            </span>
                            {isSourcesOpen ? (
                              <ChevronUp className="w-4 h-4 text-neutral-400" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-neutral-400" />
                            )}
                          </button>

                          {isSourcesOpen && (
                            <ul className="mt-2 space-y-1.5">
                              {msg.sources.map((src, sIdx) => (
                                <li key={sIdx}>
                                  <a
                                    href={src.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/40 border border-white/10 hover:border-[#dc2626]/50 text-[11px] text-neutral-300 hover:text-white transition"
                                  >
                                    <span className="truncate">{src.title}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0 text-neutral-400" />
                                  </a>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>

                    {/* OPCIONES CLICABLES DE SEGUIMIENTO */}
                    {!isUser &&
                      isLastAssistant &&
                      !isResponding &&
                      msg.followUpOptions &&
                      msg.followUpOptions.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {msg.followUpOptions.map((opt, oIdx) => (
                            <button
                              key={oIdx}
                              type="button"
                              onClick={() => submitMessage(opt)}
                              className="px-3 py-1.5 rounded-full bg-[#111116] hover:bg-[#dc2626]/20 border border-white/15 hover:border-[#dc2626] text-xs text-neutral-200 hover:text-white transition"
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      )}
                  </div>
                </div>
              );
            })}

            {/* INDICADOR VISUAL DE ESTADO EN TIEMPO REAL */}
            {isResponding && (
              <div className="flex justify-start">
                <div className="px-4 py-3 rounded-2xl bg-[#111116] border border-[#dc2626]/40 flex items-center gap-3 shadow-lg">
                  <div className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#dc2626] animate-bounce" />
                    <span className="w-2 h-2 rounded-full bg-[#dc2626] animate-bounce [animation-delay:150ms]" />
                    <span className="w-2 h-2 rounded-full bg-[#dc2626] animate-bounce [animation-delay:300ms]" />
                  </div>
                  <span className="text-xs font-medium text-neutral-200">
                    {statusLabel || 'Analizando tu solicitud…'}
                  </span>
                </div>
              </div>
            )}

            {/* MANEJO AMIGABLE DE ERRORES CON REINTENTAR */}
            {errorState && (
              <div className="p-4 rounded-2xl bg-red-950/35 border border-[#dc2626]/50 text-xs text-red-200 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1">
                    <p className="font-semibold text-white">No se pudo completar la respuesta</p>
                    <p className="text-red-200/90 leading-relaxed">{errorState.message}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {lastFailedTurn && (
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="px-3 py-1.5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] text-white font-semibold flex items-center gap-1.5 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reintentar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAdapterModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white font-semibold transition"
                  >
                    Configurar Motor IA
                  </button>
                  {(errorState.code === 'MISSING_API_KEY' ||
                    errorState.code === 'INVALID_API_KEY') && (
                    <button
                      type="button"
                      onClick={handleActivateDemoFallback}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 font-semibold transition"
                    >
                      Activar Modo Demo Sandbox
                    </button>
                  )}
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* BARRA DE ENTRADA INFERIOR */}
        <footer
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer?.files?.length) {
              handleFilesSelected(e.dataTransfer.files);
            }
          }}
          className={`p-3 sm:p-4 bg-[#111116]/95 border-t transition ${
            isDragging ? 'border-[#dc2626] bg-[#dc2626]/10' : 'border-white/10'
          }`}
        >
          <div className="max-w-3xl mx-auto space-y-2">
            {micNotice && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                <span className="flex items-center gap-2">
                  <MicOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>{micNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setMicNotice('')}
                  className="p-0.5 rounded hover:bg-white/10 text-amber-300"
                  aria-label="Cerrar aviso"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* PREVISUALIZACIÓN DE ADJUNTOS ANTES DE ENVIAR */}
            {pendingAttachments.length > 0 && (
              <div className="flex flex-wrap gap-2 p-2 rounded-xl bg-black/40 border border-white/10">
                {pendingAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#181820] border border-white/15 text-xs text-neutral-200 max-w-[230px]"
                  >
                    {att.kind === 'image' && att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="w-8 h-8 rounded object-cover shrink-0 border border-white/10"
                      />
                    ) : att.kind === 'audio' ? (
                      <FileAudio className="w-4 h-4 text-amber-400 shrink-0" />
                    ) : (
                      <FileText className="w-4 h-4 text-red-400 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-semibold text-white">
                        {att.name}
                      </p>
                      <p className="text-[10px] text-neutral-400">
                        {formatBytes(att.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePendingAttachment(att.id)}
                      className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-red-400 shrink-0"
                      title="Quitar archivo"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,audio/*,.pdf,.txt,.md,.csv,.json,.js,.ts,.jsx,.tsx,.py,.html,.css,.sql,.xml,.yaml,.yml,.log,.doc,.docx,.xls,.xlsx"
              onChange={(e) => handleFilesSelected(e.target.files)}
              className="hidden"
            />

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitMessage(input);
              }}
              className="flex items-end gap-2 bg-[#0b0b0e] border border-white/15 focus-within:border-[#dc2626] rounded-2xl p-2 transition"
            >
              {/* Botón Adjuntar (Imágenes, Audios, Documentos) */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isResponding || pendingAttachments.length >= MAX_ATTACHMENTS}
                title="Adjuntar imagen, audio o documento (PDF, TXT, CSV, código)"
                className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 text-neutral-300 hover:text-white transition shrink-0"
              >
                <Paperclip className="w-4 h-4" />
              </button>

              {/* Botón Micrófono (STT) */}
              <button
                type="button"
                onClick={toggleListening}
                disabled={isResponding}
                title={
                  !sttSupported
                    ? 'Tu navegador no soporta dictado por voz'
                    : isListening
                    ? 'Detener dictado'
                    : 'Dictar pregunta por voz'
                }
                className={`p-2.5 rounded-xl transition shrink-0 ${
                  isListening
                    ? 'bg-[#dc2626] text-white animate-pulse'
                    : sttSupported
                    ? 'bg-white/5 hover:bg-white/10 text-neutral-300 hover:text-white'
                    : 'bg-white/5 text-neutral-600 cursor-not-allowed'
                }`}
              >
                {isListening ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>

              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitMessage(input);
                  }
                }}
                placeholder={
                  isListening
                    ? 'Escuchando en español… habla ahora'
                    : 'Escribe, dicta o adjunta imagen, audio o documento…'
                }
                className="flex-1 bg-transparent text-sm text-white placeholder-neutral-500 px-2 py-2 resize-none max-h-36 focus:outline-none"
              />

              {speakingMessageId && (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-red-400 transition shrink-0"
                  title="Detener lectura de voz"
                >
                  <Square className="w-4 h-4 fill-current" />
                </button>
              )}

              <button
                type="submit"
                disabled={(!input.trim() && pendingAttachments.length === 0) || isResponding}
                className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#dc2626] to-[#b91c1c] hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 transition shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Enviar</span>
              </button>
            </form>

            <div className="flex items-center justify-between text-[10px] text-neutral-500 px-1">
              <span>
                {isListening
                  ? '🎙️ Micrófono activo (español)'
                  : 'Adjunta o arrastra imágenes, audios o documentos (máx. 6 MB)'}
              </span>
              <span>Shift + Enter para nueva línea</span>
            </div>
          </div>
        </footer>
      </section>

      {/* MODAL: CONFIGURACIÓN DEL ADAPTADOR DE MODELOS IA */}
      {showAdapterModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#111116] border border-white/15 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Settings2 className="w-5 h-5 text-[#dc2626]" />
                <h3 className="text-base font-bold text-white">
                  Adaptador de Motor IA (Desacoplado)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAdapterModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs text-neutral-400">
                Cambia fácilmente entre capas gratuitas, modelos con búsqueda web en vivo o el modo demostración local:
              </p>
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {AI_PROVIDERS.map((prov) => {
                  const selected = adapterConfig.providerId === prov.id;
                  return (
                    <button
                      key={prov.id}
                      type="button"
                      onClick={() => {
                        const updated = { ...adapterConfig, providerId: prov.id };
                        setAdapterConfig(updated);
                        saveAdapterConfig(updated);
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition ${
                        selected
                          ? 'bg-[#dc2626]/15 border-[#dc2626] text-white'
                          : 'bg-black/30 border-white/10 text-neutral-300 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold">{prov.label}</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-white/10 text-neutral-200">
                          {prov.tier}
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-400 mt-1">{prov.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {adapterConfig.providerId !== 'sandbox-demo' && (
              <div className="space-y-3 pt-2 border-t border-white/10">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-300 mb-1">
                    API Key de prueba (opcional, se guarda solo en tu navegador)
                  </label>
                  <input
                    type="password"
                    value={adapterConfig.customApiKey}
                    onChange={(e) => {
                      const updated = { ...adapterConfig, customApiKey: e.target.value };
                      setAdapterConfig(updated);
                      saveAdapterConfig(updated);
                    }}
                    placeholder="Deja vacío para usar la clave configurada en el servidor"
                    className="w-full px-3 py-2 rounded-xl bg-[#0b0b0e] border border-white/15 text-xs text-white focus:outline-none focus:border-[#dc2626] font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-300 mb-1">
                    Modelo personalizado (opcional)
                  </label>
                  <input
                    type="text"
                    value={adapterConfig.customModel}
                    onChange={(e) => {
                      const updated = { ...adapterConfig, customModel: e.target.value };
                      setAdapterConfig(updated);
                      saveAdapterConfig(updated);
                    }}
                    placeholder={`Por defecto: ${currentProviderMeta.model}`}
                    className="w-full px-3 py-2 rounded-xl bg-[#0b0b0e] border border-white/15 text-xs text-white focus:outline-none focus:border-[#dc2626] font-mono"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setShowAdapterModal(false)}
                className="px-4 py-2 rounded-xl bg-[#dc2626] hover:bg-[#b91c1c] text-white text-xs font-bold transition"
              >
                Listo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
