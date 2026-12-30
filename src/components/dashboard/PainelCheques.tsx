import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  Eye,
  Lightbulb,
  Loader2,
  RotateCcw,
  Store,
  Tag,
  UserCheck,
} from "lucide-react";
import Pagination from "../common/Pagination";
import { CampoBusca, MarcaSelecao } from "../common/KitListaGestor";
import FiltroMultiplo from "../common/FiltroMultiplo";
import {
  BotaoExcel,
  BotaoLimparFiltros,
  BotaoSairSelecao,
  MenuSelecionar,
} from "../common/AcoesLista";
import { useSelecaoLista } from "../../hooks/useSelecaoLista";
import { excelCheques } from "../../utils/correcoesExcel";
import { documentoCombina } from "../../filters/documento";
import {
  pilulaMenu,
  POR_PAGINA_CORRECOES as POR_PAGINA,
} from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import { gravarCacheTela, lerCacheTela } from "../../utils/cacheTela";
import { SaldoAberto } from "../common/SaldoAberto";
import { useCollection } from "../../contexts/CollectionContext";
import { formatCurrency } from "../../utils/formatters";
import {
  DIAS_CONFERIR_CHEQUE,
  GRUPO_CHEQUE_LABEL,
  GrupoCheque,
} from "../../config/cheque";
import {
  LinhaPainelCheque,
  carregarPainelCheques,
  dispensarSugestaoCheque,
  mensagemErroCheque,
} from "../../utils/cheques";
import MarcarChequeInline from "./MarcarChequeInline";
import ChequesPreDatados from "./ChequesPreDatados";

// Item 87 (2026-11-23): painel do gestor para clientes em CONDICAO DE
// CHEQUE. Nenhum deles fica com cobrador -- a trava e no banco
// (clientes_condicao_cheque). Aqui o gestor acompanha os cheques em carteira
// do Ciclone, marca/desmarca "Paga em cheque" e ve as sugestoes.
// 02/12 (kit de Correções): busca, filtro por loja, maior valor primeiro,
// 20 por pagina; o nome abre a Ficha (antes o botao sumia quando a carteira
// ainda nao tinha carregado).
// 08/12 ("cheques para manter na cobranca"): Sugestoes ganham "Manter na
// cobranca" -- o gestor diz que nao e cheque, o cliente segue com o cobrador
// e vai para "Mantidos na cobranca" (volta se o Ciclone trouxer cheque novo).

// Data pura (YYYY-MM-DD) vai direto; data com hora (marcado_em, saiu_em sao
// timestamptz em UTC) vira o dia de Brasilia -- cortar os 10 primeiros
// caracteres mostrava o dia seguinte depois das 21h.
const dataBR = (iso: string | null) => {
  if (!iso) return "";
  if (iso.length <= 10) return iso.split("-").reverse().join("/");
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString("pt-BR");
};

const ORDEM: GrupoCheque[] = [
  "cheque_conferir",
  "sugestao",
  "cheque_carteira",
  "paga_em_cheque",
  "dispensada",
];

// Abas internas (30/12): cada uma responde uma pergunta. Antes eram quatro
// cards de mesmo peso com a lista de cheques pre-datados no meio.
type Aba = "decidir" | "acompanhar" | "compensar";
const GRUPOS_DA_ABA: Record<Aba, GrupoCheque[]> = {
  decidir: ["cheque_conferir", "sugestao"],
  acompanhar: ["cheque_carteira", "paga_em_cheque", "dispensada"],
  compensar: [],
};
const ICONE_GRUPO: Record<GrupoCheque, React.ElementType> = {
  cheque_conferir: AlertTriangle,
  sugestao: Lightbulb,
  dispensada: UserCheck,
  cheque_carteira: Banknote,
  paga_em_cheque: Tag,
};
/** Texto de apoio do titulo: o que e e o que fazer. */
const EXPLICA_ABA: Record<Aba, string> = {
  decidir: `Cheque vencido há mais de ${DIAS_CONFERIR_CHEQUE} dias: confirme com o financeiro se compensou ou voltou. Já pagou em cheque: diga se a dívida de agora também será.`,
  acompanhar:
    "Cheque em carteira entra e sai sozinho pelo Ciclone. Quem paga em cheque foi marcado por um gestor. Esses dois ficam sem cobrador; os mantidos seguem na cobrança.",
  compensar:
    "Cheques pré-datados: na data de cada um, contam como recebidos sozinhos. Se algum voltar, marque aqui.",
};
const BOTAO_LINHA =
  "inline-flex items-center justify-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:text-dark-text dark:hover:bg-dark-bg";

