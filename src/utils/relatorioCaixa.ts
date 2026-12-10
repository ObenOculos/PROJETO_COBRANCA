import { Collection } from "../types";
import { formatCurrency, formatDate } from "./formatters";
import { formaPagamentoRotulo } from "../config/formasPagamento";
import {
  AcordoAtivoOverdueMap,
  ClientBalanceSplit,
  collectionsBalanceSplit,
  round2,
} from "../filters/clientStatus";
import { AbaPlanilha, Celula, EstiloCelula, gerarXlsx } from "./planilhaXlsx";

// Arquivos do Relatorio do Caixa: Excel, TXT e impressao (10/12/2026).
// Os tres saem dos mesmos dados. O saldo do cliente vai UMA vez por cliente
// (Vencido x A vencer, seguindo o acordo ativo): antes a divida se repetia em
// cada pagamento e quem somava a coluna contava em dobro.

export interface PagamentoCaixa {
  client: string;
  clientDocument: string;
  saleNumber: string;
  store: string;
  totalReceivedValue: number;
  paymentDiscount: number;
  paymentJuros: number;
  receivedDate: string;
  collector: string;
  paymentMethod: string;
  observacao?: string;
}

export interface DadosCaixa {
  date: string;
  totalReceived: number;
  totalPayments: number;
  totalPaymentDiscount: number;
  totalPaymentJuros: number;
  byMethod: { rotulo: string; valor: number; qtd: number }[];
  collectorSummary: {
    collectorName: string;
    receivedAmount: number;
    transactionCount: number;
    jurosAmount: number;
    discountAmount: number;
    clients: string[];
  }[];
  payments: PagamentoCaixa[];
}

export interface ClienteCaixa {
  documento: string;
  cliente: string;
  cobradores: string[];
  pagamentos: PagamentoCaixa[];
  recebido: number;
  ultimo: string;
  /** null = titulos do cliente nao carregados: nao da para afirmar o saldo. */
  saldo: ClientBalanceSplit | null;
}

export interface OpcoesCaixa {
  dados: DadosCaixa;
  clientes: ClienteCaixa[];
  /** "Todos os cobradores", o nome do cobrador ou a lista deles. */
  cobrador: string;
  /** Um cobrador so: some a coluna e o quadro "Por cobrador". */
  umCobrador: boolean;
}

/** Uma linha por cliente, em ordem alfabetica. */
export const clientesDoCaixa = (
  pagamentos: PagamentoCaixa[],
  titulosPorDoc: Map<string, Collection[]>,
  acordos: AcordoAtivoOverdueMap,
): ClienteCaixa[] => {
  const porCliente = new Map<string, ClienteCaixa>();
  pagamentos.forEach((p) => {
    const chave = p.clientDocument || p.client;
    let c = porCliente.get(chave);
    if (!c) {
      const titulos = titulosPorDoc.get(p.clientDocument);
      c = {
        documento: p.clientDocument,
        cliente: p.client,
        cobradores: [],
        pagamentos: [],
        recebido: 0,
        ultimo: "",
        saldo:
          titulos || acordos.has(p.clientDocument)
            ? collectionsBalanceSplit(p.clientDocument, titulos ?? [], acordos)
            : null,
      };
      porCliente.set(chave, c);
    }
    c.pagamentos.push(p);
    c.recebido = round2(c.recebido + p.totalReceivedValue);
    if (p.receivedDate > c.ultimo) c.ultimo = p.receivedDate;
    if (!c.cobradores.includes(p.collector)) c.cobradores.push(p.collector);
  });
  const lista = [...porCliente.values()];
  lista.forEach((c) =>
    c.pagamentos.sort((a, b) => a.receivedDate.localeCompare(b.receivedDate)),
  );
  return lista.sort((a, b) => a.cliente.localeCompare(b.cliente, "pt-BR"));
};

const vendaTexto = (p: PagamentoCaixa) =>
  p.saleNumber && p.saleNumber !== "0" ? p.saleNumber : "Sem número";

const geradoEm = () =>
  new Date().toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });

const somaSaldo = (clientes: ClienteCaixa[]): ClientBalanceSplit => ({
  vencido: round2(clientes.reduce((s, c) => s + (c.saldo?.vencido ?? 0), 0)),
  aVencer: round2(clientes.reduce((s, c) => s + (c.saldo?.aVencer ?? 0), 0)),
});

interface ColunaTabela {
  titulo: string;
  largura: number;
  lado?: "direita" | "meio";
  /** false = a coluna nao sai neste relatorio. */
  mostrar?: boolean;
}

