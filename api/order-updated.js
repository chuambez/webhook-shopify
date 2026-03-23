const { Redis } = require("@upstash/redis");

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
});

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(200).json({ status: "ok", message: "Webhook order-updated ativo" });
  }

  try {
    var pedido = req.body;
    if (!pedido || !pedido.name) {
      return res.status(400).json({ error: "Pedido invalido" });
    }

    var numeroPedido = pedido.name || "#" + pedido.order_number;
    var codigoRastreio = null;
    var transportadora = null;

    // Busca rastreio nos note_attributes
    if (pedido.note_attributes && pedido.note_attributes.length > 0) {
      for (var i = 0; i < pedido.note_attributes.length; i++) {
        var valor = (pedido.note_attributes[i].value || "").trim();

        // Detecta Loggi (BLI)
        if (/^BLI/i.test(valor)) {
          codigoRastreio = valor;
          transportadora = "loggi";
          break;
        }

        // Detecta Correios (termina com BR)
        if (/^[A-Z]{2}\d{9}BR$/i.test(valor)) {
          codigoRastreio = valor;
          transportadora = "correios";
          break;
        }

        // Detecta Correios genérico (XX999999999XX)
        if (/^[A-Z]{2}\d{9}[A-Z]{2}$/i.test(valor)) {
          codigoRastreio = valor;
          transportadora = "correios";
          break;
        }
      }
    }

    // Também busca nas notas do pedido (campo note)
    if (!codigoRastreio && pedido.note) {
      var matchBli = pedido.note.match(/(BLI[_\w]+)/i);
      if (matchBli) {
        codigoRastreio = matchBli[1];
        transportadora = "loggi";
      }

      if (!codigoRastreio) {
        var matchCorreios = pedido.note.match(/([A-Z]{2}\d{9}[A-Z]{2})/i);
        if (matchCorreios) {
          codigoRastreio = matchCorreios[1];
          transportadora = "correios";
        }
      }
    }

    // Também checa fulfillments
    if (!codigoRastreio && pedido.fulfillments && pedido.fulfillments.length > 0) {
      for (var j = 0; j < pedido.fulfillments.length; j++) {
        var f = pedido.fulfillments[j];
        if (f.tracking_number) {
          codigoRastreio = f.tracking_number;
          if (/^BLI/i.test(codigoRastreio)) transportadora = "loggi";
          else if (/[A-Z]{2}$/i.test(codigoRastreio)) transportadora = "correios";
          else transportadora = "outro";
          break;
        }
      }
    }

    // Se não achou rastreio, ignora
    if (!codigoRastreio) {
      return res.status(200).json({ status: "ok", message: "Sem rastreio novo" });
    }

    // Verifica se já notificou esse rastreio (evita duplicatas)
    var chaveDedup = "rastreio_notificado:" + numeroPedido + ":" + codigoRastreio;
    var jaNotificou = await redis.get(chaveDedup);
    if (jaNotificou) {
      return res.status(200).json({ status: "ok", message: "Rastreio ja notificado" });
    }

    // Pega telefone
    var telefone = pedido.phone
      || (pedido.shipping_address && pedido.shipping_address.phone)
      || (pedido.billing_address && pedido.billing_address.phone)
      || (pedido.customer && pedido.customer.phone)
      || null;

    var dados = {
      numero: numeroPedido,
      nome: pedido.customer ? (pedido.customer.first_name || "") : "",
      telefone: telefone,
      codigoRastreio: codigoRastreio,
      transportadora: transportadora,
      timestamp: Date.now(),
    };

    // Salva na fila de rastreios
    await redis.lpush("fila_rastreios", JSON.stringify(dados));

    // Marca como notificado (expira em 30 dias)
    await redis.set(chaveDedup, "1", { ex: 2592000 });

    console.log("Rastreio recebido: " + numeroPedido + " -> " + codigoRastreio);

    return res.status(200).json({ status: "ok", pedido: numeroPedido, rastreio: codigoRastreio });
  } catch (erro) {
    console.error("Erro:", erro.message);
    return res.status(500).json({ error: erro.message });
  }
};