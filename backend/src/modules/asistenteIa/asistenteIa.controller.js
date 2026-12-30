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
      .filter((m) => m && typeof m.content === 'string' && m.content.trim().length > 0)
      .map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content.slice(0, 6000),
      }));

    if (sanitizedMessages.length === 0) {
      return res.status(400).json({ error: 'El mensaje no puede estar vacío.' });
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
