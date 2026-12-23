import React, { useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Store, Users, X } from "lucide-react";
import { Collection } from "../../types";
import {
  ClienteRecebido,
  clientesDoRecebido,
  filtrarClientesRecebido,
  OrigemLancamento,
} from "../../filters/resumoEmpresa";
import { matchesSearch } from "../../filters/predicates";
import { rotuloDia as diaMes } from "../../filters/inadimplenciaHistorico";
import { nomeCurtoLoja } from "../../config/lojas";
import { useCollection } from "../../contexts/CollectionContext";
import { razaoSocialDistinta } from "../../utils/clienteNome";
import { formatCpfCnpj, formatCurrency } from "../../utils/formatters";
import { pilulaFiltro, POR_PAGINA_CORRECOES } from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import { CampoBusca } from "../common/KitListaGestor";
import FiltroMultiplo, { OpcaoFiltro } from "../common/FiltroMultiplo";
import Pagination from "../common/Pagination";
import SortTh from "../common/SortTh";
import { Modal } from "../Modal";

// Clientes do Recebido (22/12, pedido do gestor): clicar no Recebido abre
// quem pagou no periodo do filtro, no mesmo formato do "Saíram sem ação"
// (filtros, busca, paginas e rodape fixo). Clicar no cliente abre a Ficha.

type Qual = "pagaram" | "acionados";
type Coluna = "cliente" | "loja" | "cobrador" | "origem" | "dia" | "recebido" | "juros";
const ORIGENS: [OrigemLancamento, string][] = [
  ["ele mesmo", "Pelo cobrador"],
  ["pago na loja", "Pago na loja"],
  ["acordo", "Acordo"],
  ["vencido", "Vencido"],
  ["a vencer", "A vencer"],
];
const nomeOrigem = (o: OrigemLancamento) =>
  ORIGENS.find(([id]) => id === o)?.[1] ?? o;
const nomesOrigens = (l?: OrigemLancamento[]) =>
  (l ?? []).map(nomeOrigem).join(", ");
/** Quem recebeu: origem (lista do cobrador) ou registro (empresa/loja). */
type Quem = OrigemLancamento | "registrado" | "nao-registrado" | null;
const VAZIO = new Set<string>();
const POR_PAGINA = POR_PAGINA_CORRECOES;
const TH =
  "px-3 py-2 text-xs font-semibold whitespace-nowrap bg-gray-50 text-gray-600 border-b border-gray-200 dark:bg-dark-bg dark:text-dark-text-secondary dark:border-dark-border";
const TD = "px-3 py-2.5 border-b border-gray-100 dark:border-dark-border";
const SUAVE = "text-gray-500 dark:text-dark-text-secondary";

