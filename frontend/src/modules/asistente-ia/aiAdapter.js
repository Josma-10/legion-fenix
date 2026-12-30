/**
 * Adaptador IA completamente desacoplado para el módulo sandbox Asistente IA.
 * No comparte estado ni servicios con Hinchada, Categorías, Tarifas o Auth.
 */

export const AI_PROVIDERS = [
  {
    id: 'gemini',
    label: 'Google Gemini 2.5 Flash (Gratis + Web)',
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    supportsWebSearch: true,
    tier: 'Gratis / Free Tier',
    description: 'Conectado a Google Search Grounding en tiempo real.',
  },
  {
    id: 'gemini-pro',
    label: 'Google Gemini 2.5 Pro (Avanzado + Web)',
    provider: 'gemini',
    model: 'gemini-2.5-pro',
    supportsWebSearch: true,
    tier: 'Potente / Pago',
    description: 'Mayor capacidad de análisis técnico y búsqueda web.',
  },
  {
    id: 'groq',
    label: 'Groq Llama 3.3 70B (Ultra Rápido)',
    provider: 'groq',
    model: 'llama-3.3-70b-versatile',
    supportsWebSearch: false,
    tier: 'Gratis / Free Tier',
    description: 'Respuestas de baja latencia vía API compatible OpenAI.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (Multi-Modelo)',
    provider: 'openrouter',
    model: 'google/gemini-2.0-flash-exp:free',
    supportsWebSearch: false,
    tier: 'Flexible',
    description: 'Acceso unificado a modelos gratuitos y de pago.',
  },
  {
    id: 'sandbox-demo',
    label: 'Modo Simulación Sandbox (Sin API Key)',
    provider: 'sandbox-demo',
    model: 'local-interactive-demo',
    supportsWebSearch: true,
    tier: 'Local Offline',
    description: 'Simula conversación proactiva, fuentes y audio sin gastar cuota.',
  },
];

const DEFAULT_ADAPTER_CONFIG = {
  providerId: 'gemini',
  customApiKey: '',
  customModel: '',
};

export function loadAdapterConfig() {
  if (typeof window === 'undefined') return DEFAULT_ADAPTER_CONFIG;
  try {
    const raw = localStorage.getItem('fenix_ai_sandbox_adapter_v1');
    if (!raw) return DEFAULT_ADAPTER_CONFIG;
    return { ...DEFAULT_ADAPTER_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_ADAPTER_CONFIG;
  }
}

export function saveAdapterConfig(cfg) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('fenix_ai_sandbox_adapter_v1', JSON.stringify(cfg));
  } catch {
    // Ignorar fallo de cuota en localStorage
  }
}

export function needsWebGrounding(text = '', mode = 'rapido') {
  if (mode === 'web') return true;
  return /(hoy|actual|actualidad|noticia|precio|tasa|dolar|dólar|bcv|clima|tiempo|resultado|partido|reciente|2025|2026|buscar|investiga|web|internet|documentaci[oó]n|versi[oó]n)/i.test(
    String(text || '')
  );
}

