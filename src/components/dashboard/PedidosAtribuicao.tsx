import React, { useCallback, useEffect, useMemo, useState } from "react";
import { invalidarHistoricoCliente } from "../../utils/cacheHistoricoCliente";
import { gravarCacheTela, lerCacheTela } from "../../utils/cacheTela";
import {
  AlertTriangle,
  CheckCircle2,
  Store,
  Hourglass,
  ListChecks,
  Loader2,
  Undo2,
  XCircle,
} from "lucide-react";
import Pagination from "../common/Pagination";
import {
  CampoBusca,
  FiltroCobradores,
  SeletorMes,
} from "../common/KitListaGestor";
import {
  contarPorCobrador,
  diasDesde,
  limitesDoMes,
  mesAtualStr,
  nomeDoMes,
  POR_PAGINA_CORRECOES as POR_PAGINA,
} from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import { documentoCombina } from "../../filters/documento";
import { useCollection } from "../../contexts/CollectionContext";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { round2 } from "../../filters/clientStatus";
import { ATTEMPT_RESULT_LABELS } from "../../config/collectionAttempts";
import SummaryCard from "../common/SummaryCard";
import { ModelosMensagem } from "../common/ModelosMensagem";
import { MODELOS_RECUSA_GESTOR } from "../../config/mensagensAtribuicao";
import {
  AtribuicaoPagamento,
  carregarPainelAtribuicao,
  decidirAtribuicaoPagamento,
  LinhaPainelAtribuicao,
  listarAtribuicoesGestor,
} from "../../services/atribuicoesPagamento";

// Item 66 etapa 2: gestor decide os pedidos "Cliente pagou na loja" (baixa do
// ERP creditada ao cobrador que tratou o cliente). So o cobrador pede (decisao
// do usuario, 2026-11-16). A lista "Elegiveis sem pedido" saiu em 17/11: repetia
// a Conferência de recebimentos, que agora mostra a conversa do cobrador antes
// da baixa e o pedido de cada parcela. A decisao e da RPC decidir_atribuicao_pagamento
// (uma vez por lote; confere de novo a parcela no ERP).
//
// 02/12: nome "Crédito ao cobrador" (o gestor nao lembrava para que servia),
// Ficha, busca, cobrador, ordem (padrao: esperando ha mais tempo), 20 por
// pagina, decidir varios de uma vez e decididos por mes (kit de Correções).

type Ordem = "espera" | "valor" | "pagamento";
const ORDENS: { key: Ordem; label: string }[] = [
  { key: "espera", label: "Esperando há mais tempo" },
  { key: "valor", label: "Maior valor" },
  { key: "pagamento", label: "Pagamento mais recente" },
];

const rotuloResultado = (r: string): string =>
  (ATTEMPT_RESULT_LABELS as Record<string, string>)[r] ?? r;

