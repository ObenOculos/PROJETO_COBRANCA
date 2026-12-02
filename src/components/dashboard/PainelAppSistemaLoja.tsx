import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  GitCompareArrows,
  Handshake,
  Hourglass,
  ListChecks,
  Loader2,
  Send,
} from "lucide-react";
import SummaryCard from "../common/SummaryCard";
import Pagination from "../common/Pagination";
import { CampoBusca, FiltroCobradores } from "../common/KitListaGestor";
import { useCollection } from "../../contexts/CollectionContext";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { documentoCombina } from "../../filters/documento";
import { USER_TYPE_LABELS } from "../../config/profiles";
import { UserType } from "../../types";
import {
  DIAS_DIVERGENCIA_ATRASADA,
  ERP_LABEL,
} from "../../config/divergencias";
import {
  LinhaDivergenciaCancelamento,
  carregarDivergenciasCancelamento,
  mensagemErroDivergencia,
  reabrirVendaCancelada,
} from "../../utils/divergencias";
import {
  acordoFaltaEnviar,
  AcordoNovo,
  listarAcordosNovos,
} from "../../services/acordosNovos";
import { avisarPendenciasMudaram } from "../../services/pendenciasCorrecoes";
import {
  contarPorCobrador,
  diasDesde,
  pilulaFiltro,
  POR_PAGINA_CORRECOES as POR_PAGINA,
} from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import AcordoDetailModal from "./AcordoDetailModal";

// "App × Sistema da loja" (02/12): junta Divergências (item 89) e Acordos
// novos (01/12) -- as duas acompanham o que foi feito no app e ainda falta
// aparecer no sistema da loja (Ciclone/SSÓtica):
// - Cancelamento: venda cancelada no app que o ERP nao cancelou. Vale no app
//   ate o ERP confirmar; o sync confere a cada rodada. O gestor pode reabrir.
// - Acordo: acordo feito por cobrador que precisa ir ao financeiro para ser
//   lancado. O cobrador marca o envio; o gestor tambem pode marcar.
// Pendentes primeiro (o mais antigo no topo); resolvidos em outra secao.

type Tipo = "cancelamento" | "acordo";

const TIPOS: { key: Tipo; label: string; icon: React.ElementType; cor: string }[] = [
  { key: "cancelamento", label: "Cancelamento", icon: Ban, cor: "text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-900/30" },
  { key: "acordo", label: "Acordo", icon: Handshake, cor: "text-amber-800 bg-amber-50 dark:text-amber-200 dark:bg-amber-900/30" },
];

interface Item {
  key: string;
  tipo: Tipo;
  documento: string;
  cliente: string | null;
  /** Quem fez no app (nome) -- base do filtro por pessoa. */
  quem: string;
  desde: string;
  valor: number;
  pendente: boolean;
  div?: LinhaDivergenciaCancelamento;
  acordo?: AcordoNovo;
}

const dataBR = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("pt-BR") : "";
const dataHoraBR = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
const diasEntre = (de: string, ate: string) =>
  Math.max(0, Math.floor((new Date(ate).getTime() - new Date(de).getTime()) / 86_400_000));

