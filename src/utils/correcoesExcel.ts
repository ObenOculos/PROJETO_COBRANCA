import { GRUPO_CHEQUE_LABEL, GrupoCheque } from "../config/cheque";
import { MOTIVO_CASO_LABEL } from "../config/reincidencia";
import { ClientBalanceSplit } from "../filters/clientStatus";
import { Database } from "../types/database.types";
import { ChequePreDatado, LinhaPainelCheque } from "./cheques";
import { diasDesde } from "./listaGestor";
import {
  abaTabela,
  baixarExcel,
  Coluna,
  data,
  dinheiro,
  inteiro,
  texto,
} from "./tabelaExcel";

// Excel das subabas de Correções (30/12). App × Sistema da loja tem o dele em
// appSistemaLojaExcel. Saldo sempre em Vencido × A vencer.

type NomeDe = (id: string | null) => string;

export const excelCheques = (
  linhas: LinhaPainelCheque[],
  rotulo: string,
  nome: NomeDe,
): void => {
  const colunas: Coluna<LinhaPainelCheque>[] = [
    texto("Cliente", 40, (l) => l.cliente, "textoForte"),
    texto("CPF/CNPJ", 20, (l) => l.documento, "apagado"),
    texto("Código", 12, (l) => l.codigo_cliente_erp),
    texto("Loja", 26, (l) => l.loja),
    texto("Situação", 24, (l) => GRUPO_CHEQUE_LABEL[l.grupo as GrupoCheque]),
    inteiro("Cheques", (l) => l.cheques_qtd),
    dinheiro("Valor em cheques", (l) => Number(l.cheques_valor) || 0, "moedaForte"),
    data("Cheque mais antigo", (l) => l.cheque_venc_mais_antigo),
    inteiro("Dias vencido", (l) => l.dias_cheque_vencido),
    dinheiro("Vencido", (l) => Number(l.vencido) || 0),
    dinheiro("A vencer", (l) => Number(l.a_vencer) || 0),
    texto("Marcado por", 26, (l) => (l.marcado_em ? nome(l.marcado_por) || "Gestor" : null)),
    data("Marcado em", (l) => l.marcado_em),
    texto("Motivo", 50, (l) => l.motivo),
    data("Última baixa em cheque", (l) => l.ultima_baixa_cheque),
    texto("Cobrador atual", 26, (l) => nome(l.cobrador_atual)),
    texto("Saiu da carteira de", 26, (l) => nome(l.saiu_de)),
    data("Saiu em", (l) => l.saiu_em),
  ];
  baixarExcel(
    [abaTabela("Cheques", rotulo, "Clientes em condição de cheque", colunas, linhas)],
    rotulo === "Para decidir" ? "cheques_para_decidir" : "cheques_acompanhar",
  );
};

export const excelChequesPreDatados = (
  linhas: ChequePreDatado[],
  rotulo: string,
  situacao: string,
): void => {
  const colunas: Coluna<ChequePreDatado>[] = [
    data("Data do cheque", (c) => c.data_cheque),
    texto("Cliente", 40, (c) => c.cliente, "textoForte"),
    texto("CPF/CNPJ", 20, (c) => c.documento, "apagado"),
    texto("Código", 12, (c) => c.codigo_cliente_erp),
    texto("Loja", 26, (c) => c.loja),
    texto("Títulos", 24, (c) => c.titulos),
    dinheiro("Valor", (c) => Number(c.valor) || 0, "moedaForte"),
    texto("Observação", 50, (c) => c.observacao),
    ...(situacao === "voltou"
      ? [
          texto<ChequePreDatado>("Marcado por", 26, (c) => c.marcado_por),
          data<ChequePreDatado>("Marcado em", (c) => c.marcado_em),
          texto<ChequePreDatado>("Motivo", 50, (c) => c.motivo),
        ]
      : []),
  ];
  baixarExcel(
    [abaTabela("Cheques pré-datados", rotulo, "Cheques pré-datados", colunas, linhas)],
    `cheques_pre_datados_${situacao}`,
  );
};

export interface DescontoExcel {
  cliente: string;
  documento: string;
  data: string | null;
  loja: string | null;
  origem: string;
  quem: string;
  emNomeDe: string | null;
  pago: number;
  desconto: number;
  observacao: string | null;
}

export const excelDescontos = (linhas: DescontoExcel[], mes: string): void => {
  const [ano, m] = mes.split("-");
  const colunas: Coluna<DescontoExcel>[] = [
    data("Data", (l) => l.data),
    texto("Cliente", 40, (l) => l.cliente, "textoForte"),
    texto("CPF/CNPJ", 20, (l) => l.documento, "apagado"),
    texto("Loja", 26, (l) => l.loja),
    texto("Origem", 24, (l) => l.origem),
    texto("Quem deu", 26, (l) => l.quem),
    texto("Em nome de", 26, (l) => l.emNomeDe),
    dinheiro("Pagou", (l) => l.pago),
    dinheiro("Desconto", (l) => l.desconto, "moedaForte"),
    {
      titulo: "% do desconto",
      largura: 18,
      lado: "direita",
      valor: (l) => ({
        v: l.desconto + l.pago > 0 ? l.desconto / (l.desconto + l.pago) : 0,
        e: "percentual",
      }),
    },
    texto("Observação", 60, (l) => l.observacao),
  ];
  baixarExcel(
    [abaTabela("Descontos", `Descontos concedidos · ${m}/${ano}`, "Descontos", colunas, linhas)],
    `descontos_${mes}`,
  );
};

