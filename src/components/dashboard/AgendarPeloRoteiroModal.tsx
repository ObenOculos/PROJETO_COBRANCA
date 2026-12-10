import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarCheck, Loader2, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import { AllowedVisitDate } from "../../types";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { getNextAllowedVisitDate, resolveAllowedConfigs } from "../../utils/visitScheduling";
import { MarcaSelecao } from "../common/KitListaGestor";
import { addDaysLocalStr, todayLocalStr } from "../../config/visitStatus";

// Agendar pelo Roteiro (Datas Programadas, 07/12/2026, pedido do gestor).
// Duas opcoes (10/12/2026, pedido do gestor):
//  - "Só os atrasados": so remarca a visita atrasada;
//  - "Carteira inteira": remarca tambem a visita futura que esta FORA dos dias
//    do roteiro e cria visita para quem tem valor vencido e esta sem nenhuma.
// Remarcar usa a RPC reorganizar_visitas_roteiro (nao conta como remarcacao).
// Nunca mexe na visita de hoje (o cobrador pode estar na rua com ela) nem na
// futura que ja cai num dia do roteiro. Data pedida pelo cliente fica, a nao
// ser que o gestor desmarque. Visita NOVA so para quem tem valor vencido e nao
// foi visitado (ou nao encontrado) nos ultimos DIAS_VISITA_RECENTE dias.
// Dia = proximo dia cadastrado da cidade/bairro a partir de amanha, sem limite
// por dia (regra do roteiro). O que nao da para decidir sozinho vai para
// "Para você resolver", com o motivo.

/** Mesmo corte do filtro "Visitado recentemente" do agendamento manual. */
const DIAS_VISITA_RECENTE = 30;

interface ClienteCarteira {
  documento: string;
  nome: string;
  cidade: string;
  bairro: string;
  vencido: number;
  aVencer: number;
}

interface VisitaLinha {
  id: string;
  client_document: string | null;
  scheduled_date: string;
  status: string;
  reschedule_count: number | null;
  data_visita_realizada: string | null;
  rescheduled_from_id: string | null;
}

type Modo = "atrasados" | "carteira";

const COLUNAS =
  "id, client_document, scheduled_date, status, reschedule_count, data_visita_realizada, rescheduled_from_id";

