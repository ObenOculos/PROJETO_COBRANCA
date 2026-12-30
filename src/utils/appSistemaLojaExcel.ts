import {
  DIAS_ACORDO_ATRASADO,
  DIAS_DIVERGENCIA_ATRASADA,
  DIAS_PAGAMENTO_ATRASADO,
  ERP_LABEL,
} from "../config/divergencias";
import { AcordoNovo, nomesSistemas } from "../services/acordosNovos";
import { IdentificacaoCliente } from "./clienteNome";
import {
  LinhaDivergenciaCancelamento,
  LinhaDivergenciaPagamento,
} from "./divergencias";
import { diasDesde } from "./listaGestor";
import { Celula } from "./planilhaXlsx";
import { abaTabela, baixarExcel, cel, Coluna as ColunaDe, dia, dinheiro } from "./tabelaExcel";

// Excel da tela App × Sistema da loja (30/12): os itens filtrados, uma aba por
// tipo (cada tipo tem colunas proprias). Tipo sem item nao vira aba.

export interface ItemExcel {
  cliente: IdentificacaoCliente;
  documento: string;
  quem: string;
  desde: string;
  valor: number;
  pendente: boolean;
  div?: LinhaDivergenciaCancelamento;
  acordo?: AcordoNovo;
  pag?: LinhaDivergenciaPagamento;
}

type Coluna = ColunaDe<ItemExcel>;

const situacao = (i: ItemExcel, texto: string, atrasado: boolean): Celula =>
  cel(texto, !i.pendente ? "quitado" : atrasado ? "emAtraso" : "emDia");

const COLUNAS_CLIENTE: Coluna[] = [
  { titulo: "Cliente", largura: 38, valor: (i) => cel(i.cliente.principal, "textoForte") },
  { titulo: "Nome / razão social", largura: 38, valor: (i) => cel(i.cliente.outros.join(" / ")) },
  { titulo: "CPF/CNPJ", largura: 20, valor: (i) => cel(i.documento, "apagado") },
  {
    titulo: "Código no sistema",
    largura: 26,
    valor: (i) =>
      cel(i.cliente.codigos.map((c) => `${c.sistema} ${c.codigo}`).join(" / ")),
  },
];

const DIAS: Coluna = {
  titulo: "Dias esperando",
  largura: 18,
  lado: "meio",
  valor: (i) => cel(i.pendente ? diasDesde(i.desde) : null, "inteiro"),
};

const situacaoAcordo = (i: ItemExcel, a: AcordoNovo): Celula => {
  if (a.status !== "ativo") return cel(`Acordo ${a.status}`, "emDia");
  switch (a.situacao) {
    case "falta_enviar":
      return situacao(i, "Falta enviar", false);
    case "falta_lancar":
      return situacao(i, "Falta lançar", diasDesde(i.desde) > DIAS_ACORDO_ATRASADO);
    case "diferente":
      return situacao(i, "Lançado diferente", true);
    case "lancado":
      return situacao(i, "Lançado", false);
    default:
      return cel("Sem conferência", "emDia");
  }
};

const ACORDOS: Coluna[] = [
  ...COLUNAS_CLIENTE,
  { titulo: "Feito por", largura: 26, valor: (i) => cel(i.quem) },
  { titulo: "Feito em", largura: 14, lado: "meio", valor: (i) => dia(i.acordo!.criadoEm) },
  { titulo: "Parcelas", largura: 13, lado: "meio", valor: (i) => cel(i.acordo!.numeroParcelas, "inteiro") },
  dinheiro("Total negociado", (i) => i.valor, "moedaForte"),
  { titulo: "Situação", largura: 21, lado: "meio", valor: (i) => situacaoAcordo(i, i.acordo!) },
  DIAS,
  { titulo: "Enviado em", largura: 16, lado: "meio", valor: (i) => dia(i.acordo!.enviadoFinanceiroEm) },
  { titulo: "Lançado em", largura: 16, lado: "meio", valor: (i) => cel(i.acordo!.lancadoEm, "data") },
  { titulo: "Falta lançar em", largura: 21, valor: (i) => cel(nomesSistemas(i.acordo!.sistemasFaltando)) },
  { titulo: "O que está diferente", largura: 60, valor: (i) => cel(i.acordo!.divergencias.join(" / ")) },
];