function buildLocalDemoResponse({
  lastMessage,
  attachments = [],
  mode,
  style,
  notebook,
}) {
  const clean = String(lastMessage || '').trim();
  const lower = clean.toLowerCase();

  if (attachments.length > 0) {
    const resumenAdjuntos = attachments
      .map((a) => `**${a.name}** (${a.kind}, ${Math.max(1, Math.round((a.size || 0) / 1024))} KB)`)
      .join(', ');

    const textPreview = attachments.find((a) => a.textContent)?.textContent;
    const extraPreview = textPreview
      ? `\n\nExtracto leído del documento:\n\`${textPreview.slice(0, 220).replace(/\s+/g, ' ')}...\``
      : '';

    return {
      reply: `He recibido tus archivos adjuntos: ${resumenAdjuntos}.${extraPreview}\n\nEn el **Modo Simulación Sandbox** ya se valida la carga, previsualización y envío multimodal. Para que un modelo de IA analice en profundidad el contenido visual de la imagen, transcriba el audio o resuma el PDF completo, configura una API Key gratuita de **Google Gemini 2.5 Flash** en el botón **Motor IA**.\n\n¿Qué te gustaría hacer con ${attachments.length === 1 ? 'este archivo' : 'estos archivos'}?`,
      followUpOptions: [
        'Resumir los puntos clave del archivo',
        'Explicarlo paso a paso',
        'Configurar Gemini para análisis real',
      ],
      sources: [],
      usedWebSearch: false,
      provider: 'sandbox-demo',
      model: 'local-interactive-demo',
    };
  }

  // Saludo o entrada muy ambigua -> pedir aclaración amable
  if (
    clean.length < 14 ||
    /^(hola|buenas|hey|saludos|que tal|qué tal|ayuda|ok|si|sí)\b/i.test(lower)
  ) {
    return {
      reply: `¡Hola! Estoy lista para ayudarte en el cuaderno **${notebook}**. Cuéntame con un poco más de detalle qué necesitas hacer hoy para darte una respuesta útil desde el primer intento.`,
      followUpOptions: [
        'Buscar un dato o noticia actualizada en la web',
        'Resolver una duda técnica paso a paso',
        'Generar ideas estructuradas sobre un tema',
      ],
      sources: [],
      usedWebSearch: false,
      provider: 'sandbox-demo',
      model: 'local-interactive-demo',
    };
  }

  if (mode === 'web' || needsWebGrounding(clean, mode)) {
    return {
      reply: `He revisado tu consulta sobre **"${clean}"** en modo **Investigación Web** (estilo **${style}**).\n\nEn este entorno de demostración offline puedes validar cómo se comporta la lectura por voz, las transiciones de estado en vivo y el acordeón desplegable de **Fuentes analizadas** debajo de este mensaje. Para recibir datos reales de internet en tiempo real, configura una clave gratuita de Google Gemini en el botón **Motor IA**.\n\n¿Quieres que profundice en este punto, lo convierta en un resumen breve o probemos otra consulta?`,
      followUpOptions: [
        'Resumirlo en 3 puntos clave',
        'Convertirlo en una lista de pasos',
        'Configurar Gemini para búsqueda web real',
      ],
      sources: [
        {
          title: 'Google AI Studio — Gemini API & Search Grounding (Capa Gratuita)',
          url: 'https://aistudio.google.com/',
        },
        {
          title: 'Documentación de Grounding con Google Search',
          url: 'https://ai.google.dev/gemini-api/docs/google-search',
        },
      ],
      usedWebSearch: true,
      provider: 'sandbox-demo',
      model: 'local-interactive-demo',
    };
  }

  if (mode === 'pasos') {
    return {
      reply: `Perfecto, organicemos **"${clean}"** paso a paso (estilo **${style}**):\n\n1. Define el objetivo concreto y el resultado que esperas obtener al terminar.\n2. Divide el problema en bloques pequeños para validar cada avance sin bloquear el resto.\n3. Revisa el primer bloque funcionando antes de pasar a optimizaciones o detalles visuales.\n\n¿Ya tienes claro el primer paso o quieres que desarrollemos uno en específico con un ejemplo práctico?`,
      followUpOptions: [
        'Dame un ejemplo concreto del paso 1',
        'Hazlo más técnico con detalles',
        'Resúmelo para escucharlo en audio',
      ],
      sources: [],
      usedWebSearch: false,
      provider: 'sandbox-demo',
      model: 'local-interactive-demo',
    };
  }

  return {
    reply: `Entendido, trabajemos sobre **"${clean}"** dentro de **${notebook}** con enfoque **${style}**.\n\nEstoy operando en el **Modo Simulación Sandbox** para que pruebes el historial local, los modos, el dictado por micrófono y la lectura en voz alta sin consumir cuota externa. Cuando conectes una clave gratuita en **Motor IA**, responderé con el modelo real seleccionado.\n\n¿Quieres que profundice en algún punto, lo resuma o lo convierta en una lista de pasos?`,
    followUpOptions: [
      'Profundizar en este tema',
      'Convertirlo en una lista de pasos',
      'Cambiar a investigación web',
    ],
    sources: [],
    usedWebSearch: false,
    provider: 'sandbox-demo',
    model: 'local-interactive-demo',
  };
}

function getCandidateEndpoints() {
  const endpoints = ['/api/asistente-ia/chat'];
  const publicApi = process.env.NEXT_PUBLIC_API_URL;
  if (publicApi && typeof publicApi === 'string') {
    const cleanBase = publicApi.replace(/\/+$/, '');
    endpoints.push(`${cleanBase}/asistente-ia/chat`);
  }
  return endpoints;
}