const cel = (v: string | number | null, e: EstiloCelula = "texto"): Celula => ({
  v,
  e,
});
/** Valor em dinheiro; negativo (estorno) sai em vermelho. Zero vira "–". */
const moeda = (v: number, e: EstiloCelula = "moeda"): Celula =>
  cel(round2(v), v < 0 && e.startsWith("moeda") ? "moedaVencido" : e);
/** Situacao do cliente hoje, para bater o olho e filtrar. */
const situacao = (s: ClientBalanceSplit | null): Celula =>
  !s
    ? cel(null)
    : s.vencido > 0
      ? cel("Em atraso", "emAtraso")
      : s.aVencer > 0
        ? cel("Em dia", "emDia")
        : cel("Quitado", "quitado");

export const excelDoCaixa = ({
  dados,
  clientes,
  cobrador,
  umCobrador,
}: OpcoesCaixa): Uint8Array => {
  const topo = (titulo: string): Celula[][] => [
    [cel(titulo, "titulo")],
    [
      cel(
        `${dados.date}  ·  ${cobrador}  ·  Gerado em ${geradoEm()}`,
        "subtitulo",
      ),
    ],
    [],
  ];
  const cabecalho = (primeira: string, demais: string[]) => [
    cel(primeira, "cabecalho"),
    ...demais.map((t) =>
      cel(
        t,
        t === "Pagamentos" || t === "Clientes"
          ? "cabecalhoMeio"
          : "cabecalhoDireita",
      ),
    ),
  ];
  const parte = (v: number) =>
    cel(dados.totalReceived > 0 ? v / dados.totalReceived : 0, "percentual");

  const resumo: Celula[][] = [
    ...topo("Relatório do Caixa"),
    ["Recebido", "Clientes", "Pagamentos", "Juros incluídos", "Descontos"].map(
      (t) => cel(t, "cartaoRotulo"),
    ),
    [
      moeda(dados.totalReceived, "cartaoMoeda"),
      cel(clientes.length, "cartaoInteiro"),
      cel(dados.totalPayments, "cartaoInteiro"),
      moeda(dados.totalPaymentJuros, "cartaoMoeda"),
      moeda(dados.totalPaymentDiscount, "cartaoMoeda"),
    ],
    [],
    [cel("Por forma de pagamento", "secao")],
    cabecalho("Forma", ["Recebido", "% do total", "Pagamentos"]),
    ...dados.byMethod.map((m) => [
      cel(m.rotulo, "textoForte"),
      moeda(m.valor, "moedaForte"),
      parte(m.valor),
      cel(m.qtd, "inteiro"),
    ]),
  ];
  if (!umCobrador) {
    resumo.push(
      [],
      [cel("Por cobrador", "secao")],
      cabecalho("Cobrador", [
        "Recebido",
        "% do total",
        "Pagamentos",
        "Clientes",
        "Juros",
        "Descontos",
      ]),
      ...dados.collectorSummary.map((s) => [
        cel(s.collectorName, "textoForte"),
        moeda(s.receivedAmount, "moedaForte"),
        parte(s.receivedAmount),
        cel(s.transactionCount, "inteiro"),
        cel(s.clients.length, "inteiro"),
        moeda(s.jurosAmount),
        moeda(s.discountAmount),
      ]),
    );
  }

  /** Aba com cabecalho na linha 4, os dados e a linha de total. */
  const tabela = (
    nome: string,
    titulo: string,
    colunas: ColunaTabela[],
    linhas: Celula[][],
    total: Celula[],
  ): AbaPlanilha => {
    const visiveis = <T,>(lista: T[]) =>
      lista.filter((_, i) => colunas[i].mostrar !== false);
    return {
      nome,
      larguras: visiveis(colunas).map((c) => c.largura),
      cabecalho: 4,
      fimTabela: 4 + linhas.length,
      linhas: [
        ...topo(titulo),
        visiveis(colunas).map((c) =>
          cel(
            c.titulo,
            c.lado === "direita"
              ? "cabecalhoDireita"
              : c.lado === "meio"
                ? "cabecalhoMeio"
                : "cabecalho",
          ),
        ),
        ...linhas.map((l) => visiveis(l)),
        visiveis(total),
      ],
    };
  };
  const vazioTotal = cel(null, "total");
  const saldoTotal = somaSaldo(clientes);

  const abaClientes = tabela(
    "Clientes",
    "Clientes que pagaram",
    [
      { titulo: "Cliente", largura: 42 },
      { titulo: "CPF/CNPJ", largura: 20 },
      { titulo: "Cobrador", largura: 26, mostrar: !umCobrador },
      { titulo: "Pagamentos", largura: 16, lado: "meio" },
      { titulo: "Último pagamento", largura: 21, lado: "meio" },
      { titulo: "Recebido", largura: 18, lado: "direita" },
      { titulo: "Vencido hoje", largura: 18, lado: "direita" },
      { titulo: "A vencer", largura: 18, lado: "direita" },
      { titulo: "Situação", largura: 15, lado: "meio" },
    ],
    clientes.map((c) => [
      cel(c.cliente, "textoForte"),
      cel(c.documento, "apagado"),
      cel(c.cobradores.join(", ")),
      cel(c.pagamentos.length, "inteiro"),
      cel(c.ultimo, "data"),
      moeda(c.recebido, "moedaForte"),
      c.saldo
        ? moeda(c.saldo.vencido, c.saldo.vencido > 0 ? "moedaVencido" : "moeda")
        : cel(null),
      c.saldo ? moeda(c.saldo.aVencer) : cel(null),
      situacao(c.saldo),
    ]),
    [
      cel("Total", "total"),
      vazioTotal,
      vazioTotal,
      cel(dados.totalPayments, "totalInteiro"),
      vazioTotal,
      moeda(dados.totalReceived, "totalMoeda"),
      moeda(saldoTotal.vencido, "totalMoeda"),
      moeda(saldoTotal.aVencer, "totalMoeda"),
      vazioTotal,
    ],
  );

  const pagamentos = [...dados.payments].sort(
    (a, b) =>
      a.receivedDate.localeCompare(b.receivedDate) ||
      a.client.localeCompare(b.client, "pt-BR"),
  );
  const abaPagamentos = tabela(
    "Pagamentos",
    "Pagamentos",
    [
      { titulo: "Data", largura: 14, lado: "meio" },
      { titulo: "Cliente", largura: 42 },
      { titulo: "CPF/CNPJ", largura: 20 },
      { titulo: "Venda", largura: 14 },
      { titulo: "Loja", largura: 26 },
      { titulo: "Cobrador", largura: 26, mostrar: !umCobrador },
      { titulo: "Forma", largura: 26 },
      { titulo: "Recebido", largura: 18, lado: "direita" },
      { titulo: "Juros incluídos", largura: 19, lado: "direita" },
      { titulo: "Desconto", largura: 16, lado: "direita" },
      { titulo: "Observação", largura: 60 },
    ],
    pagamentos.map((p) => [
      cel(p.receivedDate, "data"),
      cel(p.client, "textoForte"),
      cel(p.clientDocument, "apagado"),
      cel(vendaTexto(p)),
      cel(p.store),
      cel(p.collector),
      cel(formaPagamentoRotulo(p.paymentMethod)),
      moeda(p.totalReceivedValue, "moedaForte"),
      moeda(p.paymentJuros),
      moeda(p.paymentDiscount),
      cel(p.observacao ?? null),
    ]),
    [
      cel("Total", "total"),
      ...Array.from({ length: 6 }, () => vazioTotal),
      moeda(dados.totalReceived, "totalMoeda"),
      moeda(dados.totalPaymentJuros, "totalMoeda"),
      moeda(dados.totalPaymentDiscount, "totalMoeda"),
      vazioTotal,
    ],
  );

  return gerarXlsx([
    {
      nome: "Resumo",
      larguras: [38, 19, 19, 21, 19, 17, 17],
      linhas: resumo,
    },
    abaClientes,
    abaPagamentos,
  ]);
};