const PainelAppSistemaLoja: React.FC<{ tipoInicial?: Tipo }> = ({ tipoInicial }) => {
  const { refreshCollections, marcarAcordoEnviadoFinanceiro } = useCollection();
  const [divs, setDivs] = useState<LinhaDivergenciaCancelamento[] | null>(null);
  const [acordos, setAcordos] = useState<AcordoNovo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [secao, setSecao] = useState<"pendentes" | "resolvidos">("pendentes");
  const [tipo, setTipo] = useState<Tipo | "">(tipoInicial ?? "");
  const [busca, setBusca] = useState("");
  const [quem, setQuem] = useState("");
  const [pagina, setPagina] = useState(1);
  const [reabrindo, setReabrindo] = useState<number | null>(null);
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [marcando, setMarcando] = useState<string | null>(null);
  const [acordoAberto, setAcordoAberto] = useState<string | null>(null);
  const ficha = useFichaCliente({ incluirQuitados: true });

  const carregar = useCallback(async () => {
    setErro(null);
    const [d, a] = await Promise.allSettled([
      carregarDivergenciasCancelamento(),
      listarAcordosNovos(30),
    ]);
    if (d.status === "fulfilled") setDivs(d.value);
    else {
      console.error("Erro ao carregar divergências:", d.reason);
      setErro(mensagemErroDivergencia(d.reason));
      setDivs([]);
    }
    if (a.status === "fulfilled") setAcordos(a.value);
    else {
      console.error("Erro ao listar acordos novos:", a.reason);
      setErro((e) => e ?? "Não foi possível carregar os acordos novos.");
      setAcordos([]);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const itens = useMemo<Item[]>(
    () => [
      ...(divs ?? []).map(
        (l): Item => ({
          key: `c:${l.venda_cancelada_id}`,
          tipo: "cancelamento",
          documento: l.documento,
          cliente: l.cliente,
          quem: l.cancelado_por ?? "—",
          desde: l.cancelado_em,
          valor: Number(l.valor_em_aberto) || 0,
          pendente: !(l.reaberta_em || l.confirmado_em),
          div: l,
        }),
      ),
      ...(acordos ?? []).map(
        (a): Item => ({
          key: `a:${a.id}`,
          tipo: "acordo",
          documento: a.clienteDocumento,
          cliente: a.clienteNome,
          quem: a.autorNome,
          desde: a.criadoEm,
          valor: a.valorNegociado,
          pendente: acordoFaltaEnviar(a),
          acordo: a,
        }),
      ),
    ],
    [divs, acordos],
  );

  const pendentes = useMemo(
    () => itens.filter((i) => i.pendente).sort((a, b) => a.desde.localeCompare(b.desde)),
    [itens],
  );
  const resolvidos = useMemo(
    () => itens.filter((i) => !i.pendente).sort((a, b) => b.desde.localeCompare(a.desde)),
    [itens],
  );

  const casaBusca = useCallback(
    (i: Item) => {
      const t = busca.trim().toLowerCase();
      return (
        !t ||
        (i.cliente ?? "").toLowerCase().includes(t) ||
        documentoCombina(i.documento, busca)
      );
    },
    [busca],
  );
  const listaSecao = secao === "pendentes" ? pendentes : resolvidos;
  const porTipo = useMemo(() => {
    const m = new Map<Tipo, number>();
    listaSecao
      .filter((i) => casaBusca(i) && (!quem || i.quem === quem))
      .forEach((i) => m.set(i.tipo, (m.get(i.tipo) ?? 0) + 1));
    return m;
  }, [listaSecao, casaBusca, quem]);
  const porQuem = useMemo(
    () =>
      contarPorCobrador(
        listaSecao.filter((i) => casaBusca(i) && (!tipo || i.tipo === tipo)),
        (i) => i.quem,
      ),
    [listaSecao, casaBusca, tipo],
  );
  // O filtro por pessoa usa o nome como chave.
  const nomes = useMemo(() => new Map(porQuem.map(([n]) => [n, n])), [porQuem]);
  const filtrados = useMemo(
    () =>
      listaSecao.filter(
        (i) => casaBusca(i) && (!tipo || i.tipo === tipo) && (!quem || i.quem === quem),
      ),
    [listaSecao, casaBusca, tipo, quem],
  );
  useEffect(() => setPagina(1), [busca, quem, tipo, secao]);
  const paginaItens = filtrados.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const confirmarReabertura = async (l: LinhaDivergenciaCancelamento) => {
    if (!motivo.trim()) return;
    setSalvando(true);
    setErro(null);
    try {
      await reabrirVendaCancelada(l.venda_cancelada_id, motivo.trim());
      setAviso(`Venda ${l.chave_venda} de ${l.cliente ?? l.documento} reaberta: volta para a cobrança.`);
      setReabrindo(null);
      setMotivo("");
      await Promise.all([carregar(), refreshCollections()]);
    } catch (e) {
      setErro(mensagemErroDivergencia(e));
    } finally {
      setSalvando(false);
    }
  };

  const marcarEnviado = async (a: AcordoNovo) => {
    setMarcando(a.id);
    try {
      await marcarAcordoEnviadoFinanceiro(a.id);
      avisarPendenciasMudaram();
      setAviso(`Acordo de ${a.clienteNome ?? a.clienteDocumento} marcado como enviado ao financeiro.`);
      await carregar();
    } catch (e) {
      console.error("Erro ao marcar envio:", e);
      setErro("Não foi possível marcar o envio.");
    } finally {
      setMarcando(null);
    }
  };

  // ---- cards ----
  const pendCanc = pendentes.filter((i) => i.tipo === "cancelamento");
  const pendCancAtrasados = pendCanc.filter((i) => diasDesde(i.desde) > DIAS_DIVERGENCIA_ATRASADA).length;
  const pendAcordos = pendentes.filter((i) => i.tipo === "acordo").length;
  const resCanc = resolvidos.filter((i) => i.tipo === "cancelamento").length;
  const resAcordos = resolvidos.filter((i) => i.tipo === "acordo").length;

  const seloTipo = (t: Tipo) => {
    const ti = TIPOS.find((x) => x.key === t)!;
    const Icone = ti.icon;
    return (
      <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${ti.cor}`}>
        <Icone className="h-3 w-3" />
        {ti.label}
      </span>
    );
  };

  /** Selo a direita: ha quanto tempo falta / como resolveu. */
  const seloSituacao = (i: Item) => {
    const dias = diasDesde(i.desde);
    if (i.div) {
      const l = i.div;
      if (l.reaberta_em) return <span className="text-[11px] text-gray-500">reaberta no app</span>;
      if (l.confirmado_em)
        return (
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
            ERP confirmou em {diasEntre(l.cancelado_em, l.confirmado_em)} dias
          </span>
        );
      if (!l.status_erp)
        return <span className="text-[11px] text-gray-500">sem conferência · {dias} dias</span>;
      return (
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            dias > DIAS_DIVERGENCIA_ATRASADA
              ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
              : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
          }`}
        >
          divergente há {dias} {dias === 1 ? "dia" : "dias"}
        </span>
      );
    }
    const a = i.acordo!;
    if (a.enviadoFinanceiroEm)
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-700 dark:text-green-300">
          <CheckCircle2 className="h-3 w-3" />
          enviado {formatDate(a.enviadoFinanceiroEm)}
        </span>
      );
    if (!i.pendente)
      return (
        <span className="text-[11px] text-gray-500">
          {a.status !== "ativo" ? a.status : "antes do envio existir"}
        </span>
      );
    return (
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
          dias >= 2
            ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
            : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
        }`}
      >
        falta enviar · {dias} {dias === 1 ? "dia" : "dias"}
      </span>
    );
  };

  const carregando = divs === null || acordos === null;

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div>
        <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
          <GitCompareArrows className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-indigo-600 flex-shrink-0" />
          App × Sistema da loja
        </h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
          O que foi feito no app e ainda falta aparecer no sistema da loja:
          venda cancelada que o ERP não cancelou e acordo que não foi mandado ao
          financeiro.
        </p>
      </div>

      {erro && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}
      {aviso && (
        <div className="flex items-start justify-between gap-3 rounded-lg bg-teal-50 dark:bg-teal-900/20 px-3 py-2 text-sm text-teal-800 dark:text-teal-300">
          <span>{aviso}</span>
          <button onClick={() => setAviso(null)} className="text-xs font-medium underline">
            ok
          </button>
        </div>
      )}

      {carregando ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Carregando…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <SummaryCard
              selecionado={secao === "pendentes"}
              icon={Hourglass}
              title="Falta no sistema da loja"
              value={String(pendentes.length)}
              valueTone={pendentes.length > 0 ? "red" : "neutral"}
              caption={pendentes.length === 1 ? "item" : "itens"}
              rows={[
                {
                  label: "Cancelamentos",
                  value:
                    pendCancAtrasados > 0
                      ? `${pendCanc.length} (${pendCancAtrasados} há +${DIAS_DIVERGENCIA_ATRASADA} dias)`
                      : String(pendCanc.length),
                },
                { label: "Acordos sem envio", value: String(pendAcordos) },
              ]}
              compact
              onClick={() => setSecao("pendentes")}
              hint="Mostrar esta lista"
            />
            <SummaryCard
              selecionado={secao === "resolvidos"}
              icon={ListChecks}
              title="Resolvidos"
              value={String(resolvidos.length)}
              valueTone="neutral"
              caption={resolvidos.length === 1 ? "item" : "itens"}
              rows={[
                { label: "Cancelamentos", value: String(resCanc), tone: "green" },
                { label: "Acordos (últimos 30 dias)", value: String(resAcordos), tone: "green" },
              ]}
              compact
              onClick={() => setSecao("resolvidos")}
              hint="Mostrar esta lista"
            />
          </div>

          <div className="space-y-2">
            <CampoBusca valor={busca} onChange={setBusca} />
            <div className="flex flex-wrap items-center gap-1.5">
              <button className={pilulaFiltro(!tipo)} onClick={() => setTipo("")}>
                Todos os tipos
              </button>
              {TIPOS.map((t) => {
                const Icone = t.icon;
                return (
                  <button
                    key={t.key}
                    className={pilulaFiltro(tipo === t.key)}
                    onClick={() => setTipo(tipo === t.key ? "" : t.key)}
                  >
                    <Icone className="h-3 w-3" />
                    {t.label}
                    <span className="opacity-70">{porTipo.get(t.key) ?? 0}</span>
                  </button>
                );
              })}
              <span className="mx-1 h-5 w-px bg-gray-200 dark:bg-dark-border" />
              <FiltroCobradores contagem={porQuem} selecionado={quem} onChange={setQuem} nomePorId={nomes} />
            </div>
          </div>
          {ficha.falhou && (
            <div className="text-xs text-amber-700 dark:text-amber-400">
              Não foi possível abrir a ficha deste cliente.
            </div>
          )}

          {filtrados.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
              {listaSecao.length === 0
                ? secao === "pendentes"
                  ? "Nada pendente: o app e o sistema da loja estão em dia."
                  : "Nada resolvido ainda."
                : "Nenhum item com estes filtros."}
            </div>
          ) : (
            <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
              {paginaItens.map((i) => {
                const l = i.div;
                const a = i.acordo;
                const erp = l?.erp ? ERP_LABEL[l.erp] ?? l.erp : "ERP";
                return (
                  <div key={i.key} className="px-3 py-3 space-y-1.5">
                    <div className="flex flex-col lg:flex-row lg:items-start gap-2 lg:gap-4">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
                          {seloTipo(i.tipo)}
                          <button
                            onClick={() => ficha.abrir(i.documento)}
                            title="Abrir a ficha do cliente"
                            className="text-left font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                          >
                            {i.cliente ?? i.documento}
                          </button>
                          {ficha.pendente === i.documento && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        </div>
                        {l && (
                          <div className="text-xs text-gray-600 dark:text-dark-text-secondary space-y-0.5">
                            <div>
                              Venda {l.chave_venda} · {l.parcelas} {l.parcelas === 1 ? "parcela" : "parcelas"}
                            </div>
                            <div>
                              <span className="font-medium text-gray-900 dark:text-dark-text">App:</span>{" "}
                              cancelada em {dataBR(l.cancelado_em)}
                              {l.cancelado_por ? ` por ${l.cancelado_por}` : ""} — “{l.motivo}”
                            </div>
                            <div>
                              <span className="font-medium text-gray-900 dark:text-dark-text">{erp}:</span>{" "}
                              {l.confirmado_em ? (
                                <span className="text-emerald-700">
                                  confirmou o cancelamento em {dataBR(l.confirmado_em)}
                                </span>
                              ) : !l.status_erp ? (
                                <span className="text-gray-500">
                                  sem conferência automática ainda (venda fora do Ciclone ou o sync ainda não rodou)
                                </span>
                              ) : l.status_erp === "pago" ? (
                                <span className="text-amber-800">
                                  mostra a venda como paga, não cancelada · conferido {dataHoraBR(l.conferido_em)}
                                </span>
                              ) : (
                                <span className="text-red-700">
                                  ainda em aberto
                                  {l.em_aberto_desde ? ` (visto aberto desde ${dataBR(l.em_aberto_desde)})` : ""} ·
                                  conferido {dataHoraBR(l.conferido_em)}
                                </span>
                              )}
                            </div>
                            {l.reaberta_em && (
                              <div>
                                <span className="font-medium text-gray-900 dark:text-dark-text">Reaberta:</span>{" "}
                                em {dataBR(l.reaberta_em)}
                                {l.reaberta_por ? ` por ${l.reaberta_por}` : ""} — “{l.reaberta_motivo}”
                              </div>
                            )}
                          </div>
                        )}
                        {a && (
                          <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                            {a.autorNome}
                            {a.autorTipo && ` · ${USER_TYPE_LABELS[a.autorTipo as UserType] ?? a.autorTipo}`} · feito em{" "}
                            {formatDate(a.criadoEm)} · {a.numeroParcelas}{" "}
                            {a.numeroParcelas === 1 ? "parcela" : "parcelas"} ·{" "}
                            <button
                              onClick={() => setAcordoAberto(a.id)}
                              className="font-medium text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              ver acordo
                            </button>
                          </div>
                        )}
                      </div>
                      <div className="flex lg:flex-col items-center lg:items-end gap-3 lg:gap-1 flex-shrink-0 lg:min-w-[10rem]">
                        <div className="text-sm font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
                          {formatCurrency(i.valor)}
                          {l && <span className="ml-1 text-xs font-normal text-gray-500">em aberto</span>}
                        </div>
                        {seloSituacao(i)}
                      </div>
                      <div className="flex gap-2 flex-shrink-0">
                        {l?.pode_reabrir && reabrindo !== l.venda_cancelada_id && (
                          <button
                            onClick={() => {
                              setReabrindo(l.venda_cancelada_id);
                              setMotivo("");
                            }}
                            title="Desfaz o cancelamento no app (fica registrado); a venda volta para a cobrança"
                            className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                          >
                            Reabrir no app
                          </button>
                        )}
                        {a && i.pendente && (
                          <button
                            onClick={() => void marcarEnviado(a)}
                            disabled={marcando === a.id}
                            title="Marcar como enviado ao financeiro"
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                          >
                            {marcando === a.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            Marcar enviado
                          </button>
                        )}
                      </div>
                    </div>

                    {l && reabrindo === l.venda_cancelada_id && (
                      <div className="rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg p-3 space-y-2">
                        <textarea
                          value={motivo}
                          onChange={(e) => setMotivo(e.target.value)}
                          rows={2}
                          autoFocus
                          placeholder="Por que reabrir? Ex.: cancelei por engano, a venda segue valendo no ERP"
                          className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => {
                              setReabrindo(null);
                              setMotivo("");
                            }}
                            className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text"
                          >
                            Cancelar
                          </button>
                          <button
                            disabled={!motivo.trim() || salvando}
                            onClick={() => void confirmarReabertura(l)}
                            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                          >
                            {salvando ? "Reabrindo…" : "Confirmar reabertura"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <Pagination page={pagina} total={filtrados.length} perPage={POR_PAGINA} onChange={setPagina} />
        </>
      )}

      {acordoAberto && (
        <AcordoDetailModal
          acordoId={acordoAberto}
          onClose={() => {
            setAcordoAberto(null);
            void carregar();
          }}
        />
      )}
      {ficha.ficha}
    </div>
  );
};

export default PainelAppSistemaLoja;
