import React, { useState } from "react";
import { CalendarClock, Check, ListChecks, Loader2, LockOpen } from "lucide-react";
import {
  cfgBtnPrimary,
  cfgBtnSecondary,
  ConfigHeader,
  ConfigSecao,
} from "../common/ConfigUi";
import SeletorData from "../common/SeletorData";
import { useTravasAgendamento } from "../../hooks/useTravasAgendamento";
import {
  liberacaoVigente,
  MAX_DIAS_LIBERACAO,
} from "../../config/travasAgendamento";
import {
  LIMITE_REMARCACOES,
  PRAZO_MAX_REMARCACAO_DIAS,
} from "../../config/reincidencia";
import { addDaysLocalStr, todayLocalStr } from "../../config/visitStatus";
import { formatDate } from "../../utils/formatters";

const fimDoMes = (): string => {
  const [y, m] = todayLocalStr().split("-").map(Number);
  return todayLocalStr(new Date(y, m, 0));
};

/** Opcao de escolha unica: o cartao inteiro e clicavel; circulo igual ao
 * MarcaSelecao do kit. */
const Opcao: React.FC<{
  marcada: boolean;
  titulo: string;
  descricao: string;
  desabilitada: boolean;
  onEscolher: () => void;
}> = ({ marcada, titulo, descricao, desabilitada, onEscolher }) => (
  <button
    type="button"
    role="radio"
    aria-checked={marcada}
    disabled={desabilitada}
    onClick={onEscolher}
    className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors disabled:opacity-60 ${
      marcada
        ? "border-teal-600 bg-teal-50 dark:bg-teal-900/20"
        : "border-gray-200 hover:border-teal-400 dark:border-dark-border"
    }`}
  >
    <span
      className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full border-2 ${
        marcada
          ? "border-teal-600 bg-teal-600 text-white"
          : "border-gray-300 bg-white text-transparent dark:border-dark-border dark:bg-dark-bg"
      }`}
    >
      <Check className="h-3 w-3" strokeWidth={3} />
    </span>
    <span className="min-w-0">
      <span className="block text-sm font-semibold text-gray-800 dark:text-dark-text">
        {titulo}
      </span>
      <span className="block text-xs text-gray-500 dark:text-dark-text-secondary">
        {descricao}
      </span>
    </span>
  </button>
);

type Permissao = "livre" | "gestor" | "nao";

const PERMISSAO: Record<Permissao, { texto: string; cor: string }> = {
  livre: {
    texto: "Livre",
    cor: "bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300",
  },
  gestor: {
    texto: "Pede ao gestor",
    cor: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
  },
  nao: {
    texto: "Não pode",
    cor: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
  },
};