/** Forma, venda, loja... de um pagamento, para o TXT e a impressao. */
const detalhesPagamento = (p: PagamentoCaixa, umCobrador: boolean): string[] =>
  [
    formaPagamentoRotulo(p.paymentMethod),
    `Venda: ${vendaTexto(p)}`,
    p.store,
    umCobrador ? "" : p.collector,
    p.paymentJuros ? `juros ${formatCurrency(p.paymentJuros)}` : "",
    p.paymentDiscount ? `desconto ${formatCurrency(p.paymentDiscount)}` : "",
  ].filter(Boolean);

export const txtDoCaixa = ({
  dados,
  clientes,
  cobrador,
  umCobrador,
}: OpcoesCaixa): string => {
  const saldoTexto = (s: ClientBalanceSplit | null): string => {
    if (!s) return "Saldo não disponível";
    if (s.vencido <= 0 && s.aVencer <= 0) return "Quitado";
    return `Vencido hoje: ${formatCurrency(s.vencido)} | A vencer: ${formatCurrency(s.aVencer)}`;
  };
  const linhas = [
    "=".repeat(60),
    `RELATÓRIO DO CAIXA - ${dados.date}`,
    cobrador,
    "=".repeat(60),
    "",
    `Recebido: ${formatCurrency(dados.totalReceived)}`,
    `Juros (já dentro do recebido): ${formatCurrency(dados.totalPaymentJuros)}`,
    `Descontos dados: ${formatCurrency(dados.totalPaymentDiscount)}`,
    `Clientes: ${clientes.length}`,
    `Pagamentos: ${dados.totalPayments}`,
    "",
    "POR FORMA DE PAGAMENTO:",
    "-".repeat(60),
    ...dados.byMethod.map(
      (m) => `  ${m.rotulo}: ${formatCurrency(m.valor)} (${m.qtd})`,
    ),
    "",
  ];
  if (!umCobrador) {
    linhas.push("POR COBRADOR:", "-".repeat(60));
    dados.collectorSummary.forEach((s) =>
      linhas.push(
        `${s.collectorName}: ${formatCurrency(s.receivedAmount)}`,
        `  Pagamentos: ${s.transactionCount} | Clientes: ${s.clients.length} | Juros: ${formatCurrency(s.jurosAmount)} | Descontos: ${formatCurrency(s.discountAmount)}`,
        "",
      ),
    );
  }
  linhas.push("CLIENTES QUE PAGARAM:", "-".repeat(60));
  clientes.forEach((c, i) => {
    linhas.push(
      `${i + 1}. ${c.cliente}${c.documento ? ` (${c.documento})` : ""}`,
      `   Recebido: ${formatCurrency(c.recebido)} | ${saldoTexto(c.saldo)}`,
    );
    c.pagamentos.forEach((p) => {
      linhas.push(
        `   - ${formatDate(p.receivedDate)}  ${formatCurrency(p.totalReceivedValue)}  ${detalhesPagamento(p, umCobrador).join(" | ")}`,
      );
      if (p.observacao) linhas.push(`     Obs.: ${p.observacao}`);
    });
    linhas.push("");
  });
  linhas.push("=".repeat(60), `Gerado em ${geradoEm()}`);
  return linhas.join("\n");
};