interface Item {
  documento: string;
  nome: string;
  cidade: string;
  bairro: string;
  vencido: number;
  aVencer: number;
  /** Visita ja marcada que muda de data; null = visita nova. */
  visitaId: string | null;
  eraEm: string | null;
  data: string | null;
}

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const rotuloData = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return `${SEMANA[new Date(y, m - 1, dd).getDay()]} ${String(dd).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
};

const AgendarPeloRoteiroModal: React.FC<{
  cobradorId: string;
  cobradorNome: string;
  regras: AllowedVisitDate[];
  clientes: ClienteCarteira[];
  onFechar: () => void;
}> = ({ cobradorId, cobradorNome, regras, clientes, onFechar }) => {
  const { collections } = useCollection();
  const { user } = useAuth();
  const [visitas, setVisitas] = useState<VisitaLinha[] | null>(null);
  /** Visitas cuja data foi o cliente que pediu (motivo da remarcacao). */
  const [pedidasPeloCliente, setPedidasPeloCliente] = useState<Set<string>>(new Set());
  const [modo, setModo] = useState<Modo>("atrasados");
  const [manterPedidas, setManterPedidas] = useState(true);
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [resultado, setResultado] = useState<string | null>(null);
  const hoje = todayLocalStr();

  useEffect(() => {
    let cancelado = false;
    const desde = addDaysLocalStr(hoje, -DIAS_VISITA_RECENTE - 5);
    Promise.all([
      fetchAllRows<VisitaLinha>(
        (from, to) =>
          supabase
            .from("scheduled_visits")
            .select(COLUNAS)
            .eq("collector_id", cobradorId)
            .eq("status", "agendada")
            .order("id")
            .range(from, to),
        () => cancelado,
      ),
      fetchAllRows<VisitaLinha>(
        (from, to) =>
          supabase
            .from("scheduled_visits")
            .select(COLUNAS)
            .eq("collector_id", cobradorId)
            .in("status", ["realizada", "nao_encontrado"])
            .gte("scheduled_date", desde)
            .order("id")
            .range(from, to),
        () => cancelado,
      ),
    ])
      .then(async ([a, b]) => {
        // O motivo fica na visita de ORIGEM (a que foi empurrada).
        const origens = a
          .filter((v) => v.scheduled_date > hoje && v.rescheduled_from_id)
          .map((v) => v.rescheduled_from_id!);
        const pediram = new Set<string>();
        for (let i = 0; i < origens.length && !cancelado; i += 100) {
          const { data, error } = await supabase
            .from("scheduled_visits")
            .select("id")
            .in("id", origens.slice(i, i + 100))
            .eq("reschedule_reason", "pediu_outra_data");
          // Sem esta lista a data combinada mudaria calada: melhor nao abrir.
          if (error) throw error;
          data.forEach((o) => pediram.add(o.id));
        }
        if (cancelado) return;
        setPedidasPeloCliente(
          new Set(
            a
              .filter((v) => v.rescheduled_from_id && pediram.has(v.rescheduled_from_id))
              .map((v) => v.id),
          ),
        );
        setVisitas([...a, ...b]);
      })
      .catch(() => !cancelado && setErro("Não foi possível carregar as visitas."));
    return () => {
      cancelado = true;
    };
  }, [cobradorId, hoje]);

  const plano = useMemo(() => {
    if (!visitas) return null;
    const corte = addDaysLocalStr(hoje, -DIAS_VISITA_RECENTE);
    const recentes = new Set<string>();
    const abertas = new Map<string, VisitaLinha[]>();
    visitas.forEach((v) => {
      const doc = v.client_document;
      if (!doc) return;
      if (v.status === "agendada") {
        const lista = abertas.get(doc);
        if (lista) lista.push(v);
        else abertas.set(doc, [v]);
        return;
      }
      const quando = v.data_visita_realizada
        ? todayLocalStr(new Date(v.data_visita_realizada))
        : v.scheduled_date;
      if (quando >= corte) recentes.add(doc);
    });

    const amanha = addDaysLocalStr(hoje, 1);
    const [ay, am, ad] = amanha.split("-").map(Number);
    const itens: Item[] = [];
    const resolver: { item: Item; motivo: string }[] = [];
    let recentesPulados = 0;
    let deHoje = 0;
    let jaNoRoteiro = 0;
    let pedidas = 0;

    clientes.forEach((c) => {
      const lista = [...(abertas.get(c.documento) ?? [])].sort((a, b) =>
        a.scheduled_date.localeCompare(b.scheduled_date),
      );
      const atrasadas = lista.filter((v) => v.scheduled_date < hoje);
      const futuras = lista.filter((v) => v.scheduled_date > hoje);
      const temHoje = lista.some((v) => v.scheduled_date === hoje);
      const proxima = temHoje ? hoje : futuras[0]?.scheduled_date;
      const item = (v: VisitaLinha | null, data: string | null): Item => ({
        ...c,
        visitaId: v?.id ?? null,
        eraEm: v?.scheduled_date ?? null,
        data,
      });

      // Atrasada de quem ja tem outra visita: remarcar criaria duas.
      if (proxima) {
        atrasadas.forEach((v) =>
          resolver.push({
            item: item(v, null),
            motivo: `atrasada, mas já tem visita ${rotuloData(proxima)}`,
          }),
        );
      } else {
        atrasadas.slice(0, -1).forEach((v) =>
          resolver.push({ item: item(v, null), motivo: "tem outra visita atrasada" }),
        );
      }

      if (modo === "atrasados" && (proxima || atrasadas.length === 0)) return;
      if (temHoje) {
        deHoje += 1;
        return;
      }

      const visita = futuras[0] ?? atrasadas[atrasadas.length - 1] ?? null;
      const dias = resolveAllowedConfigs(regras, c.cidade, c.bairro || null, cobradorId).map(
        (r) => Number(r.allowed_date),
      );
      if (visita && visita.scheduled_date > hoje) {
        if (dias.includes(Number(visita.scheduled_date.slice(8, 10)))) {
          jaNoRoteiro += 1;
          return;
        }
        if (pedidasPeloCliente.has(visita.id)) {
          pedidas += 1;
          if (manterPedidas) return;
        }
      }
      if (!visita) {
        if (c.vencido <= 0.01) return; // nada vencido: nao ganha visita nova
        if (recentes.has(c.documento)) {
          recentesPulados += 1;
          return;
        }
      }

      const data = getNextAllowedVisitDate(
        c.cidade,
        c.bairro || null,
        regras,
        cobradorId,
        new Date(ay, am - 1, ad),
      );
      const novo = item(visita, data);
      if (visita && (visita.reschedule_count ?? 0) >= 3)
        resolver.push({ item: novo, motivo: "já remarcada 3 vezes" });
      else if (!data) resolver.push({ item: novo, motivo: "cidade sem dia no roteiro" });
      else itens.push(novo);
    });

    const porDia = new Map<string, Item[]>();
    itens.forEach((i) => {
      if (!porDia.has(i.data!)) porDia.set(i.data!, []);
      porDia.get(i.data!)!.push(i);
    });
    const dias = [...porDia.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    return { itens, dias, resolver, recentesPulados, deHoje, jaNoRoteiro, pedidas };
  }, [visitas, clientes, regras, cobradorId, hoje, modo, manterPedidas, pedidasPeloCliente]);

  const confirmar = async () => {
    if (!plano || plano.itens.length === 0) return;
    setConfirmando(false);
    setGravando(true);
    setErro(null);
    try {
      const reorganizar = plano.itens.filter((i) => i.visitaId);
      let feitas = 0;
      let puladas = 0;
      if (reorganizar.length) {
        const { data, error } = await supabase.rpc("reorganizar_visitas_roteiro", {
          p_itens: reorganizar.map((i) => ({ visita_id: i.visitaId, data: i.data })),
        });
        if (error) throw error;
        const r = data as { feitas: number; puladas: unknown[] } | null;
        feitas += r?.feitas ?? 0;
        puladas += r?.puladas?.length ?? 0;
      }
      const novas = plano.itens.filter((i) => !i.visitaId);
      if (novas.length) {
        const linhas = novas.map((i) => {
          const titulos = collections.filter((t) => t.documento === i.documento);
          const t = titulos.find((x) => x.endereco) ?? titulos[0];
          const vencidas = titulos.filter(
            (x) =>
              (x.status ?? "").toLowerCase() !== "cancelado" &&
              !!x.data_vencimento &&
              x.data_vencimento < hoje &&
              (x.valor_original ?? 0) - (x.valor_recebido ?? 0) - (x.desconto ?? 0) > 0.01,
          ).length;
          return {
            collector_id: cobradorId,
            client_document: i.documento,
            client_name: i.nome,
            scheduled_date: i.data!,
            status: "agendada",
            notes: "Agendada pelo gestor (roteiro).",
            client_address: t?.endereco ?? null,
            client_number: t?.numero ?? null,
            client_neighborhood: i.bairro || null,
            client_city: i.cidade,
            total_pending_value: Math.round((i.vencido + i.aVencer) * 100) / 100,
            overdue_count: vencidas,
            scheduled_by_manager_id: user?.id ?? null,
            reschedule_count: 0,
          };
        });
        const { error } = await supabase.from("scheduled_visits").insert(linhas);
        if (error) throw error;
        feitas += linhas.length;
      }
      setResultado(
        `${feitas} ${feitas === 1 ? "visita agendada" : "visitas agendadas"} pelo roteiro.` +
          (puladas
            ? ` ${puladas} ${puladas === 1 ? "foi pulada" : "foram puladas"} (já mexida por outra pessoa ou data repetida).`
            : ""),
      );
    } catch (e) {
      const msg = (e as { message?: string } | null)?.message;
      setErro(msg || "Não foi possível agendar.");
    } finally {
      setGravando(false);
    }
  };

  const nAtrasadas = plano?.itens.filter((i) => i.eraEm && i.eraEm < hoje).length ?? 0;
  const nFuturas = plano?.itens.filter((i) => i.eraEm && i.eraEm > hoje).length ?? 0;
  const nNovas = (plano?.itens.length ?? 0) - nAtrasadas - nFuturas;
  const nPedidasMudam =
    plano?.itens.filter((i) => i.visitaId && pedidasPeloCliente.has(i.visitaId)).length ?? 0;
  const ficam = plano
    ? (
        [
          [plano.jaNoRoteiro, "já num dia do roteiro"],
          [manterPedidas ? plano.pedidas : 0, "com data pedida pelo cliente"],
          [plano.deHoje, "com visita hoje"],
          [plano.recentesPulados, `sem visita, mas visitados há menos de ${DIAS_VISITA_RECENTE} dias`],
        ] as [number, string][]
      ).filter(([n]) => n > 0)
    : [];
  const maxDia = Math.max(1, ...(plano?.dias.map(([, l]) => l.length) ?? [1]));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !gravando && onFechar()}>
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl dark:bg-dark-bg-secondary"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-gray-100 p-5 dark:border-dark-border">
          <div className="rounded-xl bg-green-100 p-2 text-green-700 dark:bg-green-900/30 dark:text-green-300">
            <CalendarCheck className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-bold text-gray-900 dark:text-dark-text">Agendar pelo roteiro</h3>
            <p className="text-xs text-gray-500">
              {cobradorNome}: no próximo dia programado da cidade, a partir de amanhã.
            </p>
          </div>
          <button type="button" onClick={onFechar} disabled={gravando} aria-label="Fechar" className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {!plano && !erro && (
            <div className="flex items-center justify-center py-10 text-sm text-gray-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Montando a prévia…
            </div>
          )}
          {resultado && (
            <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-800 dark:border-green-800 dark:bg-green-900/30 dark:text-green-200">
              {resultado}
            </div>
          )}
          {plano && !resultado && (
            <>
              <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-gray-100 p-1 dark:bg-dark-bg" role="group" aria-label="O que agendar">
                {(
                  [
                    ["atrasados", "Só os atrasados", "Remarca só as visitas que passaram da data"],
                    ["carteira", "Carteira inteira", "Remarca também as visitas futuras fora do roteiro e agenda quem tem valor vencido e está sem visita"],
                  ] as const
                ).map(([valor, rotulo, dica]) => (
                  <button
                    key={valor}
                    type="button"
                    aria-pressed={modo === valor}
                    title={dica}
                    disabled={gravando}
                    onClick={() => {
                      setModo(valor);
                      setConfirmando(false);
                    }}
                    className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
                      modo === valor
                        ? "bg-white text-green-700 shadow-sm dark:bg-dark-bg-secondary dark:text-green-300"
                        : "text-gray-500 hover:text-gray-700 dark:hover:text-dark-text"
                    }`}
                  >
                    {rotulo}
                  </button>
                ))}
              </div>

              {modo === "carteira" && (nFuturas > 0 || plano.pedidas > 0) && (
                <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
                  {nFuturas > 0 && (
                    <p className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
                      <span>
                        <strong>
                          {nFuturas} {nFuturas === 1 ? "visita já marcada muda" : "visitas já marcadas mudam"} de data.
                        </strong>{" "}
                        Não dá para desfazer de uma vez.
                      </span>
                    </p>
                  )}
                  {plano.pedidas > 0 && (
                    <div className={nFuturas > 0 ? "mt-2" : ""}>
                      <MarcaSelecao
                        marcado={manterPedidas}
                        onChange={() => {
                          if (gravando) return;
                          setManterPedidas((m) => !m);
                          setConfirmando(false);
                        }}
                        rotulo={`Manter as datas que o cliente pediu (${plano.pedidas})`}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["Atrasadas remarcadas", nAtrasadas, "text-amber-700 dark:text-amber-300"],
                  ...(modo === "carteira"
                    ? [
                        ["Futuras que mudam", nFuturas, "text-amber-700 dark:text-amber-300"],
                        ["Visitas novas", nNovas, "text-green-700 dark:text-green-300"],
                      ]
                    : []),
                  ["Para você resolver", plano.resolver.length, "text-red-600 dark:text-red-400"],
                ].map(([rotulo, n, cor]) => (
                  <div key={rotulo as string} className="rounded-xl bg-gray-50 p-3 dark:bg-dark-bg">
                    <div className={`text-2xl font-bold ${cor}`}>{n as number}</div>
                    <div className="text-[11px] leading-tight text-gray-500">{rotulo as string}</div>
                  </div>
                ))}
              </div>

              {ficam.length > 0 && (
                <p className="mb-3 text-xs text-gray-500">
                  Ficam como estão: {ficam.map(([n, texto]) => `${n} ${texto}`).join(" · ")}.
                </p>
              )}

              {plano.dias.length === 0 ? (
                <p className="py-6 text-center text-sm text-gray-500">Nada para agendar agora.</p>
              ) : (
                <div className="space-y-1.5">
                  {plano.dias.map(([data, lista]) => {
                    const porCidade = new Map<string, number>();
                    lista.forEach((i) => porCidade.set(i.cidade, (porCidade.get(i.cidade) ?? 0) + 1));
                    return (
                      <details key={data} className="group rounded-xl border border-gray-100 dark:border-dark-border">
                        <summary className="flex cursor-pointer list-none items-center gap-3 px-3 py-2">
                          <span className="w-20 text-sm font-bold text-gray-800 dark:text-dark-text">{rotuloData(data)}</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-dark-border">
                            <div className="h-2 rounded-full bg-green-500" style={{ width: `${(lista.length / maxDia) * 100}%` }} />
                          </div>
                          <span className="w-16 text-right text-sm font-semibold text-gray-700 dark:text-dark-text">{lista.length} visitas</span>
                          <span className="hidden w-56 truncate text-xs text-gray-500 sm:block" title={[...porCidade].map(([c, n]) => `${c} ${n}`).join(", ")}>
                            {[...porCidade].map(([c, n]) => `${c} ${n}`).join(", ")}
                          </span>
                        </summary>
                        <div className="border-t border-gray-100 px-3 py-2 dark:border-dark-border">
                          {lista.map((i) => (
                            <div key={i.visitaId ?? i.documento} className="flex items-center gap-2 py-0.5 text-xs">
                              <span className="flex-1 truncate text-gray-700 dark:text-dark-text">{i.nome}</span>
                              <span className="text-gray-400">{i.bairro ? `${i.cidade} — ${i.bairro}` : i.cidade}</span>
                              <span className="w-20 text-right font-semibold text-red-600">{brl(i.vencido)}</span>
                              <span className="w-24 text-right text-gray-400">
                                {i.eraEm ? `era ${rotuloData(i.eraEm)}` : "nova"}
                              </span>
                            </div>
                          ))}
                        </div>
                      </details>
                    );
                  })}
                </div>
              )}

              {plano.resolver.length > 0 && (
                <div className="mt-4 rounded-xl border border-red-100 bg-red-50/50 p-3 dark:border-red-900/40 dark:bg-red-900/10">
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-red-700 dark:text-red-300">
                    <AlertTriangle className="h-3.5 w-3.5" /> Para você resolver (não entram)
                  </div>
                  {plano.resolver.map(({ item: i, motivo }) => (
                    <div key={i.visitaId ?? i.documento} className="flex items-center gap-2 py-0.5 text-xs">
                      <span className="flex-1 truncate text-gray-700 dark:text-dark-text">{i.nome}</span>
                      <span className="text-gray-400">{i.cidade}</span>
                      <span className="w-52 text-right text-red-600">{motivo}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {erro && <p className="mt-3 text-sm text-red-600">{erro}</p>}
        </div>

        {confirmando && (
          <p className="border-t border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
            <strong>
              Mudar a data de {nFuturas} {nFuturas === 1 ? "visita já marcada" : "visitas já marcadas"} de {cobradorNome}?
            </strong>{" "}
            {nPedidasMudam > 0 &&
              `${nPedidasMudam} ${nPedidasMudam === 1 ? "está" : "estão"} na data que o próprio cliente pediu. `}
            Avise o cobrador: a agenda dele muda na hora.
          </p>
        )}
        <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-dark-border">
          <button
            type="button"
            onClick={confirmando ? () => setConfirmando(false) : onFechar}
            disabled={gravando}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-dark-border dark:text-dark-text"
          >
            {resultado ? "Fechar" : confirmando ? "Voltar" : "Cancelar"}
          </button>
          {!resultado && (
            <button
              type="button"
              onClick={() =>
                nFuturas > 0 && !confirmando ? setConfirmando(true) : void confirmar()
              }
              disabled={gravando || !plano || plano.itens.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {gravando && <Loader2 className="h-4 w-4 animate-spin" />}
              {confirmando ? "Sim, mudar e agendar" : "Agendar"} {plano?.itens.length ?? 0}{" "}
              {plano?.itens.length === 1 ? "visita" : "visitas"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AgendarPeloRoteiroModal;