const PAGAMENTOS: Coluna[] = [
  ...COLUNAS_CLIENTE,
  { titulo: "Loja", largura: 26, valor: (i) => cel(i.pag!.nome_da_loja) },
  { titulo: "Venda / título", largura: 17, valor: (i) => cel(i.pag!.venda == null ? null : String(i.pag!.venda)) },
  { titulo: "Parcela", largura: 12, lado: "meio", valor: (i) => cel(i.pag!.parcela, "inteiro") },
  { titulo: "Pago no app em", largura: 18, lado: "meio", valor: (i) => cel(i.pag!.pago_no_app_em, "data") },
  { titulo: "Registrado por", largura: 26, valor: (i) => cel(i.quem) },
  { titulo: "Forma", largura: 20, valor: (i) => cel(i.pag!.forma_pagamento) },
  dinheiro("Recebido no app", (i) => Number(i.pag!.recebido_app_atual ?? i.pag!.recebido_app)),
  dinheiro("Baixado na loja", (i) => Number(i.pag!.recebido_erp)),
  dinheiro("Falta baixar", (i) => (i.pendente ? i.valor : 0), "moedaForte"),
  {
    titulo: "Situação",
    largura: 21,
    lado: "meio",
    valor: (i) =>
      situacao(
        i,
        i.pendente ? "Sem baixa" : i.pag!.resolvido_em ? "Loja baixou" : "Corrigido no app",
        diasDesde(i.desde) > DIAS_PAGAMENTO_ATRASADO,
      ),
  },
  DIAS,
  { titulo: "Sistema", largura: 13, valor: (i) => cel(ERP_LABEL[i.pag!.erp] ?? i.pag!.erp) },
  { titulo: "Pedido à loja em", largura: 19, lado: "meio", valor: (i) => dia(i.pag!.enviado_loja_em) },
  { titulo: "Resolvido em", largura: 17, lado: "meio", valor: (i) => dia(i.pag!.resolvido_em) },
];

const situacaoCancelamento = (
  i: ItemExcel,
  l: LinhaDivergenciaCancelamento,
): Celula => {
  if (l.reaberta_em) return cel("Reaberta no app", "emDia");
  if (l.confirmado_em) return situacao(i, "Loja cancelou", false);
  if (!l.status_erp) return cel("Sem conferência", "emDia");
  return situacao(
    i,
    l.status_erp === "pago" ? "Paga na loja" : "Aberta na loja",
    diasDesde(i.desde) > DIAS_DIVERGENCIA_ATRASADA,
  );
};

const CANCELAMENTOS: Coluna[] = [
  ...COLUNAS_CLIENTE,
  { titulo: "Venda", largura: 14, valor: (i) => cel(String(i.div!.chave_venda)) },
  { titulo: "Parcelas", largura: 13, lado: "meio", valor: (i) => cel(i.div!.parcelas, "inteiro") },
  { titulo: "Cancelado em", largura: 17, lado: "meio", valor: (i) => dia(i.div!.cancelado_em) },
  { titulo: "Cancelado por", largura: 26, valor: (i) => cel(i.quem) },
  { titulo: "Motivo", largura: 50, valor: (i) => cel(i.div!.motivo) },
  dinheiro("Valor da venda em aberto", (i) => i.valor, "moedaForte"),
  { titulo: "Situação", largura: 21, lado: "meio", valor: (i) => situacaoCancelamento(i, i.div!) },
  DIAS,
  { titulo: "Sistema", largura: 13, valor: (i) => cel(i.div!.erp ? (ERP_LABEL[i.div!.erp] ?? i.div!.erp) : null) },
  { titulo: "Loja cancelou em", largura: 19, lado: "meio", valor: (i) => dia(i.div!.confirmado_em) },
  { titulo: "Reaberta em", largura: 16, lado: "meio", valor: (i) => dia(i.div!.reaberta_em) },
  { titulo: "Motivo da reabertura", largura: 50, valor: (i) => cel(i.div!.reaberta_motivo) },
];

export const excelAppSistemaLoja = (
  itens: ItemExcel[],
  secao: "pendentes" | "resolvidos",
): void => {
  const titulo =
    secao === "pendentes" ? "falta no sistema da loja" : "resolvidos";
  baixarExcel(
    [
      { nome: "Acordos", colunas: ACORDOS, itens: itens.filter((i) => i.acordo) },
      { nome: "Pagamentos", colunas: PAGAMENTOS, itens: itens.filter((i) => i.pag) },
      { nome: "Cancelamentos", colunas: CANCELAMENTOS, itens: itens.filter((i) => i.div) },
    ]
      .filter((a) => a.itens.length > 0)
      .map((a) =>
        abaTabela(a.nome, `${a.nome} · ${titulo}`, "App × Sistema da loja", a.colunas, a.itens),
      ),
    `app_x_sistema_da_loja_${secao}`,
  );
};
