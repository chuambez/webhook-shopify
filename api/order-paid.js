const { Redis } = require("@upstash/redis");

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

module.exports = async (req, res) => {
  // Só aceita POST
  if (req.method !== "POST") {
    return res.status(200).json({ status: "ok", message: "Webhook endpoint ativo" });
  }

  try {
    const pedido = req.body;

    if (!pedido || !pedido.name) {
      return res.status(400).json({ error: "Pedido inválido" });
    }

    const numeroPedido = pedido.name || "#" + pedido.order_number;

    // Monta dados resumidos do pedido
    const dados = {
      numero: numeroPedido,
      nome: pedido.customer ? (pedido.customer.first_name || "") : "",
      telefone: pedido.phone
        || (pedido.shipping_address && pedido.shipping_address.phone)
        || (pedido.billing_address && pedido.billing_address.phone)
        || (pedido.customer && pedido.customer.phone)
        || null,
      itens: pedido.line_items
        ? pedido.line_items.map(function(i) { return i.quantity + "x " + i.title; })
        : [],
      total: pedido.total_price || "0",
      timestamp: Date.now(),
    };

    // Salva na fila do Redis (lista chamada "fila_pedidos")
    await redis.lpush("fila_pedidos", JSON.stringify(dados));

    console.log("Pedido recebido: " + numeroPedido);

    return res.status(200).json({ status: "ok", pedido: numeroPedido });
  } catch (erro) {
    console.error("Erro:", erro.message);
    return res.status(500).json({ error: erro.message });
  }
};