const CHAVE_CACHE_CHEQUES = "correcoes|cheques";

const PainelCheques: React.FC = () => {
  const { users, refreshCollections } = useCollection();
  // Cache de tela (26/11): voltar a aba mostra o ultimo carregado na hora.
  const [linhas, setLinhas] = useState<LinhaPainelCheque[] | null>(
    () => lerCacheTela<LinhaPainelCheque[]>(CHAVE_CACHE_CHEQUES)?.valor ?? null,
  );
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("decidir");
  const [semGrupos, setSemGrupos] = useState<Set<string>>(new Set());
  const [qtdCompensar, setQtdCompensar] = useState<number | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  // Filtro de marcar varios: guarda o que foi DESMARCADO (vazio = todas).
  const [semLojas, setSemLojas] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(1);
  const [lote, setLote] = useState<{ feitos: number; total: number } | null>(null);
  const [gravandoDoc, setGravandoDoc] = useState<string | null>(null);

  const nomePorId = useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const dados = await carregarPainelCheques();
      setLinhas(dados);
      gravarCacheTela(CHAVE_CACHE_CHEQUES, dados);
    } catch (e) {
      console.error("Erro ao carregar painel de cheques:", e);
      setErro(mensagemErroCheque(e));
      setLinhas([]);
    }
  }, []);

  useEffect(() => {
    if (lerCacheTela(CHAVE_CACHE_CHEQUES)?.fresco) return;
    void carregar();
  }, [carregar]);

  const porGrupo = useMemo(() => {
    const m = new Map<GrupoCheque, LinhaPainelCheque[]>(
      ORDEM.map((g) => [g, []]),
    );
    (linhas ?? []).forEach((l) => m.get(l.grupo as GrupoCheque)?.push(l));
    return m;
  }, [linhas]);

  // Abre na primeira aba com algo, so ate o gestor escolher uma: decidir o
  // ultimo da lista nao pode joga-lo para outra aba.
  const escolheuAba = useRef(false);
  useEffect(() => {
    if (escolheuAba.current || !linhas || erro || qtdCompensar === null) return;
    escolheuAba.current = true;
    const tem = (a: Aba) =>
      GRUPOS_DA_ABA[a].some((g) => (porGrupo.get(g) ?? []).length > 0);
    if (tem("decidir")) return;
    if (qtdCompensar > 0) setAba("compensar");
    else if (tem("acompanhar")) setAba("acompanhar");
  }, [linhas, porGrupo, erro, qtdCompensar]);

  const daAba = useMemo(
    () => GRUPOS_DA_ABA[aba].flatMap((g) => porGrupo.get(g) ?? []),
    [porGrupo, aba],
  );
  const casaBusca = useCallback(
    (l: LinhaPainelCheque) => {
      const t = busca.trim().toLowerCase();
      return (
        !t ||
        (l.cliente ?? "").toLowerCase().includes(t) ||
        documentoCombina(l.documento, busca) ||
        String(l.codigo_cliente_erp ?? "") === t
      );
    },
    [busca],
  );
  const opcoesLoja = useMemo(() => {
    const m = new Map<string, number>();
    daAba.forEach((l) => {
      const k = l.loja || "Sem loja";
      m.set(k, (m.get(k) ?? 0) + (casaBusca(l) && !semGrupos.has(l.grupo) ? 1 : 0));
    });
    return [...m.entries()]
      .map(([nome, qtd]) => ({ id: nome, nome, qtd }))
      .sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [daAba, casaBusca, semGrupos]);
  const opcoesGrupo = GRUPOS_DA_ABA[aba].map((g) => ({
    id: g,
    nome: GRUPO_CHEQUE_LABEL[g],
    qtd: daAba.filter(
      (l) => l.grupo === g && casaBusca(l) && !semLojas.has(l.loja || "Sem loja"),
    ).length,
  }));
  // Maior valor primeiro: cheque em carteira + o que esta vencido.
  const lista = useMemo(
    () =>
      daAba
        .filter(
          (l) =>
            casaBusca(l) && !semGrupos.has(l.grupo) && !semLojas.has(l.loja || "Sem loja"),
        )
        .sort(
          (a, b) =>
            (Number(b.cheques_valor) || 0) + (Number(b.vencido) || 0) -
              ((Number(a.cheques_valor) || 0) + (Number(a.vencido) || 0)) ||
            a.documento.localeCompare(b.documento),
        ),
    [daAba, casaBusca, semGrupos, semLojas],
  );
  useEffect(() => setPagina(1), [busca, semLojas, semGrupos, aba]);
  const temFiltro = !!busca.trim() || semLojas.size > 0 || semGrupos.size > 0;
  const limparFiltros = () => {
    setBusca("");
    setSemLojas(new Set());
    setSemGrupos(new Set());
  };
  const trocarAba = (nova: Aba) => {
    escolheuAba.current = true;
    if (nova === aba) return;
    // Loja ou situacao desmarcada numa aba pode nem existir na outra.
    setSemLojas(new Set());
    setSemGrupos(new Set());
    selecao.sair();
    setAberto(null);
    setAba(nova);
  };
  const selecao = useSelecaoLista(lista, (l) => l.documento);
  const sairDaSelecao = selecao.sair;
  const iniciarSelecao = (todos: boolean) => {
    setAberto(null);
    selecao.iniciar(todos);
  };
  const itensExcel = selecao.ativa ? selecao.marcados : lista;
  const baixarExcel = () =>
    excelCheques(itensExcel, ABAS.find((a) => a.id === aba)!.rotulo, (id) => (id && nomePorId.get(id)) || "");
  const paginaItens = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const qtd = (g: GrupoCheque) => (porGrupo.get(g) ?? []).length;

  // Marcar/desmarcar tambem existe na Ficha: ao fechar, recarrega.
  const ficha = useFichaCliente({
    incluirQuitados: true,
    onFechar: () => void carregar(),
  });

  const depoisDeMarcar = async (
    l: LinhaPainelCheque,
    marcar: boolean,
    r: { retirado_da_carteira: boolean; segue_em_condicao: boolean },
  ) => {
    setAberto(null);
    setAviso(
      marcar
        ? `${l.cliente} marcado como "Paga em cheque".${r.retirado_da_carteira ? " Saiu da carteira do cobrador." : ""}`
        : r.segue_em_condicao
          ? `${l.cliente} desmarcado, mas continua fora da carteira: ainda tem cheque em carteira no Ciclone.`
          : `${l.cliente} desmarcado. Volta para a distribuição normal da carteira.`,
    );
    await Promise.all([
      carregar(),
      r.retirado_da_carteira ? refreshCollections() : Promise.resolve(),
    ]);
  };

  // Manter na cobranca / voltar as Sugestoes: um clique (desfaz pela lista
  // "Mantidos na cobranca"). Nao mexe na carteira.
  const manterNaCobranca = async (l: LinhaPainelCheque, manter: boolean) => {
    setGravandoDoc(l.documento);
    setErro(null);
    try {
      await dispensarSugestaoCheque(l.documento, manter);
      setAviso(
        manter
          ? `${l.cliente} continua na cobrança. Só volta para esta lista se pagar em cheque de novo no Ciclone.`
          : `${l.cliente} voltou para "${GRUPO_CHEQUE_LABEL.sugestao}".`,
      );
      await carregar();
    } catch (e) {
      setErro(mensagemErroCheque(e));
    } finally {
      setGravandoDoc(null);
    }
  };

  /** O mesmo para os selecionados; o que falhar continua marcado. So vale para
   * quem ja pagou em cheque (manter) ou ja foi mantido (rever). */
  const grupoLote: GrupoCheque = aba === "decidir" ? "sugestao" : "dispensada";
  const marcadosLote = selecao.marcados.filter((l) => l.grupo === grupoLote);
  const manterSelecionados = async (manter: boolean) => {
    const alvo = marcadosLote;
    if (!alvo.length) return;
    setErro(null);
    const falhas: LinhaPainelCheque[] = [];
    let feitos = 0;
    setLote({ feitos, total: alvo.length });
    for (const l of alvo) {
      try {
        await dispensarSugestaoCheque(l.documento, manter);
      } catch (e) {
        console.error("Erro ao gravar a decisão do cheque:", l.documento, e);
        falhas.push(l);
      }
      setLote({ feitos: ++feitos, total: alvo.length });
    }
    const ok = alvo.length - falhas.length;
    if (ok > 0)
      setAviso(
        `${ok} ${ok === 1 ? "cliente" : "clientes"} ${
          manter
            ? ok === 1 ? "mantido na cobrança." : "mantidos na cobrança."
            : `de volta em "${GRUPO_CHEQUE_LABEL.sugestao}".`
        }`,
      );
    await carregar();
    if (falhas.length) {
      selecao.manter(falhas.map((l) => l.documento));
      setErro(`Não foi possível gravar: ${falhas.map((l) => l.cliente).join(", ")}.`);
    } else selecao.sair();
    setLote(null);
  };

  const totalDecidir = qtd("cheque_conferir") + qtd("sugestao");
  const ABAS: { id: Aba; rotulo: string; icone: React.ElementType; qtd: number | null }[] = [
    { id: "decidir", rotulo: "Para decidir", icone: Lightbulb, qtd: linhas ? totalDecidir : null },
    {
      id: "acompanhar",
      rotulo: "Acompanhar",
      icone: Eye,
      qtd: linhas ? GRUPOS_DA_ABA.acompanhar.reduce((n, g) => n + qtd(g), 0) : null,
    },
    { id: "compensar", rotulo: "Cheques a compensar", icone: CalendarClock, qtd: qtdCompensar },
  ];

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
            <Banknote className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-amber-600 flex-shrink-0" />
            Cheques
          </h2>
          <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
            {EXPLICA_ABA[aba]}
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Cheques"
          className="inline-flex flex-wrap gap-0.5 rounded-lg bg-gray-100 dark:bg-dark-bg p-0.5"
        >
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="tab"
              aria-selected={aba === a.id}
              onClick={() => trocarAba(a.id)}
              disabled={!!lote}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-semibold transition-all touch-manipulation ${
                aba === a.id
                  ? "bg-white dark:bg-dark-bg-secondary text-blue-600 dark:text-blue-400 shadow-sm"
                  : "text-gray-600 dark:text-dark-text-secondary hover:text-gray-900 dark:hover:text-dark-text"
              }`}
            >
              <a.icone className="h-4 w-4" />
              {a.rotulo}
              {a.qtd !== null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                    a.id === "decidir" && a.qtd > 0
                      ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
                      : "bg-gray-200 text-gray-600 dark:bg-dark-border dark:text-dark-text-secondary"
                  }`}
                >
                  {a.qtd}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {aviso && (
        <div className="flex items-start justify-between gap-3 rounded-lg bg-teal-50 dark:bg-teal-900/20 px-3 py-2 text-sm text-teal-800 dark:text-teal-300">
          <span>{aviso}</span>
          <button
            onClick={() => setAviso(null)}
            className="text-xs font-medium underline"
          >
            ok
          </button>
        </div>
      )}
      {erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}

      {/* Fica montado: a contagem da aba vem dele. */}
      <div className={aba === "compensar" ? "" : "hidden"}>
        <ChequesPreDatados
          onAbrirFicha={(doc) => ficha.abrir(doc)}
          fichaPendente={ficha.pendente}
          onContagem={setQtdCompensar}
        />
      </div>

      {aba === "compensar" ? null : linhas === null ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Carregando…
        </div>
      ) : (
        <>
          <section className="space-y-2">
            {daAba.length > 0 && (
              <div className="space-y-2">
                <CampoBusca
                  valor={busca}
                  onChange={setBusca}
                  placeholder="Buscar por nome, CPF ou código"
                />
            <div className="flex flex-wrap items-center gap-1.5">
              <FiltroMultiplo
                opcoes={opcoesGrupo}
                excluidos={semGrupos}
                onChange={setSemGrupos}
                textos={{
                  todos: "Todas as situações",
                  nenhum: "Nenhuma situação",
                  plural: "situações",
                }}
                pilula={{
                  icone: <Tag className="h-3 w-3" />,
                  classe: pilulaMenu(semGrupos.size > 0),
                }}
              />
              {opcoesLoja.length > 1 && (
                <FiltroMultiplo
                  opcoes={opcoesLoja}
                  excluidos={semLojas}
                  onChange={setSemLojas}
                  textos={{ todos: "Todas as lojas", nenhum: "Nenhuma loja", plural: "lojas" }}
                  pilula={{
                    icone: <Store className="h-3 w-3" />,
                    classe: pilulaMenu(semLojas.size > 0),
                  }}
                />
              )}
              {temFiltro && <BotaoLimparFiltros onClick={limparFiltros} />}
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {selecao.ativa && (porGrupo.get(grupoLote) ?? []).length > 0 && (
                  <button
                    type="button"
                    onClick={() => void manterSelecionados(aba === "decidir")}
                    disabled={!!lote || marcadosLote.length === 0}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    {lote ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : aba === "decidir" ? (
                      <UserCheck className="h-4 w-4" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    {lote
                      ? `Gravando ${lote.feitos}/${lote.total}`
                      : `${aba === "decidir" ? "Manter na cobrança" : "Rever mantidos"} (${marcadosLote.length})`}
                  </button>
                )}
                {!selecao.ativa && (
                  <MenuSelecionar total={lista.length} onIniciar={iniciarSelecao} />
                )}
                <BotaoExcel
                  total={itensExcel.length}
                  selecionando={selecao.ativa}
                  onClick={baixarExcel}
                />
                {selecao.ativa && <BotaoSairSelecao onClick={sairDaSelecao} disabled={!!lote} />}
              </div>
            </div>
              </div>
            )}
            {ficha.falhou && (
              <div className="text-xs text-amber-700 dark:text-amber-400">
                Não foi possível abrir a ficha deste cliente.
              </div>
            )}
            {lista.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                {daAba.length === 0
                  ? "Nenhum cliente nesta lista."
                  : "Nenhum cliente com estes filtros."}
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border">
                {paginaItens.map((l) => {
                  const podeDesmarcar = l.paga_em_cheque;
                  const podeMarcar = !l.paga_em_cheque;
                  const grupo = l.grupo as GrupoCheque;
                  const IconeGrupo = ICONE_GRUPO[grupo];
                  return (
                    <div
                      key={l.documento}
                      onClickCapture={selecao.cliqueLinha(l.documento, !!lote)}
                      className={`px-3 py-3 space-y-2 ${selecao.classeLinha(l.documento)}`}
                    >
                      <div className="flex items-start gap-2.5">
                      {selecao.ativa && (
                        <MarcaSelecao
                          className="mt-0.5"
                          marcado={selecao.marcado(l.documento)}
                          onChange={() => selecao.alternar(l.documento)}
                        />
                      )}
                      <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-start gap-2 sm:gap-6">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                            <button
                              onClick={() => ficha.abrir(l.documento)}
                              title="Abrir a ficha do cliente"
                              className="text-left font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              {l.cliente}
                            </button>
                            {ficha.pendente === l.documento && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            )}
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                grupo === "cheque_conferir"
                                  ? "bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300"
                                  : "bg-gray-100 text-gray-600 dark:bg-dark-bg dark:text-dark-text-secondary"
                              }`}
                            >
                              <IconeGrupo className="h-3 w-3" />
                              {GRUPO_CHEQUE_LABEL[grupo]}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500 dark:text-dark-text-secondary">
                            <span>
                              {l.documento}
                              {l.codigo_cliente_erp ? ` · Cód. ${l.codigo_cliente_erp}` : ""}
                            </span>
                            {l.loja && (
                              <span className="inline-flex items-center gap-1">
                                <Store className="h-3 w-3" />
                                {l.loja}
                              </span>
                            )}
                          </div>

                          {l.cheques_qtd > 0 && l.cheque_venc_mais_antigo && (
                            <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                              {l.dias_cheque_vencido
                                ? `Cheque venceu em ${dataBR(l.cheque_venc_mais_antigo)}, há ${l.dias_cheque_vencido} ${l.dias_cheque_vencido === 1 ? "dia" : "dias"}`
                                : `Cheque vence em ${dataBR(l.cheque_venc_mais_antigo)}`}
                            </div>
                          )}

                          {l.paga_em_cheque && (
                            <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                              Marcado por{" "}
                              {(l.marcado_por && nomePorId.get(l.marcado_por)) || "gestor"}{" "}
                              em {dataBR(l.marcado_em)}
                              {l.motivo && (
                                <span className="italic"> — “{l.motivo}”</span>
                              )}
                            </div>
                          )}

                          {l.grupo === "dispensada" && (
                            <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                              Decidido por{" "}
                              {(l.marcado_por && nomePorId.get(l.marcado_por)) || "gestor"}{" "}
                              em {dataBR(l.marcado_em)}
                              {l.motivo && (
                                <span className="italic"> — “{l.motivo}”</span>
                              )}
                            </div>
                          )}

                          {(l.grupo === "sugestao" || l.grupo === "dispensada") &&
                            l.ultima_baixa_cheque && (
                            <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                              Última baixa em cheque no Ciclone:{" "}
                              {dataBR(l.ultima_baixa_cheque)}
                              {l.cobrador_atual && (
                                <>
                                  {" "}· hoje com{" "}
                                  {nomePorId.get(l.cobrador_atual) ?? "cobrador"}
                                </>
                              )}
                            </div>
                          )}


                          {l.grupo !== "sugestao" && l.grupo !== "dispensada" && l.saiu_de && (
                            <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                              Saiu da carteira de{" "}
                              {nomePorId.get(l.saiu_de) ?? "cobrador"} em{" "}
                              {dataBR(l.saiu_em)}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-shrink-0 flex-wrap items-baseline gap-x-3 sm:block sm:min-w-[9rem] sm:text-right">
                          {l.cheques_qtd > 0 && (
                            <div className="whitespace-nowrap text-base font-bold tabular-nums text-gray-900 dark:text-dark-text">
                              {formatCurrency(Number(l.cheques_valor))}{" "}
                              <span className="text-xs font-normal">
                                em {l.cheques_qtd} {l.cheques_qtd === 1 ? "cheque" : "cheques"}
                              </span>
                            </div>
                          )}
                          <SaldoAberto
                            variante="linhas"
                            saldo={{
                              vencido: Number(l.vencido) || 0,
                              aVencer: Number(l.a_vencer) || 0,
                            }}
                          />
                        </div>

                        {aberto !== l.documento && !selecao.ativa && (
                          <div className="flex flex-shrink-0 flex-wrap gap-2 sm:w-44 sm:flex-col">
                            {podeMarcar && (
                              <button
                                onClick={() => setAberto(l.documento)}
                                title="Sai da carteira do cobrador e fica só com o gestor"
                                className={BOTAO_LINHA}
                              >
                                <Tag className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                Paga em cheque
                              </button>
                            )}
                            {l.grupo === "sugestao" && (
                              <button
                                onClick={() => void manterNaCobranca(l, true)}
                                disabled={gravandoDoc !== null}
                                title="Não é cheque: o cliente continua com o cobrador e sai desta lista"
                                className={BOTAO_LINHA}
                              >
                                {gravandoDoc === l.documento ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                                )}
                                Manter na cobrança
                              </button>
                            )}
                            {l.grupo === "dispensada" && (
                              <button
                                onClick={() => void manterNaCobranca(l, false)}
                                disabled={gravandoDoc !== null}
                                title="Volta para a lista de quem já pagou em cheque, para decidir de novo"
                                className={BOTAO_LINHA}
                              >
                                {gravandoDoc === l.documento ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3.5 w-3.5" />
                                )}
                                Rever
                              </button>
                            )}
                            {podeDesmarcar && (
                              <button
                                onClick={() => setAberto(l.documento)}
                                title="Volta para a distribuição normal da carteira"
                                className={BOTAO_LINHA}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Desmarcar
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      </div>
                      {aberto === l.documento && (
                        <MarcarChequeInline
                          documento={l.documento}
                          marcar={!l.paga_em_cheque}
                          escuro
                          onCancelar={() => setAberto(null)}
                          onFeito={(r) => void depoisDeMarcar(l, !l.paga_em_cheque, r)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <Pagination page={pagina} total={lista.length} perPage={POR_PAGINA} onChange={setPagina} />
          </section>
        </>
      )}

      {ficha.ficha}
    </div>
  );
};

export default PainelCheques;
