const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');
const { GoogleGenAI } = require('@google/genai');

/**
 * System Prompt base para darle personalidad conversacional, proactiva y clara.
 */
const BASE_SYSTEM_PROMPT = `Eres una asistente de IA conversacional, proactiva y clara, que habla siempre en español.
Tu objetivo no es solo responder, sino acompañar e interactuar con el usuario:
1. Si el usuario solo saluda o no especifica bien qué necesita, pregúntale qué desea hacer hoy y ofrécele 3 opciones breves.
2. Cuando respondas una pregunta compleja o técnica, sé directa y ordenada, y al final haz una pregunta corta de seguimiento para saber si desea profundizar, ver un ejemplo o pasar al siguiente paso.
3. Si la consulta requiere información actualizada o verificable, utiliza la búsqueda web, cruza distintas fuentes y menciona brevemente de dónde proviene el dato.
4. Mantén un tono natural, cercano y profesional; evita sonar robótica o repetir frases de relleno.
5. Como tus respuestas también pueden escucharse en voz alta, evita abusar de símbolos innecesarios o tablas gigantes cuando una explicación fluida sea más cómoda de leer y oír.`;

const MODE_INSTRUCTIONS = {
  rapido: 'MODO ACTIVO: Chat rápido. Responde con agilidad, claridad y calidez en párrafos cortos.',
  pasos: 'MODO ACTIVO: Tarea / Paso a paso. Organiza la solución en pasos numerados claros y accionables, verificando si el usuario completó o entendió el primero.',
  web: 'MODO ACTIVO: Investigación Web. Prioriza datos actuales, contraste de fuentes verificables y resume con precisión citando de dónde viene la información.',
};

const STYLE_INSTRUCTIONS = {
  Directa: 'ESTILO DE RESPUESTA: Directa. Ve al grano desde la primera oración, sin rodeos.',
  Detallada: 'ESTILO DE RESPUESTA: Detallada. Explica contexto, matices, pros y contras de forma bien estructurada.',
  Didáctica: 'ESTILO DE RESPUESTA: Didáctica. Usa ejemplos cotidianos y explicaciones fáciles de seguir para cualquier nivel.',
  Técnica: 'ESTILO DE RESPUESTA: Técnica. Incluye precisión conceptual, buenas prácticas y ejemplos concretos de código cuando aplique.',
};

function resolveServerApiKey(provider = 'gemini', customKey = '') {
  if (customKey && String(customKey).trim()) {
    return String(customKey).trim();
  }
  const envVar =
    provider === 'groq'
      ? 'GROQ_API_KEY'
      : provider === 'openrouter'
      ? 'OPENROUTER_API_KEY'
      : 'GEMINI_API_KEY';

  if (process.env[envVar] && process.env[envVar].trim()) {
    return process.env[envVar].trim();
  }

  const envPath = path.join(__dirname, '..', '..', '..', '.env');
  try {
    if (fs.existsSync(envPath)) {
      const parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
      if (parsed[envVar] && parsed[envVar].trim()) {
        return parsed[envVar].trim();
      }
    }
  } catch {
    // Ignorar error de lectura de .env
  }
  return '';
}

function buildFullSystemInstruction({ mode = 'rapido', style = 'Directa', notebook = 'General' }) {
  const modeRule = MODE_INSTRUCTIONS[mode] || MODE_INSTRUCTIONS.rapido;
  const styleRule = STYLE_INSTRUCTIONS[style] || STYLE_INSTRUCTIONS.Directa;
  const today = new Date().toLocaleDateString('es-VE', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return `${BASE_SYSTEM_PROMPT}

CONTEXTO DE SESIÓN:
- Fecha actual: ${today}.
- Cuaderno temático actual: ${notebook}.
- ${modeRule}
- ${styleRule}

FORMATO DE OPCIONES INTERACTIVAS DE SEGUIMIENTO:
Al final de tu respuesta, cuando tenga sentido continuar la conversación, incluye exactamente este bloque al final (fuera del texto principal) con 2 o 3 opciones cortas y clicables para el usuario:
---OPCIONES---
- Primera sugerencia corta
- Segunda sugerencia corta
- Tercera sugerencia corta`;
}

function parseAssistantOutput(rawText = '') {
  const text = String(rawText || '').trim();
  const markerRegex = /\n*---OPCIONES---\s*\n([\s\S]*)$/i;
  const match = text.match(markerRegex);

  if (!match) {
    return {
      reply: text,
      followUpOptions: [],
    };
  }

  const cleanReply = text.slice(0, match.index).trim();
  const rawOptions = match[1]
    .split('\n')
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((line) => line.length > 2 && line.length <= 90)
    .slice(0, 3);

  return {
    reply: cleanReply,
    followUpOptions: rawOptions,
  };
}

function extractGroundingSources(response) {
  const metadata = response?.candidates?.[0]?.groundingMetadata;
  const chunks = Array.isArray(metadata?.groundingChunks) ? metadata.groundingChunks : [];
  const seen = new Set();
  const sources = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({
      title: title || uri,
      url: uri,
    });
  }

  return {
    sources,
    searchQueries: Array.isArray(metadata?.webSearchQueries) ? metadata.webSearchQueries : [],
  };
}

function shouldUseWebSearch(message = '', mode = 'rapido') {
  if (mode === 'web') return true;
  const lower = String(message || '').toLowerCase();
  return /(hoy|actual|actualidad|noticia|precio|tasa|dolar|dólar|bcv|clima|tiempo|resultado|partido|reciente|2025|2026|buscar|investiga|web|internet|documentaci[oó]n|versi[oó]n)/.test(
    lower
  );
}

