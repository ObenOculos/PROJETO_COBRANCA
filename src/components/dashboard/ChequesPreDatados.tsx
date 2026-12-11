import React, { useCallback, useEffect, useState } from "react";
import { Loader2, Undo2 } from "lucide-react";
import Pagination from "../common/Pagination";
import { formatCurrency } from "../../utils/formatters";
import { pilulaFiltro } from "../../utils/listaGestor";
import {
  ChequePreDatado,
  carregarChequesPreDatados,
  marcarChequeVoltou,
  mensagemErroCheque,
} from "../../utils/cheques";

// Item 140: cheques que o financeiro baixou um a um no Ciclone, na data de
// cada um. Ate a data, "a compensar"; depois contam como recebidos sozinhos.
// O Ciclone nao avisa quando um cheque volta: aqui o gestor marca, e na
// proxima atualizacao o valor volta para a cobranca (cheque_devolucoes, so
// INSERT; migration 20261211000004).

type Situacao = "a_compensar" | "entrou" | "voltou";

const ABAS: { id: Situacao; rotulo: string }[] = [
  { id: "a_compensar", rotulo: "A compensar" },
  { id: "entrou", rotulo: "Já entraram (90 dias)" },
  { id: "voltou", rotulo: "Voltaram" },
];
const POR_PAGINA = 5;

const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

interface Props {
  onAbrirFicha: (documento: string) => void;
  fichaPendente: string | null;
}

const ChequesPreDatados: React.FC<Props> = ({ onAbrirFicha, fichaPendente }) => {
  const [cheques, setCheques] = useState<ChequePreDatado[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Situacao>("a_compensar");
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  const [gravando, setGravando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setCheques(await carregarChequesPreDatados());
      setErro(null);
    } catch (e) {
      console.error("Erro ao carregar os cheques pré-datados:", e);
      setErro(mensagemErroCheque(e));
      setCheques([]);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const daAba = (s: Situacao) => (cheques ?? []).filter((c) => c.situacao === s);
  const abrir = (baixa: string | null) => {
    setAberto(baixa);
    setMotivo("");
    setErro(null);
  };

  const confirmar = async (c: ChequePreDatado) => {
    if (motivo.trim().length < 3) {
      setErro("Escreva o motivo (mínimo 3 letras).");
      return;
    }
    setGravando(true);
    try {
      await marcarChequeVoltou(c.baixa, c.situacao !== "voltou", motivo);
      abrir(null);
      await carregar();
    } catch (e) {
      setErro(mensagemErroCheque(e));
    } finally {
      setGravando(false);
    }
  };

  // Sem cheque nenhum (ou carregando): nao ocupa a tela.
  if (!cheques || (cheques.length === 0 && !erro)) return null;

  // Mais novo primeiro no que ja passou; a compensar, o proximo primeiro.
  const lista = aba === "a_compensar" ? daAba(aba) : daAba(aba).reverse();
  const total = daAba("a_compensar").reduce((s, c) => s + Number(c.valor), 0);

  return (
    <section className="rounded-xl border border-gray-200 dark:border-dark-border p-3 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-800 dark:text-dark-text">
          Cheques pré-datados
        </h3>
        <span className="text-sm text-gray-500 dark:text-dark-text-secondary">
          <strong className="text-gray-900 dark:text-dark-text tabular-nums">
            {formatCurrency(total)}
          </strong>{" "}
          a compensar
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {ABAS.map((a) => (
          <button
            key={a.id}
            className={pilulaFiltro(aba === a.id)}
            onClick={() => {
              setAba(a.id);
              setPagina(1);
              abrir(null);
            }}
          >
            {a.rotulo}
            <span className="opacity-70">{daAba(a.id).length}</span>
          </button>
        ))}
      </div>
      {erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}
      {lista.length === 0 ? (
        <p className="py-3 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Nenhum cheque nesta lista.
        </p>
      ) : (
        <div className="divide-y divide-gray-100 dark:divide-dark-border/40">
          {lista
            .slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA)
            .map((c) => {
              const voltou = c.situacao === "voltou";
              return (
                <div key={c.baixa} className="py-2 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="w-20 text-sm font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                      {dataBR(c.data_cheque)}
                    </span>
                    <div className="min-w-0 flex-1 basis-40">
                      <button
                        onClick={() => onAbrirFicha(c.documento)}
                        title="Abrir a ficha do cliente"
                        className="text-left text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                      >
                        {c.cliente}
                      </button>
                      {fichaPendente === c.documento && (
                        <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />
                      )}
                      <div
                        className="truncate text-[11px] text-gray-500 dark:text-dark-text-secondary"
                        title={c.observacao ?? undefined}
                      >
                        Título {c.titulos}
                        {c.observacao ? ` · ${c.observacao}` : ""}
                      </div>
                    </div>
                    <span className="text-sm font-bold tabular-nums text-gray-900 dark:text-dark-text">
                      {formatCurrency(Number(c.valor))}
                    </span>
                    {aberto !== c.baixa && (
                      <button
                        onClick={() => abrir(c.baixa)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          // Vermelho so onde ja pode ter voltado (passou da data).
                          c.situacao !== "entrou"
                            ? "border-gray-200 text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text dark:hover:bg-dark-bg"
                            : "border-red-200 text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-900/20"
                        }`}
                      >
                        {!voltou && <Undo2 className="h-3.5 w-3.5" />}
                        {voltou ? "Foi engano" : "Cheque voltou"}
                      </button>
                    )}
                  </div>
                  {voltou && c.marcado_em && (
                    <p className="text-xs text-gray-600 dark:text-dark-text-secondary">
                      Marcado por {c.marcado_por ?? "gestor"} em{" "}
                      {new Date(c.marcado_em).toLocaleDateString("pt-BR")}
                      {c.motivo && <span className="italic"> — “{c.motivo}”</span>}
                    </p>
                  )}
                  {!c.aplicado && (
                    <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
                      {voltou
                        ? "O valor volta para a cobrança na próxima atualização do Ciclone."
                        : "O valor sai da cobrança na próxima atualização do Ciclone."}
                    </p>
                  )}
                  {aberto === c.baixa && (
                    <div className="rounded-lg border border-gray-200 dark:border-dark-border p-3 space-y-2">
                      <p className="text-xs text-gray-700 dark:text-dark-text">
                        {voltou
                          ? "O cheque volta a contar normalmente: recebido a partir da data dele."
                          : `Os ${formatCurrency(Number(c.valor))} voltam a ser dívida do cliente, com o vencimento original do título.`}
                      </p>
                      <input
                        type="text"
                        value={motivo}
                        autoFocus
                        aria-label="Motivo"
                        onChange={(e) => setMotivo(e.target.value)}
                        placeholder={
                          voltou
                            ? "Motivo. Ex.: foi reapresentado e compensou"
                            : "Motivo. Ex.: voltou sem fundo"
                        }
                        className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-teal-500 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          onClick={() => abrir(null)}
                          className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 dark:border-dark-border dark:text-dark-text"
                        >
                          Cancelar
                        </button>
                        <button
                          onClick={() => void confirmar(c)}
                          disabled={gravando}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 ${
                            voltou
                              ? "bg-teal-600 hover:bg-teal-700"
                              : "bg-red-600 hover:bg-red-700"
                          }`}
                        >
                          {gravando
                            ? "Gravando…"
                            : voltou
                              ? "Desfazer"
                              : "Confirmar que voltou"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      )}
      <Pagination page={pagina} total={lista.length} perPage={POR_PAGINA} onChange={setPagina} />
    </section>
  );
};

export default ChequesPreDatados;
