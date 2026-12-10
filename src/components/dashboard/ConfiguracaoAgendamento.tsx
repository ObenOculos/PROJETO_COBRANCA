import React, { useState } from "react";
import { CalendarClock, Loader2, LockOpen } from "lucide-react";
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
import { LIMITE_REMARCACOES } from "../../config/reincidencia";
import { addDaysLocalStr, todayLocalStr } from "../../config/visitStatus";
import { formatDate } from "../../utils/formatters";

const fimDoMes = (): string => {
  const [y, m] = todayLocalStr().split("-").map(Number);
  return todayLocalStr(new Date(y, m, 0));
};

const Situacao: React.FC<{
  cor: string;
  texto: string;
  ocupado: boolean;
}> = ({ cor, texto, ocupado }) => (
  <div className="flex items-center gap-2 text-sm font-semibold">
    {ocupado ? (
      <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
    ) : (
      <span className={`inline-block h-2.5 w-2.5 rounded-full ${cor}`} />
    )}
    <span className="text-gray-800 dark:text-dark-text">{texto}</span>
  </div>
);

// Configuracoes > Agendamento. Trava das Datas Programadas (07/12/2026,
// migration 20261207000001) e "Liberar ate uma data" (10/12/2026, migration
// 20261210000001), que solta as travas e volta sozinha no fim do prazo.
const ConfiguracaoAgendamento: React.FC = () => {
  const {
    datasProgramadas: ligada,
    liberadaAte,
    carregando,
    definirDatasProgramadas,
    definirLiberacao,
  } = useTravasAgendamento();
  const [salvando, setSalvando] = useState<"trava" | "liberacao" | null>(null);
  const [erro, setErro] = useState<{
    onde: "trava" | "liberacao";
    msg: string;
  } | null>(null);
  // Data escolhida e ainda nao salva; null = mostra a vigente.
  const [rascunho, setRascunho] = useState<string | null>(null);

  const vigente = liberacaoVigente(liberadaAte);
  const dataCampo =
    rascunho ?? (vigente && liberadaAte ? liberadaAte : fimDoMes());
  const ocupado = carregando || salvando !== null;

  const salvar = async (
    onde: "trava" | "liberacao",
    acao: () => Promise<void>,
  ) => {
    setSalvando(onde);
    setErro(null);
    try {
      await acao();
      if (onde === "liberacao") setRascunho(null);
    } catch (e) {
      const msg = (e as { message?: string } | null)?.message;
      setErro({ onde, msg: msg || "Não foi possível salvar." });
    } finally {
      setSalvando(null);
    }
  };

  const mensagemErro = (onde: "trava" | "liberacao") =>
    erro?.onde === onde && (
      <div className="text-xs text-red-600 dark:text-red-400">{erro.msg}</div>
    );

  return (
    <div className="space-y-4">
      <ConfigHeader
        titulo="Agendamento"
        descricao="Regras do agendamento e da remarcação feitos pelos cobradores."
      />

      <ConfigSecao
        icone={LockOpen}
        titulo="Liberar até uma data"
        descricao="Solta as travas para todos os cobradores por um período. No fim do prazo elas voltam sozinhas."
      >
        <Situacao
          cor={vigente ? "bg-amber-500" : "bg-green-500"}
          texto={
            vigente
              ? `Liberado até ${formatDate(liberadaAte)}`
              : "Sem liberação: travas valendo"
          }
          ocupado={carregando || salvando === "liberacao"}
        />
        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
          <div className="sm:w-56">
            <SeletorData
              campo
              valor={dataCampo}
              onChange={setRascunho}
              min={todayLocalStr()}
              max={addDaysLocalStr(todayLocalStr(), MAX_DIAS_LIBERACAO)}
              titulo="Liberar até"
              ariaLabel="Liberar até"
            />
          </div>
          <button
            type="button"
            className={cfgBtnPrimary}
            disabled={ocupado || (vigente && dataCampo === liberadaAte)}
            onClick={() =>
              void salvar("liberacao", () => definirLiberacao(dataCampo))
            }
          >
            {vigente ? "Mudar a data" : "Liberar"}
          </button>
          {vigente && (
            <button
              type="button"
              className={cfgBtnSecondary}
              disabled={ocupado}
              onClick={() =>
                void salvar("liberacao", () => definirLiberacao(null))
              }
            >
              Encerrar agora
            </button>
          )}
        </div>
        <ul className="space-y-1 text-xs text-gray-600 dark:text-dark-text-secondary list-disc pl-4">
          <li>
            Visitas até essa data: qualquer dia, e remarcar mais de{" "}
            {LIMITE_REMARCACOES} vezes sem pedir autorização.
          </li>
          <li>Visitas depois dessa data: seguem as travas normais.</li>
          <li>O limite de 60 dias para remarcar continua.</li>
        </ul>
        {mensagemErro("liberacao")}
      </ConfigSecao>

      <ConfigSecao
        icone={CalendarClock}
        titulo="Trava das Datas Programadas"
        descricao="Datas cadastradas em Acompanhamento de Visitas › Datas Programadas."
        acoes={
          <button
            type="button"
            role="switch"
            aria-checked={ligada}
            onClick={() =>
              void salvar("trava", () => definirDatasProgramadas(!ligada))
            }
            disabled={ocupado}
            title={ligada ? "Desligar a trava" : "Ligar a trava"}
            className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
              ligada ? "bg-blue-600" : "bg-gray-300 dark:bg-dark-border"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                ligada ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        }
      >
        <Situacao
          cor={
            !ligada ? "bg-gray-400" : vigente ? "bg-amber-500" : "bg-green-500"
          }
          texto={
            !ligada
              ? "Desligada"
              : vigente
                ? `Ligada, mas liberada até ${formatDate(liberadaAte)}`
                : "Ligada"
          }
          ocupado={carregando || salvando === "trava"}
        />
        <ul className="space-y-1 text-xs text-gray-600 dark:text-dark-text-secondary list-disc pl-4">
          {ligada ? (
            <>
              <li>Agendar: só nos dias cadastrados da cidade/bairro do cliente.</li>
              <li>Remarcar fora desses dias: vai para o gestor autorizar (Pedidos › Reincidentes).</li>
            </>
          ) : (
            <li>As datas cadastradas só sugerem o dia; o cobrador escolhe qualquer data.</li>
          )}
          <li>Cidade/bairro sem dia cadastrado: livre.</li>
          <li>O gestor agenda e remarca livre.</li>
        </ul>
        {mensagemErro("trava")}
      </ConfigSecao>
    </div>
  );
};

export default ConfiguracaoAgendamento;