/**
 * Envía el historial conversacional al proveedor configurado manteniendo el estado visual actualizado.
 */
export async function sendAssistantMessage({
  messages,
  mode = 'rapido',
  style = 'Directa',
  notebook = 'General',
  adapterConfig,
  onStatusChange,
}) {
  const cfg = adapterConfig || loadAdapterConfig();
  const selectedMeta =
    AI_PROVIDERS.find((p) => p.id === cfg.providerId) || AI_PROVIDERS[0];

  const lastUserTurn = [...messages].reverse().find((m) => m.role === 'user');
  const lastUserMsg = lastUserTurn?.content || '';
  const lastAttachments = Array.isArray(lastUserTurn?.attachments) ? lastUserTurn.attachments : [];
  const willSearchWeb =
    selectedMeta.supportsWebSearch && needsWebGrounding(lastUserMsg, mode);

  onStatusChange?.(
    lastAttachments.length > 0
      ? 'Procesando archivos adjuntos y solicitud…'
      : 'Analizando tu solicitud…'
  );

  if (selectedMeta.provider === 'sandbox-demo') {
    await new Promise((r) => setTimeout(r, 450));
    if (willSearchWeb) {
      onStatusChange?.('Consultando fuentes en la web…');
      await new Promise((r) => setTimeout(r, 550));
    }
    onStatusChange?.('Redactando respuesta…');
    await new Promise((r) => setTimeout(r, 400));
    return buildLocalDemoResponse({
      lastMessage: lastUserMsg,
      attachments: lastAttachments,
      mode,
      style,
      notebook,
    });
  }

  let statusTimer1 = null;
  let statusTimer2 = null;

  if (willSearchWeb) {
    statusTimer1 = setTimeout(() => {
      onStatusChange?.('Consultando fuentes en la web…');
    }, 650);
    statusTimer2 = setTimeout(() => {
      onStatusChange?.('Redactando respuesta…');
    }, 1900);
  } else {
    statusTimer1 = setTimeout(() => {
      onStatusChange?.('Redactando respuesta…');
    }, 750);
  }

  try {
    const payload = {
      messages: messages.map((m, idx) => ({
        role: m.role,
        content: m.content,
        // Enviar binarios pesados solo si existen adjuntos; en mensajes anteriores mantener texto/metadatos para ahorrar ancho de banda
        attachments: Array.isArray(m.attachments)
          ? m.attachments.map((a) => ({
              name: a.name,
              kind: a.kind,
              mimeType: a.mimeType,
              size: a.size,
              base64Data: idx >= messages.length - 4 ? a.base64Data || '' : '',
              textContent: a.textContent || '',
            }))
          : [],
      })),
      mode,
      style,
      notebook,
      provider: selectedMeta.provider,
      model: cfg.customModel?.trim() || selectedMeta.model,
      customApiKey: cfg.customApiKey?.trim() || '',
      enableWebSearch: willSearchWeb,
    };

    const endpoints = getCandidateEndpoints();
    let lastError = null;

    for (let i = 0; i < endpoints.length; i++) {
      const url = endpoints[i];
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success) {
          return data;
        }

        // Si es 404 en el endpoint local (ej. export estático), intentar el siguiente endpoint
        if (res.status === 404 && i < endpoints.length - 1) {
          continue;
        }

        const err = new Error(
          data?.error || `No se pudo completar la respuesta (HTTP ${res.status}).`
        );
        err.code = data?.code || 'AI_ERROR';
        err.status = res.status;
        lastError = err;

        // Si falla la clave en el servidor local, no hace falta ocultar el mensaje; pero si falta la clave aquí y hay otro endpoint, probar fallback solo si es 503
        if (res.status === 503 && i < endpoints.length - 1) {
          continue;
        }
        break;
      } catch (networkErr) {
        lastError = new Error(
          networkErr?.message || 'Error de conexión con el servicio de IA.'
        );
        lastError.code = 'NETWORK_ERROR';
      }
    }

    throw lastError || new Error('No fue posible obtener respuesta del Asistente IA.');
  } finally {
    if (statusTimer1) clearTimeout(statusTimer1);
    if (statusTimer2) clearTimeout(statusTimer2);
  }
}
