import React from "react";
import ListaRolavel from "./ListaRolavel";
import { formatCurrency, formatDate } from "../../utils/formatters";
import type { Periodicidade } from "../../filters/acordoCalculo";

// 22/12 (usuario): os cobradores liam a lista como um carne ("parcela 1 vence
// em 22/01, parcela 2 em 22/02..."), cada parcela com um valor. Cada linha e
// uma OPCAO: por isso a pergunta em cima, "10 parcelas de" por extenso, o mes
// em que termina (data com dia parece vencimento) e o quadro do escolhido.
// Uma so para a Simulacao e o Acordo.

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export interface OpcaoParcelamento {
  n: number;
  valor: number;
  /** Multa e juros do parcelamento somados no plano. */
  acrescimo: number;
  /** Vencimento da ultima parcela (YYYY-MM-DD). */
  ultima: string;
}

interface Props {
  opcoes: OpcaoParcelamento[];
  escolhida: number;
  onEscolher: (n: number) => void;
  periodicidade: Periodicidade;
  /** Botao da opcao marcada, para a tela rolar a lista ate ela. */
  marcadaRef: React.Ref<HTMLButtonElement>;
  /** Parcelas de verdade do plano, sem a entrada. Vazio = sem o quadro. */
  parcelas: { valor: number; data: string }[];
  /** Cor da tela: Simulacao em ambar, Acordo em indigo. */
  cor: "indigo" | "amber";
  /** Link a direita da pergunta (Outra quantidade). */
  acao?: React.ReactNode;
}

const CORES = {
  indigo: {
    linha: "bg-indigo-50 dark:bg-indigo-900/20",
    circulo: "border-indigo-600 bg-indigo-600",
    quadro: "border-indigo-200 bg-indigo-50 dark:border-indigo-900/40 dark:bg-indigo-900/20",
  },
  amber: {
    linha: "bg-amber-50 dark:bg-amber-900/20",
    circulo: "border-amber-600 bg-amber-600",
    quadro: "border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-900/20",
  },
};

const qtdParcelas = (n: number) => `${n} ${n === 1 ? "parcela" : "parcelas"}`;

// No diario, semanal e quinzenal varias opcoes terminam no mesmo mes: vai o dia.
const terminaEm = (data: string, periodicidade: Periodicidade) =>
  periodicidade === "mensal"
    ? `${MESES[Number(data.slice(5, 7)) - 1]}/${data.slice(0, 4)}`
    : formatDate(data);

const OpcoesParcelamento: React.FC<Props> = ({
  opcoes,
  escolhida,
  onEscolher,
  periodicidade,
  marcadaRef,
  parcelas,
  cor,
  acao,
}) => {
  const c = CORES[cor];
  const valores = parcelas.map((p) => p.valor);
  const menor = Math.min(...valores);
  const maior = Math.max(...valores);
  // Datas editadas a mao podem sair de ordem.
  const datas = parcelas.map((p) => p.data).sort();
  // Diferenca de centavos e so o arredondamento da divisao.
  const iguais = maior - menor < 1;

  return (
    <>
      <div className="mt-2.5 flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold text-gray-900 dark:text-dark-text">
          Em quantas vezes?{" "}
          <span className="hidden text-xs font-normal text-gray-500 dark:text-dark-text-secondary sm:inline">
            Escolha uma opção
          </span>
        </p>
        {acao}
      </div>
      <div className="mt-1.5 overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-dark-border dark:bg-dark-bg-secondary">
        {/* Linhas baixas com divisoria, altura fixa e seta de "tem mais"
            (03/12, padrao do Receber pagamento). Encolhe em tela baixa
            para a etapa nao rolar (22/12). */}
        <ListaRolavel className="max-h-[38vh] divide-y divide-gray-100 dark:divide-dark-border md:max-h-[clamp(5.2rem,calc(96vh-35.5rem),8.25rem)]">
          {opcoes.map((op) => {
            const on = op.n === escolhida;
            return (
              <li key={op.n}>
                <button
                  ref={on ? marcadaRef : undefined}
                  type="button"
                  onClick={() => onEscolher(op.n)}
                  aria-pressed={on}
                  className={`flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors md:py-2 ${
                    on ? c.linha : "hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                  }`}
                >
                  <span
                    className={`h-4 w-4 shrink-0 rounded-full border-2 ${on ? `${c.circulo} ring-2 ring-inset ring-white dark:ring-dark-bg` : "border-gray-300 dark:border-dark-border"}`}
                  />
                  {/* No celular o termino vai embaixo: lado a lado, umas
                      linhas quebravam e outras nao. */}
                  <span className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-center sm:gap-3">
                  <span className="min-w-0 flex-1 tabular-nums text-gray-900 dark:text-dark-text">
                    {qtdParcelas(op.n)} de{" "}
                    <strong className="whitespace-nowrap">{formatCurrency(op.valor)}</strong>
                    {op.acrescimo > 0 && (
                      <span className="block text-[11px] leading-tight text-amber-700 dark:text-amber-400">
                        + {formatCurrency(op.acrescimo)} de multa e juros do parcelamento
                      </span>
                    )}
                  </span>
                  <span className="whitespace-nowrap text-xs text-gray-500 dark:text-dark-text-secondary">
                    termina em {terminaEm(op.ultima, periodicidade)}
                  </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ListaRolavel>
      </div>
      {parcelas.length > 0 && (
        <div className={`mt-2 rounded-xl border px-3 py-2 text-sm tabular-nums text-gray-900 dark:text-dark-text ${c.quadro}`}>
          Escolhido:{" "}
          <strong>
            {qtdParcelas(parcelas.length)} de{" "}
            {iguais
              ? formatCurrency(valores[0])
              : `${formatCurrency(menor)} a ${formatCurrency(maior)}`}
          </strong>
          {/* Em tela baixa as datas ficam so no bloco ao lado. */}
          <span className="block text-xs text-gray-600 dark:text-dark-text-secondary baixa:!hidden">
            {parcelas.length === 1
              ? `vence em ${formatDate(datas[0])}`
              : `1ª em ${formatDate(datas[0])} · última em ${formatDate(datas[datas.length - 1])}`}
          </span>
        </div>
      )}
    </>
  );
};

export default OpcoesParcelamento;
