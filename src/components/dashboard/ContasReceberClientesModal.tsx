import React, { useMemo } from "react";
import { supabase } from "../../lib/supabase";
import {
  clientesDosLancamentos,
  LancamentoCobrador,
} from "../../filters/resumoEmpresa";
import { useConsultaCache } from "../../hooks/useInadimplenciaHistorico";
import { useChequesACair } from "../../hooks/useChequesACair";
import { useJurosPagos } from "../../hooks/useJurosPagos";
import { Modal } from "../Modal";
import { ListaClientesRecebido } from "./ClientesRecebidoModal";

// Clicar num valor do Contas a receber abre os clientes que somam aquele
// valor (item 167, 23/12), na mesma lista do Recebido. A aba nao carrega a
// base, entao vem da RPC contas_receber_clientes (migration 20261223000001),
// com as mesmas regras de contas_receber_periodo.

/** Colunas com valor em dinheiro (as de % nao tem lista). */
export type ColunaClientes =
  | "titulo"
  | "pago"
  | "cheque"
  | "a_receber"
  | "entrou"
  | "no_dia"
  | "ant_mes"
  | "ant_fora"
  | "atr_mes"
  | "atr_fora"
  | "atrasados"
  /** O mesmo que "entrou", so com quem pagou juros (item 171). */
  | "juros"
  /** Cheques a cair, pela data do cheque (item 172). */
  | "cheque_mes"
  /** Recebido por faixa de atraso (0 = em dia; senao, 1o dia da faixa). */
  | `faixa_${number}`;

export interface SelecaoClientes {
  coluna: ColunaClientes;
  /** Nome da coluna, como na tabela. */
  nome: string;
  de: string;
  ate: string;
  /** "dez/26", "21/12 seg"... */
  periodo: string;
}

export interface LinhaClientes {
  documento: string;
  cliente: string | null;
  loja: string;
  /** Empresa no Ciclone (1 ou 2); null fora da Focco. */
  empresa?: number | null;
  razao_social?: string | null;
  codigo?: string | null;
  cobrador: string;
  dia: string;
  /** So em a_receber: ja venceu. */
  vencida: boolean | null;
  valor: number;
}

/** Colunas de titulo: a data e a do vencimento, nao a do pagamento. */
const ROTULO_VALOR: Partial<Record<ColunaClientes, string>> = {
  titulo: "Título",
  pago: "Já pago",
  cheque: "Em cheque",
  cheque_mes: "Cheque",
  a_receber: "A receber",
};

const SEM_NOMES = new Map<string, string>();
const chaveLista = (l: string[] | null) => (l ? [...l].sort().join(",") : "*");

const ContasReceberClientesModal: React.FC<{
  selecao: SelecaoClientes;
  lojas: string[] | null;
  cobradores: string[] | null;
  nomeCobrador: Map<string, string>;
  onClose: () => void;
}> = ({ selecao, lojas, cobradores, nomeCobrador, onClose }) => {
  const { nome, de, ate, periodo } = selecao;
  const soJuros = selecao.coluna === "juros";
  const coluna = soJuros ? "entrou" : selecao.coluna;
  const porCheque = coluna === "cheque_mes";
  const cheques = useChequesACair(lojas, cobradores, porCheque);
  const consulta = useConsultaCache<LinhaClientes[]>(
    `contasReceberClientes|${coluna}|${de}|${ate}|${chaveLista(lojas)}|${chaveLista(cobradores)}`,
    async () => {
      const { data, error } = await supabase.rpc("contas_receber_clientes", {
        p_coluna: coluna,
        p_de: de,
        p_ate: ate,
        ...(lojas ? { p_lojas: lojas } : {}),
        ...(cobradores ? { p_cobradores: cobradores } : {}),
      });
      if (error) throw error;
      return (data ?? []) as unknown as LinhaClientes[];
    },
    !porCheque,
    "Erro ao buscar os clientes do contas a receber:",
  );
  const erro = porCheque ? cheques.erro : consulta.erro;
  const dados = useMemo(
    () =>
      porCheque
        ? cheques.dados?.filter((l) => l.dia >= de && l.dia <= ate)
        : consulta.dados,
    [porCheque, cheques.dados, consulta.dados, de, ate],
  );
  // As colunas de titulo sao pelo vencimento: juros so nas de pagamento.
  const temJuros = !ROTULO_VALOR[coluna];
  const juros = useJurosPagos(coluna, de, ate, lojas, cobradores, temJuros);
  const carregandoJuros = temJuros && !juros.dados && !juros.erro;
  const linhas = useMemo(() => {
    const clientes = clientesDosLancamentos(
      [
        ...(dados ?? []).map(
          (l): LancamentoCobrador => ({
            documento: l.documento,
            nome: l.cliente ?? undefined,
            razaoSocial: l.razao_social ?? undefined,
            codigo: l.codigo ?? undefined,
            // Focco: Loja 1 e Loja 2 viram lojas distintas na coluna, no
            // filtro e na busca (item 169).
            loja: l.empresa ? `${l.loja} · Loja ${l.empresa}` : l.loja,
            collectorId: l.cobrador,
            dia: l.dia,
            valor: Number(l.valor) || 0,
            origem:
              l.vencida === null
                ? undefined
                : l.vencida
                  ? "vencido"
                  : "a vencer",
          }),
        ),
        ...(temJuros ? (juros.dados ?? []) : []).map(
          (l): LancamentoCobrador => ({
            documento: l.documento,
            nome: l.cliente ?? undefined,
            razaoSocial: l.razao_social ?? undefined,
            codigo: l.codigo ?? undefined,
            loja: l.empresa ? `${l.loja} · Loja ${l.empresa}` : l.loja,
            collectorId: l.cobrador,
            dia: l.dia,
            valor: 0,
            juros: Number(l.juros) || 0,
          }),
        ),
      ],
      SEM_NOMES,
    );
    return soJuros ? clientes.filter((c) => (c.juros ?? 0) > 0.005) : clientes;
  }, [dados, juros.dados, temJuros, soJuros]);
  // Um dia so: a data completa vem na frente ("23/12/2026 · ...").
  const titulo =
    de === ate
      ? `${de.split("-").reverse().join("/")} · ${nome}`
      : `${nome} · ${periodo}`;
  const rotuloValor = ROTULO_VALOR[coluna];

  if (!dados || carregandoJuros) {
    return (
      <Modal isOpen onClose={onClose} title={titulo} size="5xl" tallHeight>
        <div
          className={`px-6 py-12 text-center text-sm ${
            erro
              ? "text-red-700 dark:text-red-300"
              : "text-gray-500 dark:text-dark-text-secondary"
          }`}
        >
          {erro
            ? "Não foi possível carregar os clientes. Feche e tente de novo."
            : "Carregando…"}
        </div>
      </Modal>
    );
  }
  return (
    <ListaClientesRecebido
      titulo={titulo}
      linhas={linhas}
      nomeCobrador={nomeCobrador}
      rotuloDia={
        porCheque ? "Cai em" : rotuloValor ? "Vence em" : undefined
      }
      rotuloValor={rotuloValor}
      onClose={onClose}
    />
  );
};

export default ContasReceberClientesModal;
