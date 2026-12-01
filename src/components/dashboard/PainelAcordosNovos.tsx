import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Handshake, Send } from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { USER_TYPE_LABELS } from "../../config/profiles";
import { UserType } from "../../types";
import {
  acordoFaltaEnviar,
  AcordoNovo,
  listarAcordosNovos,
} from "../../services/acordosNovos";
import { avisarPendenciasMudaram } from "../../services/pendenciasCorrecoes";
import AcordoDetailModal from "./AcordoDetailModal";

/**
 * Correcoes > Acordos novos (01/12): acordos dos ultimos 30 dias feitos por
 * cobradores, com quem fez, valor e se ja foi mandado ao financeiro. Clicar
 * abre o acordo; o gestor tambem pode marcar o envio (mandou ele mesmo).
 */
const PainelAcordosNovos: React.FC = () => {
  const { marcarAcordoEnviadoFinanceiro } = useCollection();
  const [lista, setLista] = useState<AcordoNovo[] | null>(null);
  const [erro, setErro] = useState("");
  const [soFaltando, setSoFaltando] = useState(true);
  const [aberto, setAberto] = useState<string | null>(null);
  const [marcando, setMarcando] = useState<string | null>(null);

  const carregar = useCallback(() => {
    setErro("");
    listarAcordosNovos(30)
      .then(setLista)
      .catch((e) => {
        console.error("Erro ao listar acordos novos:", e);
        setErro("Não foi possível carregar os acordos novos.");
        setLista([]);
      });
  }, []);
  useEffect(() => {
    carregar();
  }, [carregar]);

  const faltando = (lista ?? []).filter(acordoFaltaEnviar);
  const visiveis = soFaltando ? faltando : (lista ?? []);

  const marcar = async (id: string) => {
    setMarcando(id);
    try {
      await marcarAcordoEnviadoFinanceiro(id);
      avisarPendenciasMudaram();
      carregar();
    } catch (e) {
      console.error("Erro ao marcar envio:", e);
      setErro("Não foi possível marcar o envio.");
    } finally {
      setMarcando(null);
    }
  };

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-gray-900 dark:text-dark-text flex items-center gap-2">
            <Handshake className="h-4 w-4 text-amber-600" />
            Acordos novos dos cobradores
          </h3>
          <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
            Últimos 30 dias. O cobrador manda o acordo ao financeiro, que
            lança no sistema da loja.
          </p>
        </div>
        <div className="inline-flex gap-0.5 rounded-lg bg-gray-100 dark:bg-dark-bg p-0.5">
          {[
            { v: true, rotulo: `Falta enviar (${faltando.length})` },
            { v: false, rotulo: `Todos (${lista?.length ?? 0})` },
          ].map((o) => (
            <button
              key={String(o.v)}
              type="button"
              onClick={() => setSoFaltando(o.v)}
              className={`px-3 py-1.5 rounded-md text-sm font-semibold ${
                soFaltando === o.v
                  ? "bg-white dark:bg-dark-bg-secondary text-blue-600 shadow-sm"
                  : "text-gray-600 dark:text-dark-text-secondary"
              }`}
            >
              {o.rotulo}
            </button>
          ))}
        </div>
      </div>

      {erro && <p className="text-sm text-red-600">{erro}</p>}
      {lista === null ? (
        <p className="py-6 text-center text-sm text-gray-500 animate-pulse">
          Carregando…
        </p>
      ) : visiveis.length === 0 ? (
        <p className="py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          {soFaltando
            ? "Nenhum acordo esperando envio ao financeiro."
            : "Nenhum acordo de cobrador nos últimos 30 dias."}
        </p>
      ) : (
        <div className="divide-y divide-gray-100 dark:divide-dark-border">
          {visiveis.map((a) => {
            const falta = acordoFaltaEnviar(a);
            return (
              <div
                key={a.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5"
              >
                <button
                  type="button"
                  onClick={() => setAberto(a.id)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate font-semibold text-gray-900 dark:text-dark-text">
                    {a.clienteNome ?? a.clienteDocumento}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-dark-text-secondary">
                    {a.autorNome}
                    {a.autorTipo &&
                      ` · ${USER_TYPE_LABELS[a.autorTipo as UserType] ?? a.autorTipo}`}{" "}
                    · {formatDate(a.criadoEm)} · {a.numeroParcelas} parcela(s)
                    {a.status !== "ativo" && ` · ${a.status}`}
                  </div>
                </button>
                <span className="tabular-nums font-semibold text-gray-900 dark:text-dark-text">
                  {formatCurrency(a.valorNegociado)}
                </span>
                {a.enviadoFinanceiroEm ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-50 dark:bg-green-900/20 px-2 py-0.5 text-[11px] font-semibold text-green-700 dark:text-green-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Enviado {formatDate(a.enviadoFinanceiroEm)}
                  </span>
                ) : falta ? (
                  <span className="inline-flex items-center gap-2">
                    <span className="rounded-full bg-amber-50 dark:bg-amber-900/20 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                      Falta enviar
                    </span>
                    <button
                      type="button"
                      onClick={() => void marcar(a.id)}
                      disabled={marcando === a.id}
                      title="Marcar como enviado ao financeiro"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Marcar enviado
                    </button>
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {aberto && (
        <AcordoDetailModal
          acordoId={aberto}
          onClose={() => {
            setAberto(null);
            carregar();
          }}
        />
      )}
    </div>
  );
};

export default PainelAcordosNovos;