const dataHora = (iso: string): string =>
  new Date(iso).toLocaleString("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  });

interface Lote {
  lote: string;
  itens: AtribuicaoPagamento[];
  total: number;
}

const chaveCache = (mes: string) => `correcoes|pagosNaLoja|${mes}`;
type CacheLoja = {
  lista: AtribuicaoPagamento[];
  linhas: LinhaPainelAtribuicao[];
};

const PedidosAtribuicao: React.FC = () => {
  const { users } = useCollection();
  // Cache de tela (26/11): voltar a aba mostra o ultimo carregado na hora
  // (o painel leva ~0,4-0,9 s no banco). Acao do gestor recarrega sempre.
  const [mes, setMes] = useState(mesAtualStr);
  const [pedidos, setPedidos] = useState<AtribuicaoPagamento[] | null>(
    () => lerCacheTela<CacheLoja>(chaveCache(mesAtualStr()))?.valor.lista ?? null,
  );
  const [painel, setPainel] = useState<LinhaPainelAtribuicao[]>(
    () => lerCacheTela<CacheLoja>(chaveCache(mesAtualStr()))?.valor.linhas ?? [],
  );
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [acao, setAcao] = useState<"aprovar" | "recusar">("aprovar");
  const [resposta, setResposta] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  // Uma secao por vez (item 38): os cards do topo escolhem qual aparece.
  const [secao, setSecao] = useState<"analise" | "decididos">("analise");
  const [busca, setBusca] = useState("");
  const [cobrador, setCobrador] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("espera");
  const [pagina, setPagina] = useState(1);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [progresso, setProgresso] = useState<string | null>(null);
  // Cliente ja pagou (pode estar quitado): a Ficha precisa dos quitados.
  const fichaCliente = useFichaCliente({ incluirQuitados: true });

  const nomePorId = useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );
  const nome = (id: string | null | undefined) =>
    (id && nomePorId.get(id)) || "Cobrador";

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const { de, ate } = limitesDoMes(mes);
      const [lista, linhas] = await Promise.all([
        listarAtribuicoesGestor(de, ate),
        carregarPainelAtribuicao(),
      ]);
      setPedidos(lista);
      setPainel(linhas);
      gravarCacheTela<CacheLoja>(chaveCache(mes), { lista, linhas });
    } catch (e) {
      console.error("Erro ao carregar pagos na loja:", e);
      setErro(e instanceof Error ? e.message : "Falha ao carregar.");
      setPedidos([]);
    }
  }, [mes]);

  useEffect(() => {
    const cache = lerCacheTela<CacheLoja>(chaveCache(mes));
    if (cache) {
      setPedidos(cache.valor.lista);
      setPainel(cache.valor.linhas);
      if (cache.fresco) return;
    } else {
      setPedidos(null);
    }
    void carregar();
  }, [carregar, mes]);

  const agrupar = (lista: AtribuicaoPagamento[]): Lote[] => {
    const m = new Map<string, Lote>();
    lista.forEach((p) => {
      const l = m.get(p.lote) ?? { lote: p.lote, itens: [], total: 0 };
      l.itens.push(p);
      l.total = round2(l.total + Number(p.valor_aprovado ?? p.valor));
      m.set(p.lote, l);
    });
    return [...m.values()];
  };

  const abertos = useMemo(
    () => agrupar((pedidos ?? []).filter((p) => !p.decisao)),
    [pedidos],
  );
  const decididos = useMemo(
    () => agrupar((pedidos ?? []).filter((p) => p.decisao)),
    [pedidos],
  );

  // ---- filtros, ordem e pagina ----
  const loteCasaBusca = useCallback(
    (l: Lote) => {
      const t = busca.trim().toLowerCase();
      if (!t) return true;
      const p0 = l.itens[0];
      return (
        (p0.cliente ?? "").toLowerCase().includes(t) ||
        documentoCombina(p0.documento, busca)
      );
    },
    [busca],
  );
  const listaSecao = secao === "analise" ? abertos : decididos;
  const porCobrador = useMemo(
    () =>
      contarPorCobrador(
        listaSecao.filter(loteCasaBusca),
        (l) => l.itens[0].solicitado_por_id,
      ),
    [listaSecao, loteCasaBusca],
  );
  const filtrados = useMemo(() => {
    const l = listaSecao.filter(
      (x) =>
        loteCasaBusca(x) &&
        (!cobrador || x.itens[0].solicitado_por_id === cobrador),
    );
    if (secao === "decididos") return l;
    const chave: Record<Ordem, (x: Lote) => number> = {
      espera: (x) => -new Date(x.itens[0].created_at).getTime(),
      valor: (x) => x.total,
      pagamento: (x) => new Date(x.itens[0].data_pagamento).getTime(),
    };
    return [...l].sort(
      (a, b) => chave[ordem](b) - chave[ordem](a) || a.lote.localeCompare(b.lote),
    );
  }, [listaSecao, loteCasaBusca, cobrador, secao, ordem]);
  useEffect(() => setPagina(1), [busca, cobrador, ordem, secao, mes]);
  useEffect(() => setSelecionados(new Set()), [busca, cobrador, secao]);
  const paginaItens = filtrados.slice(
    (pagina - 1) * POR_PAGINA,
    pagina * POR_PAGINA,
  );
  const todosDaPagina =
    paginaItens.length > 0 && paginaItens.every((l) => selecionados.has(l.lote));

  // Conversas por parcela (todos os cobradores), para o detalhe do pedido.
  const conversasPorParcela = useMemo(() => {
    const m = new Map<number, LinhaPainelAtribuicao[]>();
    painel.forEach((l) => {
      const lista = m.get(l.id_parcela) ?? [];
      lista.push(l);
      m.set(l.id_parcela, lista);
    });
    return m;
  }, [painel]);

  const abrir = (lote: string, tipo: "aprovar" | "recusar") => {
    setAberto(lote);
    setAcao(tipo);
    setResposta("");
    setErroAcao(null);
  };

  const decidir = async (l: Lote) => {
    if (acao === "recusar" && !resposta.trim()) {
      setErroAcao("Escreva o motivo da recusa para o cobrador.");
      return;
    }
    setSalvando(true);
    setErroAcao(null);
    try {
      invalidarHistoricoCliente(l.itens[0].documento);
      const r = await decidirAtribuicaoPagamento({
        lote: l.lote,
        aprovar: acao === "aprovar",
        resposta,
      });
      const quem = l.itens[0].cliente ?? l.itens[0].documento;
      setAviso(
        acao === "aprovar"
          ? `Aprovado: ${formatCurrency(Number(r.valor ?? l.total))} creditado a ${nome(
              l.itens[0].solicitado_por_id,
            )} (${quem}).`
          : `Pedido recusado (${quem}).`,
      );
      setAberto(null);
      await carregar();
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : "Falha ao registrar.");
    } finally {
      setSalvando(false);
    }
  };

  /** Decide os lotes marcados, um por vez (mesma RPC; a recusa leva o
   * mesmo motivo para todos). */
  const decidirLote = async () => {
    if (acao === "recusar" && !resposta.trim()) {
      setErroAcao("Escreva o motivo da recusa para os cobradores.");
      return;
    }
    const alvo = abertos.filter((l) => selecionados.has(l.lote));
    setSalvando(true);
    setErroAcao(null);
    let ok = 0;
    let valor = 0;
    const falhas: string[] = [];
    for (const l of alvo) {
      setProgresso(`${ok + falhas.length + 1} de ${alvo.length}`);
      try {
        invalidarHistoricoCliente(l.itens[0].documento);
        const r = await decidirAtribuicaoPagamento({
          lote: l.lote,
          aprovar: acao === "aprovar",
          resposta,
        });
        ok += 1;
        valor += Number(r.valor ?? l.total);
      } catch (e) {
        falhas.push(
          `${l.itens[0].cliente ?? l.itens[0].documento}: ${e instanceof Error ? e.message : "falha"}`,
        );
      }
    }
    setProgresso(null);
    setAviso(
      (acao === "aprovar"
        ? `${ok} ${ok === 1 ? "pedido aprovado" : "pedidos aprovados"} (${formatCurrency(valor)}).`
        : `${ok} ${ok === 1 ? "pedido recusado" : "pedidos recusados"}.`) +
        (falhas.length ? ` ${falhas.length} com falha: ${falhas.join("; ")}` : ""),
    );
    setAberto(null);
    setSelecionados(new Set());
    await carregar();
    setSalvando(false);
  };

  /** Quem conversou com o cliente antes do pagamento, para um lote. */
  const conversasDoLote = (l: Lote) => {
    const porCobrador = new Map<string, LinhaPainelAtribuicao>();
    l.itens.forEach((it) =>
      (conversasPorParcela.get(it.id_parcela) ?? []).forEach((c) => {
        const atual = porCobrador.get(c.cobrador_id);
        if (!atual || c.ultimo_contato_em > atual.ultimo_contato_em)
          porCobrador.set(c.cobrador_id, c);
      }),
    );
    return [...porCobrador.values()];
  };

  const totalAbertos = abertos.reduce((s, l) => s + l.total, 0);
  const aprovados = decididos.filter(
    (l) => l.itens[0].decisao === "aprovado" && !l.itens[0].desfeita_em,
  );
  const desfeitos = decididos.filter((l) => !!l.itens[0].desfeita_em);
  const recusados = decididos.filter((l) => l.itens[0].decisao === "recusado");
  const totalAprovado = aprovados.reduce((s, l) => s + l.total, 0);

  const painelDecisao = (l: Lote | null) => {
    const p0 = l?.itens[0];
    return (
      <div className="rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg p-3 space-y-2">
        {l === null && (
          <p className="text-xs text-gray-700 dark:text-dark-text">
            {acao === "aprovar"
              ? `${selecionados.size} pedidos aprovados: cada valor é creditado ao cobrador que pediu, na data do pagamento.`
              : `${selecionados.size} pedidos recusados, com o mesmo motivo para todos.`}
          </p>
        )}
        <label className="block">
          <span className="text-[11px] font-semibold text-gray-600 dark:text-dark-text-secondary">
            {acao === "aprovar"
              ? "Resposta ao cobrador (opcional)"
              : "Motivo da recusa (obrigatório)"}
          </span>
          {acao === "recusar" && (
            <div className="mt-1">
              <ModelosMensagem
                modelos={MODELOS_RECUSA_GESTOR}
                onEscolher={setResposta}
              />
            </div>
          )}
          <input
            type="text"
            value={resposta}
            onChange={(e) => setResposta(e.target.value)}
            className="mt-0.5 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </label>
        {acao === "aprovar" && l && p0 && (
          <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
            Credita {formatCurrency(l.total)} a {nome(p0.solicitado_por_id)} em{" "}
            {formatDate(p0.data_pagamento)}. O valor vale o que estiver
            baixado no ERP na hora da aprovação.
          </div>
        )}
        {erroAcao && (
          <div className="text-xs text-red-600 dark:text-red-400">{erroAcao}</div>
        )}
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setAberto(null)}
            disabled={salvando}
            className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text"
          >
            Cancelar
          </button>
          <button
            onClick={() => void (l === null ? decidirLote() : decidir(l))}
            disabled={salvando}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 ${
              acao === "aprovar"
                ? "bg-teal-600 hover:bg-teal-700"
                : "bg-red-600 hover:bg-red-700"
            }`}
          >
            {salvando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {salvando
              ? progresso
                ? `Gravando ${progresso}…`
                : "Gravando…"
              : acao === "aprovar"
                ? "Confirmar aprovação"
                : "Confirmar recusa"}
          </button>
        </div>
      </div>
    );
  };

  /** Nome do cliente que abre a Ficha. */
  const nomeCliente = (p0: AtribuicaoPagamento, classe: string) => (
    <>
      <button
        onClick={() => fichaCliente.abrir(p0.documento)}
        title="Abrir a ficha do cliente"
        className={`text-left text-blue-700 dark:text-blue-400 hover:underline ${classe}`}
      >
        {p0.cliente ?? p0.documento}
      </button>
      {fichaCliente.pendente === p0.documento && (
        <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />
      )}
    </>
  );

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div>
        <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
          <Store className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-teal-600 flex-shrink-0" />
          Pedidos de crédito ao cobrador
        </h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
          O cobrador conversou com o cliente e ele foi pagar na loja ou no
          banco. Aprovado, o valor conta no desempenho do cobrador (não mexe na
          parcela nem no caixa).
        </p>
      </div>

      {aviso && (
        <div className="flex items-start justify-between gap-3 rounded-lg bg-teal-50 dark:bg-teal-900/20 px-3 py-2 text-sm text-teal-800 dark:text-teal-300">
          <span>{aviso}</span>
          <button onClick={() => setAviso(null)} className="text-xs font-medium underline">
            ok
          </button>
        </div>
      )}
      {erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}

      {pedidos === null ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Carregando…
        </div>
      ) : (
        <>
          {/* Cards: cada um junta os numeros da secao e a abre ao clicar */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <SummaryCard
              selecionado={secao === "analise"}
              icon={Hourglass}
              title="Em análise"
              value={String(abertos.length)}
              valueTone={abertos.length > 0 ? "red" : "neutral"}
              caption={abertos.length === 1 ? "pedido" : "pedidos"}
              rows={[{ label: "Valor", value: formatCurrency(totalAbertos) }]}
              compact
              onClick={() => setSecao("analise")}
              hint="Mostrar esta lista"
            />
            <SummaryCard
              selecionado={secao === "decididos"}
              icon={ListChecks}
              title={`Decididos em ${nomeDoMes(mes)}`}
              value={String(decididos.length)}
              valueTone="neutral"
              caption={decididos.length === 1 ? "pedido" : "pedidos"}
              rows={[
                {
                  label: "Aprovados",
                  value: `${aprovados.length} · ${formatCurrency(totalAprovado)}`,
                  tone: "green",
                },
                { label: "Recusados", value: String(recusados.length) },
                ...(desfeitos.length > 0
                  ? [{ label: "Desfeitos", value: String(desfeitos.length) }]
                  : []),
              ]}
              compact
              onClick={() => setSecao("decididos")}
              hint="Mostrar esta lista"
            />
          </div>

          {/* Filtros */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <CampoBusca valor={busca} onChange={setBusca} />
              {secao === "analise" ? (
                <select
                  value={ordem}
                  onChange={(e) => setOrdem(e.target.value as Ordem)}
                  aria-label="Ordenar por"
                  className="rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-700 dark:text-dark-text"
                >
                  {ORDENS.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <SeletorMes mes={mes} onChange={setMes} />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <FiltroCobradores
                contagem={porCobrador}
                selecionado={cobrador}
                onChange={setCobrador}
                nomePorId={nomePorId}
              />
            </div>
          </div>
          {fichaCliente.falhou && (
            <div className="text-xs text-amber-700 dark:text-amber-400">
              Não foi possível abrir a ficha deste cliente.
            </div>
          )}

          {/* Em analise */}
          {secao === "analise" && (
            <section className="space-y-2">
              {filtrados.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-gray-600 dark:text-dark-text-secondary">
                    <input
                      type="checkbox"
                      checked={todosDaPagina}
                      onChange={() =>
                        setSelecionados((s) => {
                          const n = new Set(s);
                          paginaItens.forEach((l) =>
                            todosDaPagina ? n.delete(l.lote) : n.add(l.lote),
                          );
                          return n;
                        })
                      }
                      className="h-4 w-4 rounded border-gray-300"
                    />
                    Marcar a página
                  </label>
                  {selecionados.size > 0 && aberto !== "lote" && (
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-gray-800 dark:text-dark-text">
                        {selecionados.size} marcados
                      </span>
                      <button
                        onClick={() => abrir("lote", "aprovar")}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Aprovar
                      </button>
                      <button
                        onClick={() => abrir("lote", "recusar")}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Recusar
                      </button>
                      <button
                        onClick={() => setSelecionados(new Set())}
                        className="text-gray-500 underline"
                      >
                        limpar
                      </button>
                    </div>
                  )}
                </div>
              )}
              {aberto === "lote" && painelDecisao(null)}

              {filtrados.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                  {abertos.length === 0
                    ? "Nenhum pedido esperando decisão."
                    : "Nenhum pedido com estes filtros."}
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {paginaItens.map((l) => {
                    const p0 = l.itens[0];
                    const conversas = conversasDoLote(l);
                    const outros = conversas.filter(
                      (c) => c.cobrador_id !== p0.solicitado_por_id,
                    );
                    const espera = diasDesde(p0.created_at);
                    return (
                      <div key={l.lote} className="px-3 py-3 space-y-2">
                        <div className="flex gap-3">
                          <input
                            type="checkbox"
                            checked={selecionados.has(l.lote)}
                            onChange={() =>
                              setSelecionados((s) => {
                                const n = new Set(s);
                                if (n.has(l.lote)) n.delete(l.lote);
                                else n.add(l.lote);
                                return n;
                              })
                            }
                            className="mt-1 h-4 w-4 flex-shrink-0 rounded border-gray-300"
                            aria-label="Marcar pedido"
                          />
                          <div className="min-w-0 flex-1 flex flex-col lg:flex-row lg:items-start gap-2 lg:gap-4">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="text-sm">
                                {nomeCliente(p0, "font-semibold")}{" "}
                                <span className="text-xs font-normal text-gray-400">
                                  {p0.documento}
                                </span>
                              </div>
                              <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                                {nome(p0.solicitado_por_id)} pediu em{" "}
                                {dataHora(p0.created_at)}
                              </div>
                              <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                                {l.itens
                                  .map(
                                    (it) =>
                                      `venda #${it.venda ?? "—"} parc. ${it.parcela ?? "—"} (${formatCurrency(Number(it.valor))})`,
                                  )
                                  .join(", ")}
                              </div>
                              <div className="text-sm text-gray-700 dark:text-dark-text italic">
                                “{p0.observacao}”
                              </div>
                            </div>
                            <div className="flex lg:flex-col items-center lg:items-end gap-3 lg:gap-0.5 flex-shrink-0 lg:min-w-[9rem]">
                              <div className="text-sm font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
                                {formatCurrency(l.total)}
                              </div>
                              <div className="text-xs text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                                pago em {formatDate(p0.data_pagamento)}
                              </div>
                              <div
                                className={`text-[11px] whitespace-nowrap ${
                                  espera >= 7
                                    ? "font-semibold text-red-600 dark:text-red-400"
                                    : "text-gray-400"
                                }`}
                              >
                                esperando há {espera} {espera === 1 ? "dia" : "dias"}
                              </div>
                            </div>
                            {aberto !== l.lote && (
                              <div className="flex gap-2 flex-shrink-0">
                                <button
                                  onClick={() => abrir(l.lote, "aprovar")}
                                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Aprovar
                                </button>
                                <button
                                  onClick={() => abrir(l.lote, "recusar")}
                                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Recusar
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Prova da tratativa: quem conversou antes do pagamento */}
                        <div className="ml-7 rounded-lg bg-gray-50 dark:bg-dark-bg/40 px-3 py-2 text-xs space-y-0.5">
                          <div className="font-semibold text-gray-700 dark:text-dark-text">
                            Conversas nos 30 dias antes do pagamento
                          </div>
                          {conversas.length === 0 ? (
                            <div className="text-gray-500">
                              Não encontradas agora (a parcela pode ter mudado
                              no ERP). Ao aprovar, o sistema confere de novo.
                            </div>
                          ) : (
                            conversas.map((c) => (
                              <div
                                key={c.cobrador_id}
                                className="text-gray-600 dark:text-dark-text-secondary"
                              >
                                <span className="font-medium text-gray-800 dark:text-dark-text">
                                  {nome(c.cobrador_id)}
                                </span>
                                : {c.contatos}{" "}
                                {c.contatos === 1 ? "conversa" : "conversas"} ·
                                última em {dataHora(c.ultimo_contato_em)} (
                                {rotuloResultado(c.ultimo_resultado)})
                              </div>
                            ))
                          )}
                          {outros.length > 0 && (
                            <div className="flex items-center gap-1 pt-1 text-amber-700 dark:text-amber-400 font-medium">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Outro cobrador também conversou com o cliente
                              antes do pagamento.
                            </div>
                          )}
                        </div>

                        {aberto === l.lote && painelDecisao(l)}
                      </div>
                    );
                  })}
                </div>
              )}
              <Pagination
                page={pagina}
                total={filtrados.length}
                perPage={POR_PAGINA}
                onChange={setPagina}
              />
            </section>
          )}

          {secao === "decididos" && (
            <section className="space-y-2">
              {filtrados.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                  Nenhum pedido decidido em {nomeDoMes(mes)}
                  {busca || cobrador ? " com estes filtros" : ""}.
                </div>
              ) : (
                <ul className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {paginaItens.map((l) => {
                    const p0 = l.itens[0];
                    const desfeito = !!p0.desfeita_em;
                    const aprovado = p0.decisao === "aprovado" && !desfeito;
                    return (
                      <li
                        key={l.lote}
                        className="px-3 py-2 text-xs text-gray-600 dark:text-dark-text-secondary space-y-2"
                      >
                        <div className={desfeito ? "line-through decoration-gray-400" : ""}>
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              desfeito
                                ? "text-gray-500 dark:text-dark-text-secondary"
                                : aprovado
                                  ? "text-teal-600 dark:text-teal-400"
                                  : "text-red-600 dark:text-red-400"
                            }`}
                          >
                            {desfeito ? (
                              <Undo2 className="h-3 w-3" />
                            ) : aprovado ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <XCircle className="h-3 w-3" />
                            )}
                            {desfeito ? "Desfeito" : aprovado ? "Aprovado" : "Recusado"}
                          </span>{" "}
                          {p0.excecao && (
                            <span
                              className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                              title={`Atribuído pelo gestor sem pedido: ${p0.observacao}`}
                            >
                              exceção do gestor
                            </span>
                          )}{" "}
                          · {nomeCliente(p0, "font-medium")} ·{" "}
                          {nome(p0.solicitado_por_id)} · {formatCurrency(l.total)} pago em{" "}
                          {formatDate(p0.data_pagamento)} · decidido por{" "}
                          {(p0.decidido_por_id && nomePorId.get(p0.decidido_por_id)) ||
                            "gestor"}{" "}
                          em{" "}
                          {p0.decidido_em
                            ? new Date(p0.decidido_em).toLocaleDateString("pt-BR")
                            : ""}
                          {p0.resposta && ` — ${p0.resposta}`}
                        </div>
                        {desfeito && (
                          <div className="text-gray-500 dark:text-dark-text-secondary">
                            Desfeito por{" "}
                            {(p0.desfeita_por_id && nomePorId.get(p0.desfeita_por_id)) ||
                              "gestor"}{" "}
                            em {dataHora(p0.desfeita_em as string)} —{" "}
                            {p0.desfeita_motivo}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              <Pagination
                page={pagina}
                total={filtrados.length}
                perPage={POR_PAGINA}
                onChange={setPagina}
              />
            </section>
          )}
        </>
      )}

      {fichaCliente.ficha}
    </div>
  );
};

export default PedidosAtribuicao;
