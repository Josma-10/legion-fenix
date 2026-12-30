const {
  chatWithGemini,
  chatWithOpenAICompatible,
} = require('./asistenteIa.service');

exports.health = (_req, res) => {
  return res.json({
    ok: true,
    sandbox: true,
    module: 'asistente-ia',
    isolated: true,
  });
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
        typeof a.base64Data === 'string' && a.base64Data.length <= 8_500_000
          ? a.base64Data
          : '',
      textContent:
        typeof a.textContent === 'string' ? a.textContent.slice(0, 25000) : '',
    }));
}

exports.chat = async (req, res) => {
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
      return res.status(400).json({ error: 'Debes enviar al menos un mensaje para conversar.' });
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
      return res.status(400).json({ error: 'El mensaje o adjunto no puede estar vacío.' });
    }

    let result;
    if (provider === 'groq' || provider === 'openrouter') {
      result = await chatWithOpenAICompatible({
        provider,
        messages: sanitizedMessages,
        mode,
        style,
        notebook,
        model,
        apiKey: customApiKey,
      });
    } else {
      result = await chatWithGemini({
        messages: sanitizedMessages,
        mode,
        style,
        notebook,
        model,
        apiKey: customApiKey,
        enableWebSearch,
      });
    }

    return res.json({
      success: true,
      ...result,
    });
  } catch (error) {
    const status = error.statusCode || 500;
    return res.status(status).json({
      success: false,
      code: error.code || 'AI_ERROR',
      error: error.message || 'Error al procesar la solicitud con el proveedor de IA.',
    });
  }
};
