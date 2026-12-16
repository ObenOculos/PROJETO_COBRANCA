import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Info,
  Loader2,
  Undo2,
  UserRound,
  UserX,
} from "lucide-react";
import { Modal } from "../Modal";
import { supabase } from "../../lib/supabase";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { useCollection } from "../../contexts/CollectionContext";
import {
  ClientBalanceSplit,
  collectionsBalanceSplit,
  hasInstallmentBalance,
} from "../../filters/clientStatus";
import { isCancelado } from "../../types/status";
import { Collection, User } from "../../types";
import { SaidaSemAcao } from "../../hooks/useSaidasSemAcao";
import { SaldoAberto } from "../common/SaldoAberto";
import { CampoBusca, MarcaSelecao } from "../common/KitListaGestor";
import Pagination from "../common/Pagination";
import {
  diasDesde,
  pilulaFiltro,
  POR_PAGINA_CORRECOES,
} from "../../utils/listaGestor";

interface Props {
  cobrador: User;
  saidas: SaidaSemAcao[];
  users: User[];
  onClose: () => void;
  /** Depois de devolver: recarregar a lista e os numeros da tela. */
  onDevolvido: () => void;
}

type Situacao =
  | { tipo: "comAntigo" }
  | { tipo: "comOutro"; id: string }
  | { tipo: "semCobrador" }
  | { tipo: "quitado" };

type Filtro = "devolver" | "comAntigo" | "quitado" | "todos";

interface ParcelaDono {
  id_parcela: number;
  documento: string | null;
  user_id: string | null;
  valor_original: number | null;
  valor_recebido: number | null;
  desconto: number | null;
  data_vencimento: string | null;
  status: string | null;
}

/** A partir de quantos clientes a busca aparece. */
const BUSCA_A_PARTIR = 8;
/** Clientes por pagina (mesmo numero das listas de Correções). */
const POR_PAGINA = POR_PAGINA_CORRECOES;

/**
 * Clientes que sairam da carteira do cobrador sem acao (carteira automatica,
 * item 55). Mostra com quem cada um esta HOJE e deixa o gestor devolver ao
 * cobrador antigo os que marcar -- quem nao for marcado fica onde esta (com
 * o cobrador novo, ou sem cobrador). A devolucao e a atribuicao manual de
 * sempre (assignCollectorToClients): mesmas travas, situacao por perfil,
 * agendamentos seguem a carteira, e a rotina das 7h respeita por 30 dias.
 *
 * Visual (16/12): lista em vez de tabela, circulo de selecao do kit, filtro
 * "Para devolver" primeiro (quitado / ja voltou ficam fora do caminho) e o
 * saldo Vencido x A vencer de cada cliente para o gestor decidir.
 */