type Caso = Database["public"]["Tables"]["casos_gestor"]["Row"];
const DECISAO_CASO: Record<string, string> = {
  spc: "SPC",
  encerrado: "Encerrado pelo sistema",
  recusado: "Recusado",
  mantido: "Mantido",
};

export const excelReincidentes = (
  casos: Caso[],
  secao: "analise" | "decididos",
  nome: NomeDe,
  info: Map<string, { saldo: ClientBalanceSplit; atraso: number; loja: string | null }>,
): void => {
  const v = (c: Caso) => info.get(c.documento);
  const colunas: Coluna<Caso>[] = [
    texto("Cliente", 40, (c) => c.cliente_nome, "textoForte"),
    texto("CPF/CNPJ", 20, (c) => c.documento, "apagado"),
    texto("Cobrador", 26, (c) => nome(c.collector_id)),
    texto("Motivo", 30, (c) => MOTIVO_CASO_LABEL[c.motivo] ?? c.motivo),
    inteiro("Vezes", (c) => c.quantidade),
    ...(secao === "analise"
      ? [
          texto<Caso>("Loja", 26, (c) => v(c)?.loja ?? null),
          dinheiro<Caso>("Vencido", (c) => v(c)?.saldo.vencido ?? 0, "moedaForte"),
          dinheiro<Caso>("A vencer", (c) => v(c)?.saldo.aVencer ?? 0),
          inteiro<Caso>("Dias de atraso", (c) => v(c)?.atraso ?? null),
          inteiro<Caso>("Dias esperando", (c) => diasDesde(c.criado_em)),
        ]
      : []),
    data("Último registro", (c) => c.atualizado_em),
    data("Nova data pedida", (c) => c.nova_data),
    texto("Observação", 50, (c) => c.observacao),
    ...(secao === "decididos"
      ? [
          texto<Caso>("Decisão", 24, (c) => DECISAO_CASO[c.status] ?? c.status),
          data<Caso>("Decidido em", (c) => c.decidido_em),
          texto<Caso>("Decidido por", 26, (c) =>
            c.status === "encerrado" ? "Sistema" : nome(c.decidido_por) || "Gestor",
          ),
          texto<Caso>("Observação do gestor", 50, (c) => c.observacao_gestor),
        ]
      : []),
  ];
  baixarExcel(
    [
      abaTabela(
        "Reincidentes",
        secao === "analise" ? "Reincidentes em análise" : "Reincidentes decididos",
        "Clientes reincidentes",
        colunas,
        casos,
      ),
    ],
    `reincidentes_${secao}`,
  );
};

export interface PedidoExcel {
  tipo: "credito" | "estorno" | "desconto" | "prazo";
  cliente: string;
  documento: string;
  cobrador: string;
  pedidoEm: string;
  detalhe: string;
  /** "5%" ou "10 meses" quando o pedido nao e em dinheiro. */
  pedido: string | null;
  valor: number;
  motivo: string;
  /** null = em analise. */
  resultado: string | null;
  decididoEm: string | null;
  decididoPor: string | null;
  resposta: string | null;
}

const PEDIDOS: { tipo: PedidoExcel["tipo"]; aba: string; valor: string }[] = [
  { tipo: "credito", aba: "Crédito", valor: "Crédito" },
  { tipo: "estorno", aba: "Estorno", valor: "Valor do estorno" },
  { tipo: "desconto", aba: "Desconto", valor: "Desconto pedido" },
  { tipo: "prazo", aba: "Prazo", valor: "Total do acordo" },
];

/** Uma aba por tipo: somar credito com estorno nao diria nada. */
export const excelPedidos = (
  pedidos: PedidoExcel[],
  secao: "analise" | "decididos",
): void => {
  baixarExcel(
    PEDIDOS.flatMap(({ tipo, aba, valor }) => {
      const itens = pedidos.filter((p) => p.tipo === tipo);
      if (!itens.length) return [];
      const colunas: Coluna<PedidoExcel>[] = [
        texto("Cliente", 40, (p) => p.cliente, "textoForte"),
        texto("CPF/CNPJ", 20, (p) => p.documento, "apagado"),
        texto("Cobrador", 26, (p) => p.cobrador),
        data("Pedido em", (p) => p.pedidoEm),
        ...(tipo === "desconto" || tipo === "prazo"
          ? [texto<PedidoExcel>("Pediu", 14, (p) => p.pedido)]
          : []),
        dinheiro(valor, (p) => p.valor, "moedaForte"),
        texto("Detalhe", 70, (p) => p.detalhe),
        texto("Motivo", 50, (p) => p.motivo),
        ...(secao === "analise"
          ? [inteiro<PedidoExcel>("Dias esperando", (p) => diasDesde(p.pedidoEm))]
          : [
              texto<PedidoExcel>("Resultado", 36, (p) => p.resultado),
              data<PedidoExcel>("Decidido em", (p) => p.decididoEm),
              texto<PedidoExcel>("Decidido por", 26, (p) => p.decididoPor),
              texto<PedidoExcel>("Resposta", 50, (p) => p.resposta),
            ]),
      ];
      return [
        abaTabela(
          aba,
          `${aba} · ${secao === "analise" ? "em análise" : "decididos"}`,
          "Pedidos dos cobradores",
          colunas,
          itens,
        ),
      ];
    }),
    `pedidos_${secao}`,
  );
};
