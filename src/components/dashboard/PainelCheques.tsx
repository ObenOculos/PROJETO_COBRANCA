import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Banknote,
  Lightbulb,
  Loader2,
  Store,
  Tag,
  UserCheck,
} from "lucide-react";
import SummaryCard from "../common/SummaryCard";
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
  MESES_SUGESTAO_CHEQUE,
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
  "cheque_carteira",
  "paga_em_cheque",
  "sugestao",
  "dispensada",
];

const CHAVE_CACHE_CHEQUES = "correcoes|cheques";

const PainelCheques: React.FC = () => {
  const { users, refreshCollections } = useCollection();
  // Cache de tela (26/11): voltar a aba mostra o ultimo carregado na hora.
  const [linhas, setLinhas] = useState<LinhaPainelCheque[] | null>(
    () => lerCacheTela<LinhaPainelCheque[]>(CHAVE_CACHE_CHEQUES)?.valor ?? null,
  );
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [grupo, setGrupo] = useState<GrupoCheque>("cheque_conferir");
  const [aberto, setAberto] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  // Filtro de marcar varios: guarda o que foi DESMARCADO (vazio = todas).
  const [semLojas, setSemLojas] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(1);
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

  // Abre no primeiro grupo com algo, na primeira carga.
  useEffect(() => {
    if (!linhas) return;
    if ((porGrupo.get(grupo) ?? []).length === 0) {
      const primeiro = ORDEM.find((g) => (porGrupo.get(g) ?? []).length > 0);
      if (primeiro) setGrupo(primeiro);
    }
    // so na carga
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linhas]);

  const doGrupo = useMemo(() => porGrupo.get(grupo) ?? [], [porGrupo, grupo]);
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
    doGrupo.forEach((l) => {
      const k = l.loja || "Sem loja";
      m.set(k, (m.get(k) ?? 0) + (casaBusca(l) ? 1 : 0));
    });
    return [...m.entries()]
      .map(([nome, qtd]) => ({ id: nome, nome, qtd }))
      .sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [doGrupo, casaBusca]);
  // Maior valor primeiro: cheque em carteira + o que esta vencido.
  const lista = useMemo(
    () =>
      doGrupo
        .filter((l) => casaBusca(l) && !semLojas.has(l.loja || "Sem loja"))
        .sort(
          (a, b) =>
            (Number(b.cheques_valor) || 0) + (Number(b.vencido) || 0) -
              ((Number(a.cheques_valor) || 0) + (Number(a.vencido) || 0)) ||
            a.documento.localeCompare(b.documento),
        ),
    [doGrupo, casaBusca, semLojas],
  );
  useEffect(() => setPagina(1), [busca, semLojas, grupo]);
  const temFiltro = !!busca.trim() || semLojas.size > 0;
  const limparFiltros = () => {
    setBusca("");
    setSemLojas(new Set());
  };
  const trocarGrupo = (g: GrupoCheque) => {
    // Loja desmarcada num grupo pode nem existir no outro.
    if (g !== grupo) setSemLojas(new Set());
    selecao.sair();
    setGrupo(g);
  };
  const selecao = useSelecaoLista(lista, (l) => l.documento);
  const sairDaSelecao = selecao.sair;
  const iniciarSelecao = (todos: boolean) => {
    setAberto(null);
    selecao.iniciar(todos);
  };
  const itensExcel = selecao.ativa ? selecao.marcados : lista;
  const baixarExcel = () =>
    excelCheques(itensExcel, grupo, (id) => (id && nomePorId.get(id)) || "");
  const paginaItens = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const soma = (g: GrupoCheque, f: (l: LinhaPainelCheque) => number) =>
    (porGrupo.get(g) ?? []).reduce((s, l) => s + (Number(f(l)) || 0), 0);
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
          ? `${l.cliente} continua na cobrança e saiu das Sugestões. Só volta se pagar em cheque de novo no Ciclone.`
          : `${l.cliente} voltou para as Sugestões.`,
      );
      await carregar();
    } catch (e) {
      setErro(mensagemErroCheque(e));
    } finally {
      setGravandoDoc(null);
    }
  };

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div>
        <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
          <Banknote className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-amber-600 flex-shrink-0" />
          Clientes em condição de cheque
        </h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
          Estes clientes não ficam com nenhum cobrador: só o gestor trata.
          Cheque em carteira no Ciclone entra e sai sozinho (quando o financeiro
          dá baixa ou passa para devolvido). &quot;Paga em cheque&quot; é marcado aqui
          ou na ficha do cliente.
        </p>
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

      <ChequesPreDatados
        onAbrirFicha={(doc) => ficha.abrir(doc)}
        fichaPendente={ficha.pendente}
      />

      {linhas === null ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Carregando…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
            <SummaryCard
              selecionado={grupo === "cheque_conferir"}
              icon={AlertTriangle}
              title={GRUPO_CHEQUE_LABEL.cheque_conferir}
              value={String(qtd("cheque_conferir"))}
              valueTone={qtd("cheque_conferir") > 0 ? "red" : "neutral"}
              caption={qtd("cheque_conferir") === 1 ? "cliente" : "clientes"}
              rows={[
                {
                  label: `Cheques vencidos há +${DIAS_CONFERIR_CHEQUE} dias`,
                  value: formatCurrency(soma("cheque_conferir", (l) => l.cheques_valor)),
                },
              ]}
              compact
              onClick={() => trocarGrupo("cheque_conferir")}
              hint="Compensou (falta baixa) ou voltou? Confirmar com o financeiro"
            />
            <SummaryCard
              selecionado={grupo === "cheque_carteira"}
              icon={Banknote}
              title={GRUPO_CHEQUE_LABEL.cheque_carteira}
              value={String(qtd("cheque_carteira"))}
              valueTone="neutral"
              caption={qtd("cheque_carteira") === 1 ? "cliente" : "clientes"}
              rows={[
                {
                  label: "Cheques no prazo",
                  value: formatCurrency(soma("cheque_carteira", (l) => l.cheques_valor)),
                },
              ]}
              compact
              onClick={() => trocarGrupo("cheque_carteira")}
              hint="Mostrar esta lista"
            />
            <SummaryCard
              selecionado={grupo === "paga_em_cheque"}
              icon={Tag}
              title={GRUPO_CHEQUE_LABEL.paga_em_cheque}
              value={String(qtd("paga_em_cheque"))}
              valueTone="neutral"
              caption="marcados pelo gestor"
              rows={[
                {
                  label: "Vencido",
                  value: formatCurrency(soma("paga_em_cheque", (l) => l.vencido)),
                  tone: "red",
                },
                {
                  label: "A vencer",
                  value: formatCurrency(soma("paga_em_cheque", (l) => l.a_vencer)),
                },
              ]}
              compact
              onClick={() => trocarGrupo("paga_em_cheque")}
              hint="Mostrar esta lista"
            />
            <SummaryCard
              selecionado={grupo === "sugestao"}
              icon={Lightbulb}
              title={GRUPO_CHEQUE_LABEL.sugestao}
              value={String(qtd("sugestao"))}
              valueTone="neutral"
              caption={`pagaram em cheque (${MESES_SUGESTAO_CHEQUE} meses)`}
              rows={[
                {
                  label: "Vencido",
                  value: formatCurrency(soma("sugestao", (l) => l.vencido)),
                  tone: "red",
                },
                {
                  label: "A vencer",
                  value: formatCurrency(soma("sugestao", (l) => l.a_vencer)),
                },
              ]}
              compact
              onClick={() => trocarGrupo("sugestao")}
              hint="Clientes que pagaram em cheque no Ciclone. Nada é marcado sozinho"
            />
          </div>

          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                {GRUPO_CHEQUE_LABEL[grupo]} ({lista.length})
              </h3>
              {grupo === "sugestao" && qtd("dispensada") > 0 && (
                <button
                  onClick={() => trocarGrupo("dispensada")}
                  className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-300"
                >
                  Ver os mantidos na cobrança ({qtd("dispensada")})
                </button>
              )}
              {grupo === "dispensada" && (
                <button
                  onClick={() => trocarGrupo("sugestao")}
                  className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-300"
                >
                  ← Voltar às Sugestões
                </button>
              )}
            </div>
            {doGrupo.length > 0 && (
              <div className="space-y-2">
                <CampoBusca
                  valor={busca}
                  onChange={setBusca}
                  placeholder="Buscar por nome, CPF ou código"
                />
            <div className="flex flex-wrap items-center gap-1.5">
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
                {!selecao.ativa && (
                  <MenuSelecionar total={lista.length} onIniciar={iniciarSelecao} />
                )}
                <BotaoExcel
                  total={itensExcel.length}
                  selecionando={selecao.ativa}
                  onClick={baixarExcel}
                />
                {selecao.ativa && <BotaoSairSelecao onClick={sairDaSelecao} />}
              </div>
            </div>
              </div>
            )}
            {ficha.falhou && (
              <div className="text-xs text-amber-700 dark:text-amber-400">
                Não foi possível abrir a ficha deste cliente.
              </div>
            )}
            {grupo === "sugestao" && lista.length > 0 && (
              <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                Pagaram alguma vez em cheque, mas o Ciclone não diz se a dívida
                de agora também vai ser em cheque. Confira antes de marcar: quem
                deve de verdade precisa continuar na cobrança — use &quot;Manter
                na cobrança&quot; e ele sai desta lista.
              </p>
            )}
            {grupo === "dispensada" && lista.length > 0 && (
              <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                O gestor disse que não é cheque: seguem na cobrança normal. Voltam
                sozinhos para as Sugestões se pagarem em cheque de novo no Ciclone.
              </p>
            )}
            {lista.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                {doGrupo.length === 0
                  ? "Nenhum cliente nesta lista."
                  : "Nenhum cliente com estes filtros."}
              </div>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                {paginaItens.map((l) => {
                  const podeDesmarcar = l.paga_em_cheque;
                  const podeMarcar = !l.paga_em_cheque;
                  return (
                    <div
                      key={l.documento}
                      onClickCapture={selecao.cliqueLinha(l.documento)}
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
                      <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm">
                            <button
                              onClick={() => ficha.abrir(l.documento)}
                              title="Abrir a ficha do cliente"
                              className="text-left font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              {l.cliente}
                            </button>
                            {ficha.pendente === l.documento && (
                              <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />
                            )}{" "}
                            <span className="text-xs font-normal text-gray-400">
                              {l.codigo_cliente_erp
                                ? `cód. ${l.codigo_cliente_erp}`
                                : l.documento}
                              {l.loja ? ` · ${l.loja}` : ""}
                            </span>
                          </div>

                          {l.cheques_qtd > 0 && (
                            <div
                              className={`text-sm ${
                                l.grupo === "cheque_conferir"
                                  ? "text-red-700 dark:text-red-400"
                                  : "text-gray-800 dark:text-dark-text"
                              }`}
                            >
                              {l.cheques_qtd} cheque{l.cheques_qtd !== 1 ? "s" : ""}{" "}
                              em carteira ·{" "}
                              <strong>{formatCurrency(Number(l.cheques_valor))}</strong>
                              {l.cheque_venc_mais_antigo &&
                                (l.dias_cheque_vencido
                                  ? ` · venceu em ${dataBR(l.cheque_venc_mais_antigo)} (${l.dias_cheque_vencido} dias)`
                                  : ` · vence em ${dataBR(l.cheque_venc_mais_antigo)}`)}
                            </div>
                          )}

                          {l.paga_em_cheque && (
                            <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                              <span className="font-semibold text-amber-700 dark:text-amber-400">
                                Paga em cheque
                              </span>{" "}
                              · marcado por{" "}
                              {(l.marcado_por && nomePorId.get(l.marcado_por)) || "gestor"}{" "}
                              em {dataBR(l.marcado_em)}
                              {l.motivo && (
                                <span className="italic"> — “{l.motivo}”</span>
                              )}
                            </div>
                          )}

                          {l.grupo === "dispensada" && (
                            <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                              <span className="font-semibold text-teal-700 dark:text-teal-300">
                                Mantido na cobrança
                              </span>{" "}
                              por{" "}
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

                          <div className="flex flex-wrap items-center gap-1.5">
                            <SaldoAberto
                              saldo={{
                                vencido: Number(l.vencido) || 0,
                                aVencer: Number(l.a_vencer) || 0,
                              }}
                            />
                          </div>

                          {l.grupo !== "sugestao" && l.grupo !== "dispensada" && l.saiu_de && (
                            <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                              Saiu da carteira de{" "}
                              {nomePorId.get(l.saiu_de) ?? "cobrador"} em{" "}
                              {dataBR(l.saiu_em)}
                            </div>
                          )}
                        </div>

                        {aberto !== l.documento && (
                          <div className="flex flex-wrap gap-2 flex-shrink-0">
                            {podeMarcar && (
                              <button
                                onClick={() => setAberto(l.documento)}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
                              >
                                <Tag className="h-3.5 w-3.5" />
                                Marcar &quot;Paga em cheque&quot;
                              </button>
                            )}
                            {l.grupo === "sugestao" && (
                              <button
                                onClick={() => void manterNaCobranca(l, true)}
                                disabled={gravandoDoc !== null}
                                title="Não é cheque: o cliente continua com o cobrador e sai das Sugestões"
                                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 dark:border-teal-800 px-3 py-1.5 text-xs font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50 dark:text-teal-300 dark:hover:bg-teal-900/20"
                              >
                                {gravandoDoc === l.documento ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <UserCheck className="h-3.5 w-3.5" />
                                )}
                                Manter na cobrança
                              </button>
                            )}
                            {l.grupo === "dispensada" && (
                              <button
                                onClick={() => void manterNaCobranca(l, false)}
                                disabled={gravandoDoc !== null}
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:text-dark-text dark:hover:bg-dark-bg"
                              >
                                {gravandoDoc === l.documento && (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                )}
                                Voltar às Sugestões
                              </button>
                            )}
                            {podeDesmarcar && (
                              <button
                                onClick={() => setAberto(l.documento)}
                                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 dark:border-teal-800 px-3 py-1.5 text-xs font-medium text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-900/20"
                              >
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
