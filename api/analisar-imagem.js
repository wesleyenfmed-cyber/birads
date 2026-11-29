// Vercel serverless function — Gemini image analysis
// Configure GEMINI_API_KEY in Vercel Environment Variables.
// Never expose the API key in browser code.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error: "A análise por IA ainda não foi ativada. Configure GEMINI_API_KEY nas variáveis de ambiente do Vercel."
      });
    }

    const { mimeType, imageBase64, contexto = {} } = req.body || {};
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(mimeType) || typeof imageBase64 !== "string" || imageBase64.length < 100) {
      return res.status(400).json({ error: "Imagem inválida. Envie JPEG, PNG ou WEBP." });
    }
    if (imageBase64.length > 9_000_000) {
      return res.status(413).json({ error: "Imagem muito grande. Reduza o arquivo e tente novamente." });
    }

    const safeContext = {
      localizacao: String(contexto.localizacao || "").slice(0, 120),
      distanciaMamilo: String(contexto.distanciaMamilo || "").slice(0, 30),
      medidas: Array.isArray(contexto.medidas) ? contexto.medidas.slice(0, 3).map(x => String(x).slice(0, 20)) : [],
      observacoes: String(contexto.observacoes || "").slice(0, 500)
    };

    const prompt = `Você é um assistente de apoio à descrição de imagens de ultrassonografia mamária. Responda em português brasileiro, de forma técnica, cuidadosa e estruturada.

Analise SOMENTE o que estiver realmente visível nesta imagem estática. Não invente medidas, lateralidade, localização, vascularização, margens ou características não demonstradas. Diferencie claramente observação visual, informação fornecida pelo usuário e aspectos não avaliáveis. Uma foto isolada não substitui varredura dinâmica, outros planos, ajustes do equipamento nem avaliação médica.

Organize a resposta nestas seções:
1. Qualidade e limitações da imagem.
2. Achados morfológicos observáveis: composição (cística, sólida ou complexa, apenas se demonstrável), forma, orientação em relação à pele, margens, ecogenicidade, características acústicas posteriores e achados associados.
3. Doppler: só descreva fluxo se a imagem realmente mostrar Doppler; não confunda ausência de sinal em uma imagem sem Doppler com ausência de vascularização.
4. Síntese descritiva sugerida para o laudo, sem acrescentar dados não fornecidos.
5. Pontos que precisam ser confirmados pelo examinador em tempo real.
6. Considerações BI-RADS: explique se os descritores permitem ou não uma avaliação orientativa; não atribua categoria definitiva nem conduta automática. Se houver possível massa complexa cística e sólida, explique por que é importante confirmar componente sólido verdadeiro, projeção mural, septos/parede e vascularização.

Contexto informado pelo examinador (não presumir que esteja visível na imagem):
Localização: ${safeContext.localizacao || "não informada"}
Distância do mamilo: ${safeContext.distanciaMamilo || "não informada"} cm
Medidas informadas: ${safeContext.medidas.filter(Boolean).join(" x ") || "não informadas"} (unidade não especificada)
Observações: ${safeContext.observacoes || "nenhuma"}

Não diagnostique câncer, não substitua o médico e não apresente a resposta como laudo final. Termine com um lembrete curto de revisão pelo médico responsável.`;

    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { inlineData: { mimeType, data: imageBase64 } },
            { text: prompt }
          ]
        }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 1800 }
      })
    });

    const data = await response.json();
    if (!response.ok) {
      const message = data && data.error && data.error.message ? data.error.message : "Falha no serviço de IA.";
      return res.status(response.status === 429 ? 429 : 502).json({
        error: response.status === 429
          ? "Limite gratuito temporariamente atingido. Aguarde e tente novamente."
          : "Erro ao consultar a IA: " + message
      });
    }

    const analysis = (data.candidates || [])
      .flatMap(c => c.content && c.content.parts ? c.content.parts : [])
      .map(p => p.text || "")
      .join("\n")
      .trim();

    if (!analysis) {
      return res.status(502).json({ error: "A IA não retornou uma análise textual. Tente outra imagem." });
    }
    return res.status(200).json({ analysis });
  } catch (error) {
    return res.status(500).json({ error: "Erro interno ao analisar a imagem. Tente novamente." });
  }
};
