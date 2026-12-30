import fs from 'fs';
import path from 'path';

const BASE_SYSTEM_PROMPT = `Eres una asistente de IA conversacional, proactiva y clara, que habla siempre en español.
Tu objetivo no es solo responder, sino acompañar e interactuar con el usuario:
1. Si el usuario solo saluda o no especifica bien qué necesita, pregúntale qué desea hacer hoy y ofrécele 3 opciones breves.
2. Cuando respondas una pregunta compleja o técnica, sé directa y ordenada, y al final haz una pregunta corta de seguimiento para saber si desea profundizar, ver un ejemplo o pasar al siguiente paso.
3. Si la consulta requiere información actualizada o verificable, utiliza la búsqueda web, cruza distintas fuentes y menciona brevemente de dónde proviene el dato.
4. Mantén un tono natural, cercano y profesional; evita sonar robótica o repetir frases de relleno.
5. Como tus respuestas también pueden escucharse en voz alta, evita abusar de símbolos innecesarios o tablas gigantes cuando una explicación fluida sea más cómoda de leer y oír.`;

const MODE_INSTRUCTIONS = {
  rapido: 'MODO ACTIVO: Chat rápido. Responde con agilidad, claridad y calidez en párrafos cortos.',
  pasos: 'MODO ACTIVO: Tarea / Paso a paso. Organiza la solución en pasos numerados claros y accionables.',
  web: 'MODO ACTIVO: Investigación Web. Prioriza datos actuales, contraste de fuentes verificables y cita de dónde proviene el dato.',
};

const STYLE_INSTRUCTIONS = {
  Directa: 'ESTILO DE RESPUESTA: Directa. Ve al grano desde la primera oración.',
  Detallada: 'ESTILO DE RESPUESTA: Detallada. Explica contexto, matices, ventajas y pasos con profundidad.',
  Didáctica: 'ESTILO DE RESPUESTA: Didáctica. Usa ejemplos sencillos y fáciles de entender.',
  Técnica: 'ESTILO DE RESPUESTA: Técnica. Incluye precisión conceptual, buenas prácticas y ejemplos de código.',
};

function resolveKeyFromEnvOrBackend(envName, customKey = '') {
  if (customKey && String(customKey).trim()) return String(customKey).trim();
  if (process.env[envName] && process.env[envName].trim()) return process.env[envName].trim();

  // Fallback seguro en desarrollo local si la clave está en backend/.env
  try {
    const backendEnv = path.resolve(process.cwd(), '..', 'backend', '.env');
    if (fs.existsSync(backendEnv)) {
      const content = fs.readFileSync(backendEnv, 'utf8');
      const regex = new RegExp(`^${envName}=(.*)$`, 'm');
      const match = content.match(regex);
      if (match && match[1]) {
        return match[1].trim().replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    // Ignorar en entornos serverless sin acceso al repo hermano
  }
  return '';
}

function buildSystemPrompt({ mode = 'rapido', style = 'Directa', notebook = 'General' }) {
  const today = new Date().toLocaleDateString('es-VE', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  return `${BASE_SYSTEM_PROMPT}

CONTEXTO DE SESIÓN:
- Fecha actual: ${today}.
- Cuaderno temático: ${notebook}.
- ${MODE_INSTRUCTIONS[mode] || MODE_INSTRUCTIONS.rapido}
- ${STYLE_INSTRUCTIONS[style] || STYLE_INSTRUCTIONS.Directa}

Al finalizar tu respuesta, cuando tenga sentido continuar la conversación, incluye exactamente este bloque al final con 2 o 3 sugerencias clicables cortas:
---OPCIONES---
- Opción 1
- Opción 2
- Opción 3`;
}

function parseAssistantOutput(rawText = '') {
  const text = String(rawText || '').trim();
  const markerRegex = /\n*---OPCIONES---\s*\n([\s\S]*)$/i;
  const match = text.match(markerRegex);
  if (!match) return { reply: text, followUpOptions: [] };

  const cleanReply = text.slice(0, match.index).trim();
  const followUpOptions = match[1]
    .split('\n')
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((line) => line.length > 2 && line.length <= 90)
    .slice(0, 3);

  return { reply: cleanReply, followUpOptions };
}

function shouldUseWebSearch(message = '', mode = 'rapido') {
  if (mode === 'web') return true;
  return /(hoy|actual|actualidad|noticia|precio|tasa|dolar|dólar|bcv|clima|tiempo|resultado|partido|reciente|2025|2026|buscar|investiga|web|internet|documentaci[oó]n|versi[oó]n)/i.test(
    String(message || '')
  );
}

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '12mb',
    },
  },
};

function sanitizeAttachments(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .slice(0, 4)
    .filter((a) => a && typeof a.name === 'string')
    .map((a) => ({
      name: String(a.name).slice(0, 120),
      kind: String(a.kind || 'document'),
      mimeType: String(a.mimeType || 'application/octet-stream').slice(0, 100),
      size: Number(a.size) || 0,
      base64Data:
        typeof a.base64Data === 'string' && a.base64Data.length <= 8500000
          ? a.base64Data
          : '',
      textContent:
        typeof a.textContent === 'string' ? a.textContent.slice(0, 25000) : '',
    }));
}

