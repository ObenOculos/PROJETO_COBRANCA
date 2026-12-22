import React, { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Collection } from "../../types";
import {
  ClienteRecebido,
  clientesDoRecebido,
} from "../../filters/resumoEmpresa";
import { documentoCombina } from "../../filters/documento";
import { rotuloDia } from "../../filters/inadimplenciaHistorico";
import { nomeCurtoLoja } from "../../config/lojas";
import { formatCpfCnpj, formatCurrency } from "../../utils/formatters";
import { pilulaFiltro, POR_PAGINA_CORRECOES } from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import { CampoBusca } from "../common/KitListaGestor";
import Pagination from "../common/Pagination";
import { Modal } from "../Modal";

// Clientes do Recebido (22/12, pedido do gestor): clicar no Recebido abre
// quem pagou no periodo do filtro, no mesmo formato do "Saíram sem ação"
// (filtros, busca, paginas e rodape fixo). Clicar no cliente abre a Ficha.

type Qual = "pagaram" | "acionados";
const POR_PAGINA = POR_PAGINA_CORRECOES;
const TH =
  "px-3 py-2 text-xs font-semibold whitespace-nowrap bg-gray-50 text-gray-600 border-b border-gray-200 dark:bg-dark-bg dark:text-dark-text-secondary dark:border-dark-border";
const TD = "px-3 py-2.5 border-b border-gray-100 dark:border-dark-border";
const SUAVE = "text-gray-500 dark:text-dark-text-secondary";