const SaidasSemAcaoModal: React.FC<Props> = ({
  cobrador,
  saidas,
  users,
  onClose,
  onDevolvido,
}) => {
  const { assignCollectorToClients } = useCollection();
  const [situacao, setSituacao] = useState<Map<string, Situacao> | null>(null);
  const [saldos, setSaldos] = useState<Map<string, ClientBalanceSplit>>(
    new Map(),
  );
  const [erroCarga, setErroCarga] = useState(false);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState<{
    ok: boolean;
    texto: string;
  } | null>(null);
  const [versao, setVersao] = useState(0);
  const [filtro, setFiltro] = useState<Filtro>("devolver");
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const listaRef = useRef<HTMLUListElement>(null);

  const nomePorId = useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );
  const docs = useMemo(
    () => Array.from(new Set(saidas.map((s) => s.documento))),
    [saidas],
  );

  // Dono atual de cada cliente, direto do banco (o gestor pode nao ter a
  // carteira inteira carregada nesta tela).
  useEffect(() => {
    let cancelled = false;
    setErroCarga(false);
    (async () => {
      const parcelas: ParcelaDono[] = [];
      for (let i = 0; i < docs.length; i += 200) {
        const lote = docs.slice(i, i + 200);
        const linhas = await fetchAllRows<ParcelaDono>(
          (from, to) =>
            supabase
              .from("BANCO_DADOS")
              .select(
                "id_parcela, documento, user_id, valor_original, valor_recebido, desconto, data_vencimento, status",
              )
              .in("documento", lote)
              .order("id_parcela", { ascending: true })
              .range(from, to),
          () => cancelled,
        );
        parcelas.push(...linhas);
      }
      const mapa = new Map<string, Situacao>();
      const saldoPorDoc = new Map<string, ClientBalanceSplit>();
      docs.forEach((doc) => {
        const abertas = parcelas.filter(
          (p) =>
            p.documento === doc &&
            !isCancelado(p.status) &&
            hasInstallmentBalance({
              valor_original: p.valor_original ?? 0,
              valor_recebido: p.valor_recebido ?? 0,
              desconto: p.desconto ?? 0,
            }),
        );
        if (abertas.length === 0) {
          mapa.set(doc, { tipo: "quitado" });
          return;
        }
        // Saldo pelas parcelas do titulo (sem o recorte de acordo ativo:
        // esta tela nao carrega acordos; serve so de referencia de tamanho).
        saldoPorDoc.set(
          doc,
          collectionsBalanceSplit(doc, abertas as unknown as Collection[]),
        );
        const dono = abertas.find((p) => p.user_id)?.user_id ?? null;
        mapa.set(
          doc,
          !dono
            ? { tipo: "semCobrador" }
            : dono === cobrador.id
              ? { tipo: "comAntigo" }
              : { tipo: "comOutro", id: dono },
        );
      });
      if (!cancelled) {
        setSituacao(mapa);
        setSaldos(saldoPorDoc);
      }
    })().catch((err) => {
      console.error("Erro ao carregar com quem estão os clientes:", err);
      if (!cancelled) setErroCarga(true);
    });
    return () => {
      cancelled = true;
    };
  }, [docs, cobrador.id, versao]);

  const podeDevolver = (doc: string) => {
    const s = situacao?.get(doc);
    return !!s && (s.tipo === "comOutro" || s.tipo === "semCobrador");
  };
  const devolviveis = docs.filter(podeDevolver);

  const grupoDe = (doc: string): Exclude<Filtro, "todos"> | null => {
    const s = situacao?.get(doc);
    if (!s) return null;
    if (s.tipo === "comOutro" || s.tipo === "semCobrador") return "devolver";
    return s.tipo;
  };

  const contagem = { devolver: 0, comAntigo: 0, quitado: 0 };
  saidas.forEach((s) => {
    const g = grupoDe(s.documento);
    if (g) contagem[g] += 1;
  });

  // Filtro com contagem zero (ex.: nada para devolver) mostra "Todos" -- a
  // lista nao fica vazia. Calculado, nao gravado: a lista do cobrador chega
  // depois do modal abrir, e gravar "todos" com a contagem ainda zerada
  // prendia o modal em "Todos".
  const filtroEfetivo: Filtro =
    filtro !== "todos" && contagem[filtro] === 0 ? "todos" : filtro;

  const termo = busca.trim().toLowerCase();
  const visiveis = saidas.filter((s) => {
    if (
      situacao &&
      filtroEfetivo !== "todos" &&
      grupoDe(s.documento) !== filtroEfetivo
    ) {
      return false;
    }
    if (!termo) return true;
    return (
      (s.cliente_nome ?? "").toLowerCase().includes(termo) ||
      s.documento.includes(termo) ||
      (s.nome_da_loja ?? "").toLowerCase().includes(termo)
    );
  });
  // Pagina que passou do fim (filtro/busca encolheu a lista): volta para a
  // ultima que existe.
  const ultimaPagina = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const paginaAtual = Math.min(pagina, ultimaPagina);
  const daPagina = visiveis.slice(
    (paginaAtual - 1) * POR_PAGINA,
    paginaAtual * POR_PAGINA,
  );
  // Trocar de pagina volta a lista para o topo.
  useEffect(() => {
    listaRef.current?.scrollTo({ top: 0 });
  }, [paginaAtual, filtroEfetivo]);
  // "Marcar a página": so os da pagina aberta (padrao do kit).
  const visiveisDevolviveis = daPagina
    .map((s) => s.documento)
    .filter(podeDevolver);
  const nVisiveisMarcados = visiveisDevolviveis.filter((d) =>
    marcados.has(d),
  ).length;
  const todosVisiveisMarcados =
    visiveisDevolviveis.length > 0 &&
    nVisiveisMarcados === visiveisDevolviveis.length;

  const alternar = (doc: string) =>
    setMarcados((prev) => {
      const n = new Set(prev);
      if (n.has(doc)) n.delete(doc);
      else n.add(doc);
      return n;
    });

  const alternarTodos = () =>
    setMarcados((prev) => {
      const n = new Set(prev);
      if (todosVisiveisMarcados)
        visiveisDevolviveis.forEach((d) => n.delete(d));
      else visiveisDevolviveis.forEach((d) => n.add(d));
      return n;
    });

  const totalMarcado = useMemo(() => {
    let vencido = 0;
    let aVencer = 0;
    marcados.forEach((d) => {
      const s = saldos.get(d);
      if (!s) return;
      vencido += s.vencido;
      aVencer += s.aVencer;
    });
    return { vencido, aVencer };
  }, [marcados, saldos]);

  const devolver = async () => {
    const lista = Array.from(marcados).filter(podeDevolver);
    if (lista.length === 0) return;
    setSalvando(true);
    setMensagem(null);
    try {
      await assignCollectorToClients(
        cobrador.id,
        lista.map((document) => ({ document })),
      );
      setMensagem({
        ok: true,
        texto: `${lista.length} ${lista.length === 1 ? "cliente devolvido" : "clientes devolvidos"} para ${cobrador.name}. A carteira automática não tira esses clientes por 30 dias.`,
      });
      setMarcados(new Set());
      setVersao((v) => v + 1);
      onDevolvido();
    } catch (err) {
      console.error("Erro ao devolver clientes:", err);
      setMensagem({
        ok: false,
        texto:
          "Não foi possível devolver. Cliente com acordo ou agendamento ativo com outro cobrador não pode ser movido.",
      });
    } finally {
      setSalvando(false);
    }
  };

  /** Selo "Hoje está com": icone + cor por situacao. */
  const seloSituacao = (doc: string): React.ReactNode => {
    const s = situacao?.get(doc);
    const base =
      "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium";
    if (!s) {
      return (
        <span className={`${base} text-gray-400`}>
          <Loader2 className="h-3 w-3 animate-spin" />
        </span>
      );
    }
    switch (s.tipo) {
      case "comOutro":
        return (
          <span
            className={`${base} bg-blue-50 text-blue-800 dark:bg-blue-900/20 dark:text-blue-300`}
            title="Cobrador que está com o cliente hoje"
          >
            <UserRound className="h-3 w-3 flex-shrink-0" />
            <span className="truncate">
              {nomePorId.get(s.id) ?? "Outro cobrador"}
            </span>
          </span>
        );
      case "semCobrador":
        return (
          <span
            className={`${base} bg-amber-50 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300`}
          >
            <UserX className="h-3 w-3 flex-shrink-0" />
            Sem cobrador
          </span>
        );
      case "comAntigo":
        return (
          <span
            className={`${base} bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-300`}
          >
            <CheckCircle2 className="h-3 w-3 flex-shrink-0" />
            Já voltou
          </span>
        );
      case "quitado":
        return (
          <span
            className={`${base} bg-gray-100 text-gray-500 dark:bg-dark-bg dark:text-dark-text-secondary`}
            title="Sem saldo em aberto (quitado, cancelado ou fora da cobrança)"
          >
            <Ban className="h-3 w-3 flex-shrink-0" />
            Quitado
          </span>
        );
    }
  };

  const pilulas: [Filtro, string, number | null][] = [
    ["devolver", "Para devolver", contagem.devolver],
    ["comAntigo", "Já voltaram", contagem.comAntigo],
    ["quitado", "Quitados", contagem.quitado],
    ["todos", "Todos", saidas.length],
  ];

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Saíram da carteira de ${cobrador.name} sem ação`}
      size="3xl"
      tallHeight
    >
      {/* Topo fixo: dica, aviso, filtros e busca. */}
      <div className="shrink-0 px-6 pt-4">
        <p
          className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-dark-text-secondary"
          title={`A carteira automática tirou estes clientes de ${cobrador.name}: passaram da faixa dele sem atendimento, pagamento, acordo ou agendamento nos últimos 30 dias. Quem você marcar volta para ${cobrador.name}; quem não for marcado fica com quem está hoje.`}
        >
          <Info className="h-4 w-4 flex-shrink-0 text-gray-400" />
          30 dias sem atendimento, pagamento, acordo ou agendamento.
        </p>

        {mensagem && (
          <div
            className={`mt-3 rounded-lg px-3 py-2 text-sm ${mensagem.ok ? "bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-300" : "bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300"}`}
          >
            {mensagem.texto}
          </div>
        )}

        {erroCarga && (
          <p className="mt-4 text-sm text-red-600">
            Não foi possível ver com quem os clientes estão hoje. Feche e abra
            de novo.
          </p>
        )}
        {!erroCarga && (
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {situacao &&
              pilulas
                .filter(([valor, , n]) => valor === "todos" || (n ?? 0) > 0)
                .map(([valor, rotulo, n]) => (
                  <button
                    key={valor}
                    type="button"
                    onClick={() => {
                      setFiltro(valor);
                      setPagina(1);
                    }}
                    className={pilulaFiltro(filtroEfetivo === valor)}
                  >
                    {rotulo}
                    <span className="opacity-70">{n}</span>
                  </button>
                ))}
            {saidas.length >= BUSCA_A_PARTIR && (
              <CampoBusca
                valor={busca}
                onChange={(v) => {
                  setBusca(v);
                  setPagina(1);
                }}
                placeholder="Buscar por nome, CPF ou loja"
              />
            )}
          </div>
        )}
      </div>

      {/* Meio: so as linhas rolam, dentro da caixa -- o modal cabe na tela
          e o "Marcar a página" fica parado em cima (sticky deixava as
          linhas passarem pelo respiro acima dele). */}
      {!erroCarga && (
        <div className="flex min-h-0 flex-1 flex-col px-6 py-3">
          <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-gray-200 dark:border-dark-border">
            {visiveisDevolviveis.length > 0 && (
              <div className="flex shrink-0 items-center gap-3 border-b border-gray-200 bg-gray-50 px-3 py-2 dark:border-dark-border dark:bg-dark-bg">
                <MarcaSelecao
                  marcado={todosVisiveisMarcados}
                  parcial={nVisiveisMarcados > 0}
                  onChange={alternarTodos}
                  rotulo={
                    todosVisiveisMarcados
                      ? "Desmarcar a página"
                      : "Marcar a página"
                  }
                />
              </div>
            )}

            <ul
              ref={listaRef}
              className="min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto dark:divide-dark-border"
            >
              {visiveis.length === 0 && (
                <li className="px-3 py-8 text-center text-sm text-gray-400">
                  Nenhum cliente aqui.
                </li>
              )}
              {daPagina.map((s) => {
                const devolvivel = podeDevolver(s.documento);
                const marcado = marcados.has(s.documento);
                const saldo = saldos.get(s.documento);
                const dias = diasDesde(s.assigned_at);
                return (
                  <li
                    key={s.id}
                    onClick={() => devolvivel && alternar(s.documento)}
                    className={`flex items-center gap-3 border-l-4 px-3 py-2.5 transition-colors ${
                      marcado
                        ? "border-l-teal-500 bg-teal-50/70 dark:bg-teal-900/10"
                        : "border-l-transparent"
                    } ${
                      devolvivel
                        ? "cursor-pointer hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                        : "opacity-60"
                    }`}
                  >
                    <div className="w-5 flex-shrink-0">
                      {devolvivel && (
                        <MarcaSelecao
                          marcado={marcado}
                          onChange={() => alternar(s.documento)}
                          titulo={`Devolver ${s.cliente_nome ?? s.documento}`}
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-gray-900 dark:text-dark-text">
                        {s.cliente_nome || s.documento}
                      </div>
                      <div className="truncate text-xs text-gray-500 dark:text-dark-text-secondary">
                        {s.nome_da_loja || "—"}
                        <span
                          className="ml-1.5"
                          title={`Saiu em ${new Date(s.assigned_at).toLocaleDateString("pt-BR")}`}
                        >
                          · saiu{" "}
                          {dias === 0
                            ? "hoje"
                            : dias === 1
                              ? "ontem"
                              : `há ${dias} dias`}
                        </span>
                      </div>
                    </div>

                    <div className="hidden flex-shrink-0 flex-wrap justify-end gap-1 sm:flex">
                      {saldo && <SaldoAberto saldo={saldo} />}
                    </div>

                    <div className="flex w-36 flex-shrink-0 justify-end">
                      {seloSituacao(s.documento)}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Rodape fixo: paginacao e acoes sempre a vista. */}
      <div className="shrink-0 border-t border-gray-200 px-6 pb-4 dark:border-dark-border">
        {!erroCarga && (
          <Pagination
            page={paginaAtual}
            total={visiveis.length}
            perPage={POR_PAGINA}
            onChange={setPagina}
            className="pt-3"
          />
        )}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-gray-500 dark:text-dark-text-secondary">
            {situacao === null && !erroCarga ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Vendo com quem os clientes estão hoje…
              </span>
            ) : devolviveis.length === 0 ? (
              "Nenhum cliente para devolver."
            ) : marcados.size === 0 ? (
              `${devolviveis.length} ${devolviveis.length === 1 ? "pode voltar" : "podem voltar"} para ${cobrador.name}`
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-gray-700 dark:text-dark-text">
                  {marcados.size} {marcados.size === 1 ? "marcado" : "marcados"}
                </span>
                <SaldoAberto saldo={totalMarcado} />
              </div>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-100 dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
            >
              Fechar
            </button>
            <button
              type="button"
              disabled={marcados.size === 0 || salvando}
              onClick={devolver}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {salvando ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Undo2 className="w-4 h-4" />
              )}
              Devolver
              {marcados.size > 0 ? ` ${marcados.size}` : ""} para{" "}
              {cobrador.name}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default SaidasSemAcaoModal;
