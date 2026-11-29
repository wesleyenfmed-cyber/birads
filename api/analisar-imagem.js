// Análise de imagem desativada: não utilizar APIs pagas ou serviços externos.
// A leitura gratuita com a conta ChatGPT não pode ser incorporada diretamente
// a este site sem uma integração de API separada.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método não permitido." });
  }
  return res.status(503).json({
    error: "A análise automática integrada está desativada para evitar cobranças. Abra o ChatGPT e envie a imagem manualmente para análise gratuita conforme os limites da sua conta."
  });
};
