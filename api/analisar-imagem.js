// Vercel serverless function — OpenAI image analysis
// Configure OPENAI_API_KEY in Vercel Environment Variables.
// Never expose the API key in browser code.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }

  try {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        error: "A análise com ChatGPT ainda não foi ativada. Cadastre OPENAI_API_KEY nas variáveis de ambiente do Vercel."
      });
    }

    const { mimeType, imageBase64, contexto = {} } = req.body || {};
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(mimeType) || typeof imageBase64 !== "string" || imageBase64.length < 100) {
      return res.status(400).json({ error: "Imagem inválida. Envie JPEG, PNG ou WEBP." });
    }
    if (imageBase64.length > 12_000_000) {
      return res.status(413).json({ error: "Imagem muito grande. Reduza o arquivo e tente novamente." });
    }

    const safeContext = {
      localizacao: String(contexto.localizacao || "").slice(0, 120),
      distanciaMamilo: String(contexto.distanciaMamilo || "").slice(0, 30),
      medidas: Array.isArray(contexto.medidas) ? contexto.medidas.slice(0, 3).map(x => String(x).slice(0, 20)) : [],
      observacoes: String(contexto.observacoes || "").slice(0, 500)
    };

    const schema = {
      type: "object",
      additionalProperties: false,
      properties: {
        quality: { type: "string" },
        side: { type: "string", enum: ["Direita", "Esquerda", "Não identificável"] },
        clock: { type: "string" },
        location_text: { type: "string" },
        nipple_distance_cm: { type: "string" },
        measurements_mm: { type: "array", items: { type: "string" } },
        composition: { type: "string", enum: ["Predominantemente sólida", "Predominantemente cística", "Complexa cística e sólida", "Não determinável"] },
        solid_component: { type: "string", enum: ["Presente", "Não identificado", "Não foi possível determinar"] },
        shape: { type: "string", enum: ["Oval", "Redonda", "Irregular", "Não determinada"] },
        orientation: { type: "string", enum: ["Paralela", "Não paralela", "Não determinada"] },
        margins: { type: "string", enum: ["Circunscritas", "Não circunscritas", "Parcialmente circunscritas", "Não determinadas"] },
        echogenicity: { type: "string", enum: ["Anecoica", "Hipoecoica", "Isoecoica", "Hiperecoica", "Heterogênea", "Não determinada"] },
        posterior_features: { type: "string", enum: ["Sem alteração posterior evidente", "Reforço acústico", "Sombra acústica", "Padrão combinado", "Não determinadas"] },
        doppler: { type: "string", enum: ["Não avaliado", "Sem vascularização interna detectável", "Com vascularização interna", "Não foi possível determinar"] },
        wall_septa_mural: { type: "string", enum: ["Não avaliadas", "Parede fina e regular", "Espessamento parietal", "Septações internas", "Projeção mural", "Não foi possível determinar"] },
        additional_findings: { type: "string" },
        description: { type: "string" },
        limitations: { type: "string" }
      },
      required: ["quality", "side", "clock", "location_text", "nipple_distance_cm", "measurements_mm", "composition", "solid_component", "shape", "orientation", "margins", "echogenicity", "posterior_features", "doppler", "wall_septa_mural", "additional_findings", "description", "limitations"]
    };

    const prompt = `Você é um assistente de apoio à descrição de imagens estáticas de ultrassonografia mamária. Analise a imagem com cuidado e responda em português brasileiro usando o JSON solicitado.

REGRAS IMPORTANTES:
- Descreva somente o que for realmente visível. Não invente dados.
- A imagem pode conter texto do aparelho; leia lateralidade, horário, distância e medidas somente se estiverem claramente escritos. Diferencie texto da tela de inferência visual.
- Não invente medidas. Se não houver cálipers/valores legíveis, deixe measurements_mm como [].
- Não conclua vascularização em imagem sem Doppler colorido/espectral; use "Não avaliado".
- Não atribua BI-RADS nem conduta. Não diagnostique malignidade.
- Forma, orientação, margens e ecogenicidade devem ser classificadas apenas se demonstráveis; caso contrário use a opção "Não determinada(s)".
- A orientação deve ser avaliada em relação à pele.
- Se a imagem mostrar duas incidências da mesma estrutura, descreva como a mesma lesão, não como duas lesões.
- Seja conservador: uma fotografia isolada não substitui varredura dinâmica, Doppler, outros planos ou avaliação médica.
- Use "location_text" para transcrever a localização mostrada na tela, sem adivinhar quadrante.

Contexto digitado pelo examinador:
Localização: ${safeContext.localizacao || "não informada"}
Distância do mamilo: ${safeContext.distanciaMamilo || "não informada"} cm
Medidas informadas: ${safeContext.medidas.filter(Boolean).join(" x ") || "não informadas"} (unidade não especificada)
Observações: ${safeContext.observacoes || "nenhuma"}

Retorne uma descrição técnica concisa e as limitações. Não inclua categoria BI-RADS.`;

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + apiKey
      },
      body: JSON.stringify({
        model: "gpt-4.1",
        input: [{
          role: "user",
          content: [
            { type: "input_text", text: prompt },
            { type: "input_image", image_url: "data:" + mimeType + ";base64," + imageBase64, detail: "high" }
          ]
        }],
        text: {
          format: {
            type: "json_schema",
            name: "breast_ultrasound_image_analysis",
            strict: true,
            schema
          }
        },
        max_output_tokens: 1400
      })
    });

    const data = await response.json();
    if (!response.ok) {
      const message = data && data.error && data.error.message ? data.error.message : "Falha no serviço da OpenAI.";
      return res.status(response.status === 429 ? 429 : 502).json({
        error: response.status === 429
          ? "Limite ou crédito da API temporariamente indisponível. Verifique o faturamento da API OpenAI."
          : "Erro ao consultar a OpenAI: " + message
      });
    }

    const outputText = (data.output || [])
      .flatMap(item => item.content || [])
      .filter(item => item.type === "output_text")
      .map(item => item.text || "")
      .join("\n")
      .trim();

    if (!outputText) {
      return res.status(502).json({ error: "A IA não retornou uma análise estruturada. Tente outra imagem." });
    }

    let descriptors;
    try {
      descriptors = JSON.parse(outputText);
    } catch {
      return res.status(502).json({ error: "A resposta da IA não veio no formato esperado. Tente novamente." });
    }

    const analysis = [
      "QUALIDADE E LIMITAÇÕES",
      descriptors.quality,
      descriptors.limitations,
      "",
      "ACHADOS OBSERVÁVEIS",
      descriptors.description,
      descriptors.additional_findings ? "Achados adicionais: " + descriptors.additional_findings : "",
      "",
      "DOPPLER",
      descriptors.doppler,
      "",
      "LOCALIZAÇÃO / MEDIDAS",
      descriptors.location_text || "Não identificada na imagem.",
      descriptors.nipple_distance_cm ? "Distância do mamilo: " + descriptors.nipple_distance_cm + " cm." : "",
      descriptors.measurements_mm.length ? "Medidas: " + descriptors.measurements_mm.join(" x ") + " mm." : "Medidas não identificáveis."
    ].filter(Boolean).join("\n");

    return res.status(200).json({ analysis, descriptors });
  } catch (error) {
    return res.status(500).json({ error: "Erro interno ao analisar a imagem. Tente novamente." });
  }
};