const esc = (t: string) =>
  t
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** HTML da impressao: uma linha por cliente, com os pagamentos dentro. */
export const impressaoDoCaixa = (
  { dados, clientes, cobrador, umCobrador }: OpcoesCaixa,
  /** Vira o nome sugerido em "Salvar como PDF". */
  nomeArquivo: string,
): string => {
  const card = (rotulo: string, valor: string, extra = "") =>
    `<div class="card"><div class="l">${rotulo}</div><div class="v">${valor}</div>${extra ? `<div class="l">${extra}</div>` : ""}</div>`;
  const celSaldo = (s: ClientBalanceSplit | null) => {
    if (!s) return '<td class="n fraco">—</td><td class="n fraco">—</td>';
    if (s.vencido <= 0 && s.aVencer <= 0)
      return '<td class="n quitado" colspan="2">Quitado</td>';
    return (
      `<td class="n ${s.vencido > 0 ? "vencido" : "fraco"}">${s.vencido > 0 ? formatCurrency(s.vencido) : "—"}</td>` +
      `<td class="n">${s.aVencer > 0 ? formatCurrency(s.aVencer) : "—"}</td>`
    );
  };
  const linhaPagamento = (p: PagamentoCaixa) =>
    `<div class="pg"><span class="d">${formatDate(p.receivedDate)}</span>` +
    `<b class="${p.totalReceivedValue < 0 ? "vencido" : ""}">${formatCurrency(p.totalReceivedValue)}</b>` +
    `<span>${esc(detalhesPagamento(p, umCobrador).join(" · "))}` +
    `${p.observacao ? `<i>${esc(p.observacao)}</i>` : ""}</span></div>`;
  const quadro = (titulo: string, colunas: string[], linhas: string[][]) =>
    `<div><h2>${titulo}</h2><table><thead><tr>${colunas
      .map((c, i) => `<th${i ? ' class="n"' : ""}>${c}</th>`)
      .join("")}</tr></thead><tbody>${linhas
      .map(
        (l) =>
          `<tr>${l.map((v, i) => `<td${i ? ' class="n"' : ""}>${v}</td>`).join("")}</tr>`,
      )
      .join("")}</tbody></table></div>`;
  const saldoTotal = somaSaldo(clientes);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<title>${esc(nomeArquivo)}</title>
<style>
  @page { margin: 12mm; size: A4 landscape; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: Arial, sans-serif; color: #1f2937; font-size: 11px; margin: 0; }
  h1 { font-size: 20px; margin: 0; color: #0f172a; }
  .sub { color: #6b7280; margin: 3px 0 12px; font-size: 12px; }
  .cards { display: flex; gap: 8px; margin-bottom: 12px; }
  .card { flex: 1; border: 1px solid #e5e7eb; border-radius: 6px; padding: 7px 10px; }
  .card .l { font-size: 10px; color: #6b7280; }
  .card .v { font-size: 16px; font-weight: bold; }
  .quadros { display: flex; gap: 16px; align-items: flex-start; }
  .quadros > div { flex: 1; }
  h2 { font-size: 13px; margin: 12px 0 5px; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { background: #1e3a5f; color: #fff; font-size: 10px; text-align: left; padding: 5px 6px; }
  td { border-bottom: 1px solid #e5e7eb; padding: 4px 6px; vertical-align: top; }
  tr { break-inside: avoid; }
  .n { text-align: right; white-space: nowrap; }
  .fraco, .doc, .pg .d { color: #6b7280; }
  .doc { font-size: 9px; }
  .vencido { color: #b91c1c; }
  .quitado { color: #15803d; font-weight: bold; }
  .pg { display: flex; gap: 8px; padding: 1px 0; }
  .pg .d { white-space: nowrap; }
  .pg b { min-width: 78px; text-align: right; white-space: nowrap; }
  .pg i { display: block; color: #92400e; font-size: 10px; }
  .total td { background: #f1f5f9; border-top: 2px solid #1e3a5f; font-weight: bold; }
  .rodape { margin-top: 10px; font-size: 9px; color: #6b7280; }
</style>
</head>
<body>
  <h1>Relatório do Caixa</h1>
  <div class="sub">${esc(dados.date)} · ${esc(cobrador)}</div>
  <div class="cards">
    ${card("Recebido", formatCurrency(dados.totalReceived), dados.totalPaymentJuros ? `inclui ${formatCurrency(dados.totalPaymentJuros)} de juros` : "")}
    ${card("Clientes", String(clientes.length))}
    ${card("Pagamentos", String(dados.totalPayments))}
    ${card("Descontos dados", formatCurrency(dados.totalPaymentDiscount))}
  </div>
  <div class="quadros">
    ${quadro(
      "Por forma de pagamento",
      ["Forma", "Recebido", "Pagamentos"],
      dados.byMethod.map((m) => [
        esc(m.rotulo),
        `<b>${formatCurrency(m.valor)}</b>`,
        String(m.qtd),
      ]),
    )}
    ${
      umCobrador
        ? ""
        : quadro(
            "Por cobrador",
            ["Cobrador", "Recebido", "Pagamentos", "Clientes"],
            dados.collectorSummary.map((s) => [
              esc(s.collectorName),
              `<b>${formatCurrency(s.receivedAmount)}</b>`,
              String(s.transactionCount),
              String(s.clients.length),
            ]),
          )
    }
  </div>
  <h2>Clientes que pagaram (${clientes.length})</h2>
  <table>
    <thead><tr><th>Cliente</th><th>Pagamentos</th><th class="n">Recebido</th><th class="n">Vencido hoje</th><th class="n">A vencer</th></tr></thead>
    <tbody>
    ${clientes
      .map(
        (c) =>
          `<tr><td><b>${esc(c.cliente)}</b><div class="doc">${esc(c.documento)}</div></td><td>${c.pagamentos.map(linhaPagamento).join("")}</td><td class="n"><b>${formatCurrency(c.recebido)}</b></td>${celSaldo(c.saldo)}</tr>`,
      )
      .join("\n")}
    <tr class="total"><td>Total</td><td>${dados.totalPayments} pagamentos</td><td class="n">${formatCurrency(dados.totalReceived)}</td><td class="n">${formatCurrency(saldoTotal.vencido)}</td><td class="n">${formatCurrency(saldoTotal.aVencer)}</td></tr>
    </tbody>
  </table>
  <div class="rodape">Gerado em ${esc(geradoEm())}. Vencido e A vencer são o saldo do cliente hoje, não na data do pagamento. Documento com dados de clientes: uso interno.</div>
</body>
</html>`;
};
