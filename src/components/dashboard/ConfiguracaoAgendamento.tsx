import React, { useState } from "react";
import { CalendarClock, Loader2 } from "lucide-react";
import { ConfigHeader, ConfigSecao } from "../common/ConfigUi";
import { useTravaDatasProgramadas } from "../../hooks/useTravaDatasProgramadas";

// Configuracoes > Agendamento (07/12/2026). Liga/desliga a trava das Datas
// Programadas (migration 20261207000001).
const ConfiguracaoAgendamento: React.FC = () => {
  const { ligada, carregando, definir } = useTravaDatasProgramadas();
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const alternar = async () => {
    setSalvando(true);
    setErro(null);
    try {
      await definir(!ligada);
    } catch (e) {
      const msg = (e as { message?: string } | null)?.message;
      setErro(msg || "Não foi possível salvar.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="space-y-4">
      <ConfigHeader
        titulo="Agendamento"
        descricao="Regras do agendamento de visitas do cobrador externo."
      />
      <ConfigSecao
        icone={CalendarClock}
        titulo="Trava das Datas Programadas"
        descricao="Datas cadastradas em Acompanhamento de Visitas › Datas Programadas."
        acoes={
          <button
            type="button"
            role="switch"
            aria-checked={ligada}
            onClick={() => void alternar()}
            disabled={carregando || salvando}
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
        <div className="flex items-center gap-2 text-sm font-semibold">
          {carregando || salvando ? (
            <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
          ) : (
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                ligada ? "bg-green-500" : "bg-gray-400"
              }`}
            />
          )}
          <span className="text-gray-800 dark:text-dark-text">
            {ligada ? "Ligada" : "Desligada"}
          </span>
        </div>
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
        {erro && (
          <div className="text-xs text-red-600 dark:text-red-400">{erro}</div>
        )}
      </ConfigSecao>
    </div>
  );
};

export default ConfiguracaoAgendamento;