function buildRestGeminiParts(message) {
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
        inline_data: {
          mime_type: att.mimeType,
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Método no permitido' });
  }

  try {
    const {
      messages = [],
      mode = 'rapido',
      style = 'Directa',
      notebook = 'General',
      provider = 'gemini',
      model = '',
      customApiKey = '',
      enableWebSearch,
    } = req.body || {};

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ success: false, error: 'Debes enviar al menos un mensaje.' });
    }

    const sanitizedMessages = messages
      .slice(-20)
      .map((m) => ({
        role: m?.role === 'assistant' ? 'assistant' : 'user',
        content: typeof m?.content === 'string' ? m.content.slice(0, 6000) : '',
        attachments: sanitizeAttachments(m?.attachments),
      }))
      .filter((m) => m.content.trim().length > 0 || m.attachments.length > 0);

    if (sanitizedMessages.length === 0) {
      return res.status(400).json({ success: false, error: 'El mensaje o adjunto no puede estar vacío.' });
    }

    const systemInstruction = buildSystemPrompt({ mode, style, notebook });

    if (provider === 'groq' || provider === 'openrouter') {
      const endpoint =
        provider === 'groq'
          ? 'https://api.groq.com/openai/v1/chat/completions'
          : 'https://openrouter.ai/api/v1/chat/completions';
      const envKey = provider === 'groq' ? 'GROQ_API_KEY' : 'OPENROUTER_API_KEY';
      const apiKey = resolveKeyFromEnvOrBackend(envKey, customApiKey);

      if (!apiKey) {
        return res.status(400).json({
          success: false,
          code: 'MISSING_API_KEY',
          error: `Falta configurar tu API Key gratuita de ${provider.toUpperCase()} en ⚙️ Motor IA.`,
        });
      }

      const targetModel =
        model || (provider === 'groq' ? 'llama-3.3-70b-versatile' : 'google/gemini-2.0-flash-exp:free');

      const upstream = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: targetModel,
          temperature: 0.7,
          messages: [
            { role: 'system', content: systemInstruction },
            ...sanitizedMessages.map((m) => {
              let content = m.content;
              for (const att of m.attachments) {
                if (att.textContent) {
                  content += `\n\n[Documento adjunto: ${att.name}]\n${att.textContent}`;
                } else {
                  content += `\n\n[Adjunto: ${att.name} (${att.mimeType})]`;
                }
              }
              return { role: m.role, content: content || 'Analiza el adjunto.' };
            }),
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });

      const data = await upstream.json().catch(() => ({}));
      if (!upstream.ok) {
        return res.status(upstream.status).json({
          success: false,
          code: 'UPSTREAM_ERROR',
          error: data?.error?.message || `Error HTTP ${upstream.status} en ${provider}.`,
        });
      }

      const parsed = parseAssistantOutput(data?.choices?.[0]?.message?.content || '');
      return res.status(200).json({
        success: true,
        reply: parsed.reply,
        followUpOptions: parsed.followUpOptions,
        sources: [],
        searchQueries: [],
        usedWebSearch: false,
        provider,
        model: targetModel,
      });
    }

    // Proveedor por defecto: Google Gemini REST API con Web Search Grounding y Multimodalidad
    const geminiKey = resolveKeyFromEnvOrBackend('GEMINI_API_KEY', customApiKey);
    if (!geminiKey) {
      return res.status(503).json({
        success: false,
        code: 'MISSING_API_KEY',
        error: 'Falta configurar GEMINI_API_KEY en el servidor o en ⚙️ Motor IA.',
      });
    }

    const targetModel = (model || process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    const lastUserMsg = [...sanitizedMessages].reverse().find((m) => m.role === 'user')?.content || '';
    const useSearch = enableWebSearch ?? shouldUseWebSearch(lastUserMsg, mode);

    const requestBody = {
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: sanitizedMessages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: buildRestGeminiParts(m),
      })),
      generationConfig: {
        temperature: mode === 'web' ? 0.35 : 0.7,
      },
    };

    if (useSearch) {
      requestBody.tools = [{ google_search: {} }];
    }

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(25000),
      }
    );

    const geminiData = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok) {
      const msg = geminiData?.error?.message || `Error HTTP ${geminiRes.status} de Gemini`;
      const isInvalidKey = /API key not valid|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg);
      return res.status(isInvalidKey ? 400 : geminiRes.status).json({
        success: false,
        code: isInvalidKey ? 'INVALID_API_KEY' : geminiRes.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM_ERROR',
        error: isInvalidKey
          ? 'La clave API de Gemini no es válida o expiró. Configura una clave válida en ⚙️ Motor IA.'
          : msg,
      });
    }

    const candidate = geminiData?.candidates?.[0];
    const rawText = (candidate?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();

    const parsed = parseAssistantOutput(rawText);
    const metadata = candidate?.groundingMetadata;
    const chunks = Array.isArray(metadata?.groundingChunks) ? metadata.groundingChunks : [];
    const seen = new Set();
    const sources = [];

    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      if (!uri || seen.has(uri)) continue;
      seen.add(uri);
      sources.push({
        title: chunk?.web?.title || uri,
        url: uri,
      });
    }

    return res.status(200).json({
      success: true,
      reply: parsed.reply || 'No obtuve contenido en la respuesta. ¿Intentamos reformular la consulta?',
      followUpOptions: parsed.followUpOptions,
      sources,
      searchQueries: Array.isArray(metadata?.webSearchQueries) ? metadata.webSearchQueries : [],
      usedWebSearch: useSearch && sources.length > 0,
      provider: 'gemini',
      model: targetModel,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: err?.message || 'Error inesperado comunicando con el servicio de IA.',
    });
  }
}