function buildGeminiParts(message) {
  const parts = [];
  let text = String(message.content || '').trim();
  const attachments = Array.isArray(message.attachments) ? message.attachments : [];

  for (const att of attachments) {
    const mime = String(att.mimeType || '').toLowerCase();
    const isBinaryMultimodal =
      mime.startsWith('image/') ||
      mime.startsWith('audio/') ||
      mime === 'application/pdf';

    if (att.base64Data && isBinaryMultimodal) {
      parts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.base64Data,
        },
      });
    } else if (att.textContent) {
      text += `\n\n[Documento adjunto: ${att.name}]\n${att.textContent}`;
    } else {
      text += `\n\n[Archivo adjunto: ${att.name} (${att.mimeType || 'archivo'})]`;
    }
  }

  parts.push({ text: text || 'Analiza los archivos adjuntos.' });
  return parts;
}

/**
 * Ejecuta una conversación usando Google Gemini (@google/genai) con Web Grounding opcional.
 */
async function chatWithGemini({ messages, mode, style, notebook, model, apiKey, enableWebSearch }) {
  const resolvedKey = resolveServerApiKey('gemini', apiKey);
  if (!resolvedKey) {
    const err = new Error('Falta configurar una API Key de Gemini para el Asistente IA.');
    err.statusCode = 503;
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const ai = new GoogleGenAI({ apiKey: resolvedKey });
  const targetModel = (model || process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const systemInstruction = buildFullSystemInstruction({ mode, style, notebook });

  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: buildGeminiParts(m),
  }));

  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const useSearch = enableWebSearch ?? shouldUseWebSearch(lastUserMsg, mode);

  const config = {
    systemInstruction,
    temperature: mode === 'web' ? 0.35 : 0.7,
  };

  if (useSearch) {
    config.tools = [{ googleSearch: {} }];
  }

  try {
    const response = await ai.models.generateContent({
      model: targetModel,
      contents,
      config,
    });

    const parsed = parseAssistantOutput(response?.text || '');
    const grounding = extractGroundingSources(response);

    return {
      reply: parsed.reply || 'No pude generar una respuesta en este momento. ¿Intentamos reformular la pregunta?',
      followUpOptions: parsed.followUpOptions,
      sources: grounding.sources,
      searchQueries: grounding.searchQueries,
      usedWebSearch: useSearch && grounding.sources.length > 0,
      provider: 'gemini',
      model: targetModel,
    };
  } catch (err) {
    const msg = String(err?.message || '');
    if (/API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
      const authErr = new Error(
        'La clave API de Gemini configurada fue rechazada o no es válida. Configura una clave válida en ⚙️ Motor IA o en backend/.env.'
      );
      authErr.statusCode = 400;
      authErr.code = 'INVALID_API_KEY';
      throw authErr;
    }
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      const quotaErr = new Error(
        'Se alcanzó temporalmente el límite de la capa gratuita de Gemini. Espera unos segundos o cambia de modelo/proveedor en ⚙️ Motor IA.'
      );
      quotaErr.statusCode = 429;
      quotaErr.code = 'RATE_LIMIT';
      throw quotaErr;
    }
    throw err;
  }
}

/**
 * Ejecuta una conversación usando proveedores compatibles con OpenAI (Groq, OpenRouter, etc.).
 */
async function chatWithOpenAICompatible({ provider, messages, mode, style, notebook, model, apiKey }) {
  const endpoint =
    provider === 'groq'
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : 'https://openrouter.ai/api/v1/chat/completions';

  const resolvedKey = resolveServerApiKey(provider, apiKey);
  if (!resolvedKey) {
    const err = new Error(`Falta configurar la API Key para ${provider.toUpperCase()} en ⚙️ Motor IA.`);
    err.statusCode = 400;
    err.code = 'MISSING_API_KEY';
    throw err;
  }

  const defaultModel =
    provider === 'groq' ? 'llama-3.3-70b-versatile' : 'google/gemini-2.0-flash-exp:free';
  const systemInstruction = buildFullSystemInstruction({ mode, style, notebook });

  const payload = {
    model: model || defaultModel,
    temperature: 0.7,
    messages: [
      { role: 'system', content: systemInstruction },
      ...messages.map((m) => {
        let content = String(m.content || '');
        const attachments = Array.isArray(m.attachments) ? m.attachments : [];
        for (const att of attachments) {
          if (att.textContent) {
            content += `\n\n[Documento adjunto: ${att.name}]\n${att.textContent}`;
          } else {
            content += `\n\n[Adjunto: ${att.name} (${att.mimeType})]`;
          }
        }
        return {
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: content || 'Analiza el archivo adjunto.',
        };
      }),
    ],
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${resolvedKey}`,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `Error HTTP ${res.status} al consultar ${provider}.`;
    const err = new Error(errMsg);
    err.statusCode = res.status;
    throw err;
  }

  const rawText = data?.choices?.[0]?.message?.content || '';
  const parsed = parseAssistantOutput(rawText);

  return {
    reply: parsed.reply,
    followUpOptions: parsed.followUpOptions,
    sources: [],
    searchQueries: [],
    usedWebSearch: false,
    provider,
    model: payload.model,
  };
}

module.exports = {
  BASE_SYSTEM_PROMPT,
  chatWithGemini,
  chatWithOpenAICompatible,
  parseAssistantOutput,
  shouldUseWebSearch,
};