const Selo: React.FC<{ valor: Permissao }> = ({ valor }) => (
  <span
    className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${PERMISSAO[valor].cor}`}
  >
    {PERMISSAO[valor].texto}
  </span>
);

interface Escolha {
  /** Dias programados obrigatorios (trava das Datas Programadas ligada). */
  obrigatorios: boolean;
  /** Liberacao ate YYYY-MM-DD; null = sem liberacao. */
  ate: string | null;
}

// Configuracoes > Agendamento. Dias programados (07/12/2026, migration
// 20261207000001) e "Liberar ate uma data" (10/12/2026, migration
// 20261210000001). Nada grava ao escolher: so no Salvar (pedido do usuario,
// 10/12). Opcoes com nome em vez de liga/desliga: "trava ligada" prendia e
// "liberacao ligada" soltava, e os dois sentidos juntos confundiam.
const ConfiguracaoAgendamento: React.FC = () => {
  const {
    datasProgramadas,
    liberadaAte,
    carregando,
    definirDatasProgramadas,
    definirLiberacao,
  } = useTravasAgendamento();
  // Mudancas ainda nao salvas; vazio = mostra o que esta valendo.
  const [rascunho, setRascunho] = useState<Partial<Escolha>>({});
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const salvo: Escolha = {
    obrigatorios: datasProgramadas,
    // Prazo vencido = sem liberacao.
    ate: liberacaoVigente(liberadaAte) ? liberadaAte : null,
  };
  const escolha: Escolha = { ...salvo, ...rascunho };
  const mudouDias = escolha.obrigatorios !== salvo.obrigatorios;
  const mudouLiberacao = escolha.ate !== salvo.ate;
  const mudou = mudouDias || mudouLiberacao;
  const travado = carregando || salvando;

  const mudar = (parte: Partial<Escolha>) => {
    setErro(null);
    setRascunho((r) => ({ ...r, ...parte }));
  };

  const descartar = () => {
    setErro(null);
    setRascunho({});
  };

  const salvar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      if (mudouDias) await definirDatasProgramadas(escolha.obrigatorios);
      if (mudouLiberacao) await definirLiberacao(escolha.ate);
      setRascunho({});
    } catch (e) {
      // O que ja gravou deixa de contar como mudanca; o resto segue pendente.
      const msg = (e as { message?: string } | null)?.message;
      setErro(msg || "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  // Quadro: `normal` e a regra do dia a dia; `liberado`, a das visitas ate a
  // data da liberacao.
  const regras: { acao: string; liberado: Permissao; normal: Permissao }[] = [
    {
      acao: "Agendar fora do dia programado",
      liberado: "livre",
      normal: escolha.obrigatorios ? "nao" : "livre",
    },
    {
      acao: "Remarcar para fora do dia programado",
      liberado: "livre",
      normal: escolha.obrigatorios ? "gestor" : "livre",
    },
    {
      acao: `Remarcar a mesma visita mais de ${LIMITE_REMARCACOES} vezes`,
      liberado: "livre",
      normal: "gestor",
    },
    {
      acao: `Remarcar para depois de ${PRAZO_MAX_REMARCACAO_DIAS} dias`,
      liberado: "nao",
      normal: "nao",
    },
  ];

  const cabecalho = (
    <ConfigHeader
      titulo="Agendamento"
      descricao="O que os cobradores podem fazer ao agendar e remarcar visitas."
    />
  );

  if (carregando) {
    return (
      <div className="space-y-4">
        {cabecalho}
        <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {cabecalho}

      <ConfigSecao
        icone={CalendarClock}
        titulo="Dias programados"
        descricao="Os dias de cada cidade, cadastrados em Acompanhamento de Visitas › Datas Programadas."
      >
        <div
          role="radiogroup"
          aria-label="Dias programados"
          className="grid gap-2 sm:grid-cols-2"
        >
          <Opcao
            marcada={escolha.obrigatorios}
            titulo="Obrigatórios"
            descricao="O cobrador externo só visita a cidade nos dias dela."
            desabilitada={travado}
            onEscolher={() => mudar({ obrigatorios: true })}
          />
          <Opcao
            marcada={!escolha.obrigatorios}
            titulo="Só sugestão"
            descricao="O cobrador externo escolhe qualquer dia."
            desabilitada={travado}
            onEscolher={() => mudar({ obrigatorios: false })}
          />
        </div>
      </ConfigSecao>

      <ConfigSecao
        icone={LockOpen}
        titulo="Período livre"
        descricao="Por um tempo, todos os cobradores agendam e remarcam sem pedir autorização."
      >
        <div
          role="radiogroup"
          aria-label="Período livre"
          className="grid gap-2 sm:grid-cols-2"
        >
          <Opcao
            marcada={!escolha.ate}
            titulo="Sem período livre"
            descricao="As regras normais valem sempre."
            desabilitada={travado}
            onEscolher={() => mudar({ ate: null })}
          />
          <Opcao
            marcada={!!escolha.ate}
            titulo="Livre até uma data"
            descricao="Depois dela, as regras normais voltam sozinhas."
            desabilitada={travado}
            onEscolher={() => {
              if (!escolha.ate) mudar({ ate: salvo.ate ?? fimDoMes() });
            }}
          />
        </div>
        {escolha.ate && (
          <div className="sm:w-56">
            <SeletorData
              campo
              valor={escolha.ate}
              onChange={(v) => {
                if (v && !travado) mudar({ ate: v });
              }}
              min={todayLocalStr()}
              max={addDaysLocalStr(todayLocalStr(), MAX_DIAS_LIBERACAO)}
              titulo="Livre até"
              ariaLabel="Livre até"
            />
          </div>
        )}
      </ConfigSecao>

      <ConfigSecao
        icone={ListChecks}
        titulo={
          mudou
            ? "Como vai ficar para o cobrador, depois de salvar"
            : "Como está para o cobrador"
        }
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-gray-500 dark:text-dark-text-secondary">
              <th className="pb-2 text-left font-semibold">
                <span className="sr-only">Ação</span>
              </th>
              {escolha.ate && (
                <th className="pb-2 pl-2 text-center font-semibold">
                  Visitas até {formatDate(escolha.ate)}
                </th>
              )}
              <th className="pb-2 pl-2 text-center font-semibold">
                {escolha.ate ? "Visitas depois dessa data" : "Regra normal"}
              </th>
            </tr>
          </thead>
          <tbody>
            {regras.map((r) => (
              <tr
                key={r.acao}
                className="border-t border-gray-100 dark:border-dark-border"
              >
                <td className="py-2 text-gray-800 dark:text-dark-text">
                  {r.acao}
                </td>
                {escolha.ate && (
                  <td className="py-2 pl-2 text-center">
                    <Selo valor={r.liberado} />
                  </td>
                )}
                <td className="py-2 pl-2 text-center">
                  <Selo valor={r.normal} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
          Cidade ou bairro sem dia cadastrado: qualquer dia. O gestor agenda e
          remarca livre.
        </p>
      </ConfigSecao>

      {(mudou || erro) && (
        <div className="sticky bottom-2 z-10 flex flex-col gap-3 rounded-2xl border border-amber-300 bg-white p-3 shadow-lg dark:bg-dark-bg-secondary sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <span className="font-semibold text-gray-800 dark:text-dark-text">
              Mudanças ainda não salvas
            </span>
            {erro && (
              <span role="alert" className="block text-xs text-red-600 dark:text-red-400">
                {erro}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className={`${cfgBtnSecondary} flex-1 sm:flex-none`}
              disabled={salvando}
              onClick={descartar}
            >
              Descartar
            </button>
            <button
              type="button"
              className={`${cfgBtnPrimary} flex-1 sm:flex-none`}
              disabled={salvando || !mudou}
              onClick={() => void salvar()}
            >
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              Salvar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default ConfiguracaoAgendamento;