/** A janela: recebe a lista pronta. */
export const ListaClientesRecebido: React.FC<{
  titulo: string;
  linhas: ClienteRecebido[];
  inicial?: Qual;
  /** Mostra a coluna Cobrador (some na lista de um cobrador so). */
  nomeCobrador?: Map<string, string>;
  onClose: () => void;
}> = ({ titulo, linhas, inicial = "pagaram", nomeCobrador, onClose }) => {
  const [qual, setQual] = useState<Qual>(inicial);
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const listaRef = useRef<HTMLDivElement>(null);
  const { abrir, pendente, falhou, ficha } = useFichaCliente({
    incluirQuitados: true,
  });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !ficha) onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose, ficha]);

  const pagaram = linhas.filter((c) => c.pagou);
  const foramAcionados = linhas.filter((c) => c.acionado);
  const base = qual === "pagaram" ? pagaram : foramAcionados;
  const termo = busca.trim().toLowerCase();
  const lista = termo
    ? base.filter(
        (c) =>
          c.cliente.toLowerCase().includes(termo) ||
          c.lojas.some((l) => l.toLowerCase().includes(termo)) ||
          documentoCombina(c.documento, busca),
      )
    : base;
  const total = lista.reduce((s, c) => s + c.recebido, 0);
  const paginaAtual = Math.min(
    pagina,
    Math.max(1, Math.ceil(lista.length / POR_PAGINA)),
  );
  useEffect(() => {
    listaRef.current?.scrollTo({ top: 0 });
  }, [paginaAtual, qual]);
  const comOrigem = linhas.some((c) => c.origens);
  const colunas = 4 + (nomeCobrador ? 1 : 0) + (comOrigem ? 1 : 0);

  // Um modal por vez: a Ficha entra no lugar da lista e a lista volta depois.
  if (ficha) return ficha;

  return (
    <Modal isOpen onClose={onClose} title={titulo} size="5xl" tallHeight>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-4 sm:px-6">
        {foramAcionados.length > 0 &&
          (
            [
              ["pagaram", "Pagaram", pagaram.length],
              ["acionados", "Acionados", foramAcionados.length],
            ] as const
          ).map(([id, nome, n]) => (
            <button
              key={id}
              type="button"
              aria-pressed={qual === id}
              onClick={() => {
                setQual(id);
                setPagina(1);
              }}
              className={pilulaFiltro(qual === id)}
            >
              {nome}
              <span className="opacity-70">{n.toLocaleString("pt-BR")}</span>
            </button>
          ))}
        <CampoBusca
          valor={busca}
          onChange={(v) => {
            setBusca(v);
            setPagina(1);
          }}
          placeholder="Buscar por nome, CPF ou loja"
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-4 py-3 sm:px-6">
        <div
          ref={listaRef}
          className="minimal-scrollbar min-h-0 overflow-auto rounded-xl border border-gray-200 dark:border-dark-border"
        >
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 text-left">
              <tr>
                <th className={TH}>Cliente</th>
                <th className={`${TH} hidden sm:table-cell`}>Loja</th>
                {nomeCobrador && <th className={TH}>Cobrador</th>}
                {comOrigem && (
                  <th className={`${TH} hidden sm:table-cell`}>Origem</th>
                )}
                <th className={TH}>Pagou em</th>
                <th className={`${TH} !text-right`}>Recebido</th>
              </tr>
            </thead>
            <tbody>
              {lista
                .slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA)
                .map((c) => (
                  <tr
                    key={c.documento}
                    className="text-gray-800 hover:bg-gray-50 dark:text-dark-text dark:hover:bg-dark-bg-tertiary"
                  >
                    <td className={TD}>
                      <button
                        type="button"
                        disabled={!c.documento || !!pendente}
                        onClick={() => abrir(c.documento)}
                        title="Abrir a ficha do cliente"
                        className="text-left font-medium hover:text-blue-600 hover:underline disabled:no-underline dark:hover:text-blue-400"
                      >
                        {c.cliente}
                        {pendente === c.documento && (
                          <Loader2 className="ml-1.5 inline h-3.5 w-3.5 animate-spin" />
                        )}
                      </button>
                      <div className={`text-xs ${SUAVE}`}>
                        {falhou === c.documento ? (
                          <span className="text-red-600 dark:text-red-400">
                            Não foi possível abrir a ficha.
                          </span>
                        ) : (
                          formatCpfCnpj(c.documento)
                        )}
                      </div>
                      <div className={`text-xs sm:hidden ${SUAVE}`}>
                        {[
                          c.lojas.map(nomeCurtoLoja).join(", "),
                          c.origens?.join(", "),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td className={`${TD} hidden sm:table-cell`}>
                      {c.lojas.map(nomeCurtoLoja).join(", ")}
                    </td>
                    {nomeCobrador && (
                      <td className={TD}>
                        {c.cobradores
                          .map((id) => nomeCobrador.get(id) ?? "—")
                          .join(", ") || (
                          <span className={SUAVE}>sem cobrador</span>
                        )}
                      </td>
                    )}
                    {comOrigem && (
                      <td className={`${TD} hidden sm:table-cell`}>
                        {c.origens?.join(", ")}
                      </td>
                    )}
                    <td
                      className={`${TD} whitespace-nowrap tabular-nums`}
                      title={c.dias.map(rotuloDia).join(", ")}
                    >
                      {c.dias.length > 0 &&
                        rotuloDia(c.dias[c.dias.length - 1])}
                      {c.dias.length > 1 && (
                        <span className={`text-xs ${SUAVE}`}>
                          {" "}
                          +{c.dias.length - 1}
                        </span>
                      )}
                    </td>
                    <td
                      className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}
                    >
                      {Math.abs(c.recebido) > 0.005 ? (
                        formatCurrency(c.recebido)
                      ) : (
                        <span
                          className={`font-normal ${SUAVE}`}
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
                    colSpan={colunas}
                    className={`px-3 py-8 text-center text-sm ${SUAVE}`}
                  >
                    Nenhum cliente aqui.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="shrink-0 border-t border-gray-200 px-4 pb-4 dark:border-dark-border sm:px-6">
        <Pagination
          page={paginaAtual}
          total={lista.length}
          perPage={POR_PAGINA}
          onChange={setPagina}
          className="pt-3"
        />
        <div className="mt-3 flex items-center justify-between gap-3 text-sm font-bold text-gray-900 dark:text-dark-text">
          <span>
            {lista.length.toLocaleString("pt-BR")}{" "}
            {lista.length === 1 ? "cliente" : "clientes"}
          </span>
          <span className="tabular-nums">{formatCurrency(total)}</span>
        </div>
      </div>
    </Modal>
  );
};

/** Recebido da empresa ou de uma loja: mesmas quantidades e soma do card. */
const ClientesRecebidoModal: React.FC<{
  inicial: Qual;
  collections: Collection[];
  lojasExcluidas: Set<string>;
  dateFrom: string;
  dateTo: string;
  /** "dez/26 até hoje" (com a loja, na aba Por loja). */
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
  const linhas = useMemo(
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
  return (
    <ListaClientesRecebido
      titulo={`Clientes do recebido · ${periodo}`}
      linhas={linhas}
      inicial={inicial}
      nomeCobrador={nomeCobrador}
      onClose={onClose}
    />
  );
};

export default ClientesRecebidoModal;
