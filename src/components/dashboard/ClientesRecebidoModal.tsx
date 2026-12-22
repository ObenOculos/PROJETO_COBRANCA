import React, { useEffect, useMemo, useState } from "react";
import { Users, X } from "lucide-react";
import { Collection } from "../../types";
import { clientesDoRecebido } from "../../filters/resumoEmpresa";
import { documentoCombina } from "../../filters/documento";
import { nomeCurtoLoja } from "../../config/lojas";
import {
  formatCpfCnpj,
  formatCurrency,
} from "../../utils/formatters";
import { CampoBusca } from "../common/KitListaGestor";

// Clientes do card Recebido (22/12, pedido do gestor): clicar no numero de
// clientes abre a tabela de quem pagou / quem foi acionado no periodo. As
// quantidades sao as mesmas do card (filters/resumoEmpresa).

type Qual = "pagaram" | "acionados";
const POR_VEZ = 100;
const TH = "px-3 py-2 font-semibold whitespace-nowrap bg-slate-800";
const TD = "px-3 py-2 border-b border-gray-100 dark:border-dark-border";

const ClientesRecebidoModal: React.FC<{
  inicial: Qual;
  collections: Collection[];
  lojasExcluidas: Set<string>;
  dateFrom: string;
  dateTo: string;
  /** "dez/26 até hoje". */
  periodo: string;
  acionados: Set<string> | null;
  registradosCobrador: Set<string>;
  nomeCobrador: Map<string, string>;
  onClose: () => void;
}> = ({
  inicial,
  collections,
  lojasExcluidas,
  dateFrom,
  dateTo,
  periodo,
  acionados,
  registradosCobrador,
  nomeCobrador,
  onClose,
}) => {
  const [qual, setQual] = useState<Qual>(inicial);
  const [busca, setBusca] = useState("");
  const [visiveis, setVisiveis] = useState(POR_VEZ);
  useEffect(() => setVisiveis(POR_VEZ), [qual, busca]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const todos = useMemo(
    () =>
      clientesDoRecebido({
        collections,
        lojasExcluidas,
        dateFrom,
        dateTo,
        acionados,
        registradosCobrador,
      }),
    [
      collections,
      lojasExcluidas,
      dateFrom,
      dateTo,
      acionados,
      registradosCobrador,
    ],
  );
  const pagaram = todos.filter((c) => c.pagou);
  const foramAcionados = todos.filter((c) => c.acionado);
  const base = qual === "pagaram" ? pagaram : foramAcionados;
  const termo = busca.trim().toLowerCase();
  const lista = termo
    ? base.filter(
        (c) =>
          c.cliente.toLowerCase().includes(termo) ||
          documentoCombina(c.documento, busca),
      )
    : base;
  const total = lista.reduce((s, c) => s + c.recebido, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Clientes do recebido"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl dark:border-dark-border dark:bg-dark-bg-secondary"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3 dark:border-dark-border">
          <Users className="h-5 w-5 text-green-600 dark:text-green-400" />
          <span className="text-base font-bold text-gray-900 dark:text-dark-text">
            Clientes do recebido
          </span>
          <span className="text-sm text-gray-500 dark:text-dark-text-secondary">
            {periodo}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="ml-auto rounded-md p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-dark-text"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <div className="inline-flex rounded-lg bg-gray-100 p-0.5 dark:bg-dark-bg">
            {(
              [
                ["pagaram", "Pagaram", pagaram.length],
                ["acionados", "Acionados", foramAcionados.length],
              ] as const
            ).map(([id, nome, n]) => (
              <button
                key={id}
                type="button"
                onClick={() => setQual(id)}
                aria-pressed={qual === id}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  qual === id
                    ? "bg-white text-blue-600 shadow-sm dark:bg-dark-bg-secondary dark:text-blue-400"
                    : "text-gray-600 dark:text-dark-text-secondary"
                }`}
              >
                {nome}{" "}
                <span className="tabular-nums">
                  {n.toLocaleString("pt-BR")}
                </span>
              </button>
            ))}
          </div>
          <CampoBusca valor={busca} onChange={setBusca} />
        </div>
        <div className="minimal-scrollbar min-h-0 flex-1 overflow-auto border-t border-gray-200 dark:border-dark-border">
          <table className="w-full border-separate border-spacing-0 text-[13px]">
            <thead className="sticky top-0 z-10 text-left text-xs text-white">
              <tr>
                <th className={TH}>Cliente</th>
                <th className={TH}>Loja</th>
                <th className={TH}>Cobrador</th>
                <th className={`${TH} text-right`}>Recebido</th>
              </tr>
            </thead>
            <tbody>
              {lista.slice(0, visiveis).map((c, i) => (
                <tr
                  key={c.documento}
                  className={`text-gray-800 dark:text-dark-text ${i % 2 ? "bg-gray-50 dark:bg-dark-bg" : ""}`}
                >
                  <td className={TD}>
                    <div className="font-medium">{c.cliente}</div>
                    <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                      {formatCpfCnpj(c.documento)}
                    </div>
                  </td>
                  <td className={TD}>
                    {c.lojas.map(nomeCurtoLoja).join(", ")}
                  </td>
                  <td className={TD}>
                    {c.cobradores
                      .map((id) => nomeCobrador.get(id) ?? "—")
                      .join(", ") || (
                      <span className="text-gray-500 dark:text-dark-text-secondary">
                        sem cobrador
                      </span>
                    )}
                  </td>
                  <td
                    className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}
                  >
                    {c.recebido > 0 ? (
                      formatCurrency(c.recebido, false)
                    ) : (
                      <span
                        className="font-normal text-gray-500 dark:text-dark-text-secondary"
                        title={
                          c.pagou
                            ? "Registrado pelo cobrador no app; ainda sem baixa no sistema da loja neste período"
                            : "Não pagou no período"
                        }
                      >
                        {c.pagou ? "sem baixa" : "–"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {lista.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-8 text-center text-sm text-gray-500"
                  >
                    Nenhum cliente.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {lista.length > visiveis && (
            <button
              type="button"
              onClick={() => setVisiveis((v) => v + POR_VEZ)}
              className="w-full py-3 text-sm font-semibold text-blue-600 dark:text-blue-400"
            >
              Mostrar mais ({(lista.length - visiveis).toLocaleString("pt-BR")})
            </button>
          )}
        </div>
        <div className="flex justify-between border-t border-gray-200 px-4 py-2.5 text-sm font-bold text-gray-900 dark:border-dark-border dark:text-dark-text">
          <span>
            {lista.length.toLocaleString("pt-BR")}{" "}
            {lista.length === 1 ? "cliente" : "clientes"}
          </span>
          <span className="tabular-nums">{formatCurrency(total, false)}</span>
        </div>
      </div>
    </div>
  );
};

export default ClientesRecebidoModal;