/** "ótica" acha "OTICA" e vice-versa. */
const semAcento = (s?: string | null) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** A janela: recebe a lista pronta. */
export const ListaClientesRecebido: React.FC<{
  titulo: string;
  linhas: ClienteRecebido[];
  inicial?: Qual;
  /** Mostra a coluna Cobrador (some na lista de um cobrador so). */
  nomeCobrador?: Map<string, string>;
  /** Titulos das colunas de data e valor (Contas a receber: "Vence em"). */
  rotuloDia?: string;
  rotuloValor?: string;
  onClose: () => void;
}> = ({
  titulo,
  linhas,
  inicial = "pagaram",
  nomeCobrador,
  rotuloDia = "Pagou em",
  rotuloValor = "Recebido",
  onClose,
}) => {
  const [qual, setQual] = useState<Qual>(inicial);
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [coluna, setColuna] = useState<Coluna>("recebido");
  const [dir, setDir] = useState<"asc" | "desc">("desc");
  const [quem, setQuem] = useState<Quem>(null);
  const [lojasFora, setLojasFora] = useState<Set<string>>(VAZIO);
  const [cobradoresFora, setCobradoresFora] = useState<Set<string>>(VAZIO);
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

  // Razao social e codigo: da propria lista (Contas a receber) ou do cadastro.
  const { clientesRegistry } = useCollection();
  const cadastroDe = (c: ClienteRecebido) => {
    const cad = clientesRegistry.get(c.documento);
    return {
      apelido: cad?.apelido,
      razao: c.razaoSocial ?? cad?.razao_social,
      codigo: (c.codigo ?? cad?.codigo_cliente_erp)?.trim() || undefined,
      id: cad?.id,
    };
  };

  const comOrigem = linhas.some((c) => c.origens);
  const comJuros = linhas.some((c) => (c.juros ?? 0) > 0.005);
  const comRegistro = linhas.some((c) => c.registrado !== undefined);
  const comSituacao = linhas.some((c) =>
    c.origens?.some((o) => o === "vencido" || o === "a vencer"),
  );
  const opcoesLoja = useMemo<OpcaoFiltro[]>(
    () =>
      [
        ...new Set(
          linhas.flatMap((c) => [...c.lojas, ...c.partes.map((p) => p.loja)]),
        ),
      ]
        .map((id) => ({ id, nome: id ? nomeCurtoLoja(id) : "Sem loja" }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [linhas],
  );
  const opcoesCobrador = useMemo<OpcaoFiltro[]>(
    () =>
      nomeCobrador
        ? [
            ...new Set(
              linhas.flatMap((c) =>
                c.cobradores.length ? c.cobradores : [""],
              ),
            ),
          ]
            .map((id) => ({
              id,
              nome: id ? (nomeCobrador.get(id) ?? "—") : "Sem cobrador",
            }))
            .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))
        : [],
    [linhas, nomeCobrador],
  );

  // Busca e filtros valem para a lista inteira; a pagina e cortada so no fim.
  const termo = semAcento(busca.trim());
  const buscadas = termo
    ? linhas.filter((c) => {
        const cad = cadastroDe(c);
        return (
          c.lojas.some((l) => semAcento(l).includes(termo)) ||
          matchesSearch(
            {
              documento: c.documento,
              cliente: semAcento(c.cliente),
              apelido: semAcento(cad.apelido),
              razao_social: semAcento(cad.razao),
              codigo_cliente_erp: cad.codigo,
              codigo_cliente: cad.id,
            },
            termo,
          )
        );
      })
    : linhas;
  const filtrar = (q: Quem) =>
    filtrarClientesRecebido(buscadas, {
      lojasFora,
      cobradoresFora,
      origem: q === "registrado" || q === "nao-registrado" ? null : q,
      registrado:
        q === "registrado" ? true : q === "nao-registrado" ? false : null,
    });
  const semQuem = filtrar(null);
  const pagaram = semQuem.filter((c) => c.pagou);
  const foramAcionados = semQuem.filter((c) => c.acionado);
  const temAcionados = linhas.some((c) => c.acionado);
  // "Quem recebeu" so faz sentido em quem pagou.
  const opcoesQuem = (
    qual !== "pagaram"
      ? []
      : comOrigem
        ? ORIGENS.filter(([o]) => linhas.some((c) => c.origens?.includes(o)))
        : comRegistro
          ? ([
              ["registrado", "Cobrador registrou"],
              ["nao-registrado", "Só na loja"],
            ] as [Quem, string][])
          : []
  ).map(([id, nome]) => ({
    id: id as Quem,
    nome,
    n: filtrar(id).filter((c) => c.pagou).length,
  }));
  const lista =
    qual === "acionados"
      ? foramAcionados
      : quem
        ? filtrar(quem).filter((c) => c.pagou)
        : pagaram;
  const temFiltro =
    !!termo ||
    lojasFora.size > 0 ||
    cobradoresFora.size > 0 ||
    (qual === "pagaram" && !!quem);
  const limpar = () => {
    setBusca("");
    setQuem(null);
    setLojasFora(VAZIO);
    setCobradoresFora(VAZIO);
    setPagina(1);
  };
  // Valor de cada coluna como aparece na tela; vazio fica sempre no fim.
  const valorDa = (c: ClienteRecebido): string | number => {
    switch (coluna) {
      case "cliente":
        return c.cliente;
      case "loja":
        return c.lojas.map(nomeCurtoLoja).join(", ");
      case "cobrador":
        return c.cobradores
          .map((id) => nomeCobrador?.get(id) ?? "")
          .filter(Boolean)
          .join(", ");
      case "origem":
        return nomesOrigens(c.origens);
      case "dia":
        return c.dias[c.dias.length - 1] ?? "";
      case "recebido":
        return c.recebido;
      case "juros":
        return c.juros || "";
    }
  };
  const ordenada = lista
    .map((c) => ({ c, v: valorDa(c) }))
    .sort((a, b) => {
      if ((a.v === "") !== (b.v === "")) return a.v === "" ? 1 : -1;
      const d =
        typeof a.v === "number" && typeof b.v === "number"
          ? a.v - b.v
          : String(a.v).localeCompare(String(b.v), "pt-BR");
      return (
        (dir === "asc" ? d : -d) ||
        a.c.cliente.localeCompare(b.c.cliente, "pt-BR")
      );
    })
    .map(({ c }) => c);
  const ordenar = (k: Coluna) => {
    if (k === coluna) setDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setColuna(k);
      // Valor e data: maior/mais recente primeiro; texto: de A a Z.
      setDir(k === "recebido" || k === "juros" || k === "dia" ? "desc" : "asc");
    }
    setPagina(1);
  };
  const cabecalho = (k: Coluna, nome: string, classe = "") => (
    <SortTh
      active={coluna === k}
      dir={dir}
      onClick={() => ordenar(k)}
      className={`${TH} ${classe}`}
    >
      {nome}
    </SortTh>
  );
  const total = lista.reduce((s, c) => s + c.recebido, 0);
  const totalJuros = lista.reduce((s, c) => s + (c.juros ?? 0), 0);
  const paginaAtual = Math.min(
    pagina,
    Math.max(1, Math.ceil(lista.length / POR_PAGINA)),
  );
  useEffect(() => {
    listaRef.current?.scrollTo({ top: 0 });
  }, [paginaAtual, qual, coluna, dir, quem, lojasFora, cobradoresFora]);
  const colunas = 4 + (nomeCobrador ? 1 : 0) + (comOrigem ? 1 : 0) + (comJuros ? 1 : 0);

  // Um modal por vez: a Ficha entra no lugar da lista e a lista volta depois.
  if (ficha) return ficha;

  return (
    <Modal isOpen onClose={onClose} title={titulo} size="5xl" tallHeight>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-4 sm:px-6">
        {temAcionados &&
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
          placeholder="Buscar por nome, razão social, CPF/CNPJ, código ou loja"
        />
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-2 sm:px-6">
        {opcoesLoja.length > 1 && (
          <FiltroMultiplo
            opcoes={opcoesLoja}
            excluidos={lojasFora}
            onChange={(v) => {
              setLojasFora(v);
              setPagina(1);
            }}
            textos={{
              todos: "Todas as lojas",
              nenhum: "Nenhuma loja",
              plural: "lojas",
            }}
            pilula={{
              icone: <Store className="h-3.5 w-3.5" />,
              classe: pilulaFiltro(lojasFora.size > 0),
            }}
          />
        )}
        {opcoesCobrador.length > 1 && (
          <FiltroMultiplo
            opcoes={opcoesCobrador}
            excluidos={cobradoresFora}
            onChange={(v) => {
              setCobradoresFora(v);
              setPagina(1);
            }}
            textos={{
              todos: "Todos os cobradores",
              nenhum: "Nenhum cobrador",
              plural: "cobradores",
            }}
            pilula={{
              icone: <Users className="h-3.5 w-3.5" />,
              classe: pilulaFiltro(cobradoresFora.size > 0),
            }}
          />
        )}
        {opcoesQuem.length > 1 &&
          opcoesQuem.map(({ id, nome, n }) => (
            <button
              key={id}
              type="button"
              aria-pressed={quem === id}
              onClick={() => {
                setQuem(quem === id ? null : id);
                setPagina(1);
              }}
              className={pilulaFiltro(quem === id)}
            >
              {nome}
              <span className="opacity-70">{n.toLocaleString("pt-BR")}</span>
            </button>
          ))}
        {temFiltro && (
          <button
            type="button"
            onClick={limpar}
            className="inline-flex items-center gap-1 px-1 py-1 text-xs font-medium text-gray-500 hover:text-gray-700 dark:text-dark-text-secondary dark:hover:text-dark-text"
          >
            <X className="h-3.5 w-3.5" />
            Limpar filtros
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col px-4 py-3 sm:px-6">
        <div
          ref={listaRef}
          className="minimal-scrollbar min-h-0 overflow-auto rounded-xl border border-gray-200 dark:border-dark-border"
        >
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 text-left">
              <tr>
                {cabecalho("cliente", "Cliente")}
                {cabecalho("loja", "Loja", "hidden sm:table-cell")}
                {nomeCobrador &&
                  cabecalho("cobrador", "Cobrador", "hidden sm:table-cell")}
                {comOrigem &&
                  cabecalho(
                    "origem",
                    comSituacao ? "Situação" : "Origem",
                    "hidden sm:table-cell",
                  )}
                {cabecalho("dia", rotuloDia)}
                {cabecalho("recebido", rotuloValor, "!text-right")}
                {comJuros && cabecalho("juros", "Juros", "!text-right")}
              </tr>
            </thead>
            <tbody>
              {ordenada
                .slice((paginaAtual - 1) * POR_PAGINA, paginaAtual * POR_PAGINA)
                .map((c) => ({ c, cad: cadastroDe(c) }))
                .map(({ c, cad }) => (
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
                      {razaoSocialDistinta(cad.razao, c.cliente) && (
                        <div className={`text-xs ${SUAVE}`}>
                          {razaoSocialDistinta(cad.razao, c.cliente)}
                        </div>
                      )}
                      <div className={`text-xs ${SUAVE}`}>
                        {falhou === c.documento ? (
                          <span className="text-red-600 dark:text-red-400">
                            Não foi possível abrir a ficha.
                          </span>
                        ) : (
                          [
                            formatCpfCnpj(c.documento),
                            cad.codigo && `Cód. ${cad.codigo}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        )}
                      </div>
                      <div className={`text-xs sm:hidden ${SUAVE}`}>
                        {[
                          c.lojas.map(nomeCurtoLoja).join(", "),
                          nomesOrigens(c.origens),
                          nomeCobrador &&
                            c.cobradores
                              .filter(Boolean)
                              .map((id) => nomeCobrador.get(id) ?? "—")
                              .join(", "),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </td>
                    <td className={`${TD} hidden sm:table-cell`}>
                      {c.lojas.map(nomeCurtoLoja).join(", ")}
                    </td>
                    {nomeCobrador && (
                      <td className={`${TD} hidden sm:table-cell`}>
                        {c.cobradores
                          .filter(Boolean)
                          .map((id) => nomeCobrador.get(id) ?? "—")
                          .join(", ") || (
                          <span className={SUAVE}>sem cobrador</span>
                        )}
                      </td>
                    )}
                    {comOrigem && (
                      <td className={`${TD} hidden sm:table-cell`}>
                        {nomesOrigens(c.origens)}
                      </td>
                    )}
                    <td
                      className={`${TD} whitespace-nowrap tabular-nums`}
                      title={c.dias.map(diaMes).join(", ")}
                    >
                      {c.dias.length > 0 &&
                        diaMes(c.dias[c.dias.length - 1])}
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
                            c.juros
                              ? "Só juros neste período"
                              : c.pagou
                              ? "Registrado pelo cobrador no app; ainda sem baixa no sistema da loja neste período"
                              : "Não pagou no período"
                          }
                        >
                          {c.pagou && !c.juros ? "sem baixa" : "–"}
                        </span>
                      )}
                    </td>
                    {comJuros && (
                      <td
                        className={`${TD} whitespace-nowrap text-right tabular-nums ${SUAVE}`}
                      >
                        {(c.juros ?? 0) > 0.005
                          ? formatCurrency(c.juros ?? 0)
                          : "–"}
                      </td>
                    )}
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
          <span className="text-right tabular-nums">
            {comJuros && (
              <span className={`mr-2 font-normal ${SUAVE}`}>
                {formatCurrency(total)} + {formatCurrency(totalJuros)} de juros =
              </span>
            )}
            {comJuros && "Total "}
            {formatCurrency(comJuros ? total + totalJuros : total)}
          </span>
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
