# Pagamentos reais com Kursinha — guia de activação

## Estado: CONFIGURADO (2026-12-02)

Os 7 produtos + créditos já existiam na Kursinha (conta Repair Luba Tec) e estão **Ativos**.
`KURSINHA_PRODUCTS` e `KURSINHA_WEBHOOK_SECRET` foram gravados na Vercel (production)
e o webhook da Kursinha já existia — foi reutilizado o segredo original.

| Chave | Produto Kursinha | ID | Preço |
|---|---|---|---|
| `plan_creator` | Lubacortes - Plano CRIADOR | `6b080e8a214197e42e3391b4` | 3.500 Kz |
| `plan_pro` | Lubacortes - Plano PROFISSIONAL | `6b0825c24c170ae40430b923` | 7.500 Kz |
| `plan_agency` | Lubacortes - Plano AGÊNCIA | `6b0827634c170ae40430b929` | 17.500 Kz |
| `pack_60` | Lubacortes - Pacote 60 minutos | `6b0827e2338f86fd4f6a3a39` | 2.000 Kz |
| `pack_150` | Lubacortes - Pacote 150 minutos | `6b0827ef9c32e3f67976f5d4` | 4.500 Kz |
| `pack_300` | Lubacortes - Pacote 300 minutos | `6b08289f338f86fd4f6a3a41` | 8.000 Kz |
| `pack_600` | Lubacortes - Pacote 600 minutos | `6b0828c232ff5fc9da35a1da` | 14.000 Kz |
| `credits` | Lubacortes - Créditos de desbloqueio | `6b0828de4c170ae40430b93a` | 1.500 Kz |

Checkout público: `https://pay.kursinha.com/c/<ID>`
Webhook activo na Kursinha (escopo **Global**):
`https://lubacortes-mu.vercel.app/api/payments/kursinha-webhook?key=<segredo>`

> **Correcção de 2026-12-02:** o domínio `lubacortes.vercel.app` devolve **402 em todas as
> rotas** (problema de atribuição na Vercel). O webhook foi actualizado no painel da
> Kursinha para `lubacortes-mu.vercel.app`, que responde 200 e processa os eventos.
> Validado: sem chave → 401; com chave e payload inválido → 400 `payload_invalido`.

> Aviso da Kursinha em 2026-12-02: **Referência e Multicaixa Express estão
> temporariamente indisponíveis** por problemas na ligação com a EMIS. Os restantes
> métodos continuam activos no checkout.


A integração já está implementada no código:

- `/faturacao` → botão **Pagar com Kursinha** (`src/app/(app)/faturacao/page.tsx`)
- `POST /api/billing/checkout` com `method: "kursinha"` → devolve o `checkoutUrl`
- `POST /api/payments/kursinha-webhook` → valida HMAC (`x-webhook-signature`) ou a chave
  `?key=` na URL e confirma o pagamento de forma idempotente (`sale.approved`)
- Ao confirmar, `confirmExternalPayment` activa o plano/pacote do utilizador

**Não é preciso alterar código. Só configuração.**

## 1. Criar os produtos na Kursinha

Conta em https://kursinha.com → criar um produto por linha, com estes preços em AOA:

| Chave (usar no mapeamento) | Nome sugerido | Preço |
|---|---|---|
| `plan_creator` | Lubacortes CRIADOR — mensal | 3.500 Kz |
| `plan_pro` | Lubacortes PROFISSIONAL — mensal | 7.500 Kz |
| `plan_agency` | Lubacortes AGÊNCIA — mensal | 17.500 Kz |
| `pack_60` | Lubacortes — 60 minutos | 2.000 Kz |
| `pack_150` | Lubacortes — 150 minutos | 4.500 Kz |
| `pack_300` | Lubacortes — 300 minutos | 8.000 Kz |
| `pack_600` | Lubacortes — 600 minutos | 14.000 Kz |

Taxa da Kursinha em Angola: **7,9% por venda** (ex.: CRIADOR líquido ≈ 3.223 Kz).

## 2. Mapear os produtos

Depois de criados, cada produto tem `id` e `url` de checkout. Montar:

```json
{
  "plan_creator": { "id": "ID_DO_PRODUTO", "url": "https://kursinha.com/checkout/..." },
  "plan_pro":     { "id": "ID_DO_PRODUTO", "url": "https://kursinha.com/checkout/..." },
  "plan_agency":  { "id": "ID_DO_PRODUTO", "url": "https://kursinha.com/checkout/..." },
  "pack_60":      { "id": "ID_DO_PRODUTO", "url": "https://kursinha.com/checkout/..." },
  "pack_150":     { "id": "ID_DO_PRODUTO", "url": "https://kursinha.com/checkout/..." },
  "pack_300":     { "id": "ID_DO_PRODUTO", "url": "https://kursinha.com/checkout/..." },
  "pack_600":     { "id": "ID_DO_PRODUTO", "url": "https://kursinha.com/checkout/..." }
}
```

## 3. Variáveis na Vercel (production)

```
KURSINHA_PRODUCTS=<JSON acima, numa só linha>
KURSINHA_WEBHOOK_SECRET=<string aleatória longa>
```

## 4. Webhook na Kursinha

Apontar para:

```
https://lubacortes-mu.vercel.app/api/payments/kursinha-webhook?key=<KURSINHA_WEBHOOK_SECRET>
```

Se a Kursinha enviar `x-webhook-signature`, a chave é usada para HMAC SHA-256 do corpo bruto.
Sem assinatura, a chave tem de vir no `?key=` da URL.

## 5. Atenção operacional

- **O e-mail da compra na Kursinha tem de ser o mesmo da conta Lubacortes.**
  Sem correspondência, o webhook responde `comprador sem conta Lubacortes com esse e-mail`
  e o plano não é activado. Fluxo recomendado: o cliente entra em `/faturacao` com sessão
  iniciada e escolhe **Pagar com Kursinha**.
- Só `sale.approved` activa. `sale.pending` e `sale.cancelled` são ignorados.
- Idempotência por `saleId`: reenvios do webhook não duplicam activações.
- Os métodos `reference`, `express` e `transfer` continuam em **modo de teste** até terem
  credenciais próprias; não os apresentar como cobrança real.

## 6. Teste de ponta a ponta

1. Entrar em `/faturacao` com uma conta de teste.
2. Escolher o pacote mais barato (`pack_60`, 2.000 Kz) → **Pagar com Kursinha**.
3. Concluir o pagamento com o mesmo e-mail da conta.
4. Verificar: saldo de minutos actualizado, pagamento `paid` em Admin → Pagamentos,
   e evento `kursinha.webhook` registado.

> O teste com dinheiro real deve ser autorizado pelo operador. Em alternativa, a Kursinha
> permite validar o webhook reenviando um evento `sale.approved` de teste.
