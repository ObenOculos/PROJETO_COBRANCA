import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarCheck, Loader2, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import { AllowedVisitDate } from "../../types";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { getNextAllowedVisitDate } from "../../utils/visitScheduling";
import { addDaysLocalStr, todayLocalStr } from "../../config/visitStatus";

// Agendar pelo Roteiro (Datas Programadas, 07/12/2026, pedido do gestor).
// Pega os clientes da carteira do cobrador COM algo vencido que:
//  - tem visita atrasada  -> reorganiza para o proximo dia do roteiro
//    (RPC reorganizar_visitas_roteiro: nao conta como remarcacao);
//  - nao tem visita marcada -> agenda no proximo dia do roteiro.
// Fica de fora quem ja tem visita de hoje em diante, quem foi visitado (ou
// nao encontrado) nos ultimos DIAS_VISITA_RECENTE dias e quem nao tem nada
// vencido. Dia = proximo dia cadastrado da cidade/bairro a partir de amanha,
// sem limite por dia (regra do roteiro). Ja remarcada 3 vezes ou cidade sem
// dia: lista a parte, para o gestor resolver.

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
}

interface Item {
  documento: string;
  nome: string;
  cidade: string;
  bairro: string;
  vencido: number;
  aVencer: number;
  /** Visita atrasada a reorganizar; null = visita nova. */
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
            .select("id, client_document, scheduled_date, status, reschedule_count, data_visita_realizada")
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
            .select("id, client_document, scheduled_date, status, reschedule_count, data_visita_realizada")
            .eq("collector_id", cobradorId)
            .in("status", ["realizada", "nao_encontrado"])
            .gte("scheduled_date", desde)
            .order("id")
            .range(from, to),
        () => cancelado,
      ),
    ])
      .then(([a, b]) => !cancelado && setVisitas([...a, ...b]))
      .catch(() => !cancelado && setErro("Não foi possível carregar as visitas."));
    return () => {
      cancelado = true;
    };
  }, [cobradorId, hoje]);

  const plano = useMemo(() => {
    if (!visitas) return null;
    const corte = addDaysLocalStr(hoje, -DIAS_VISITA_RECENTE);
    const recentes = new Set<string>();
    const futuras = new Set<string>();
    const atrasadas = new Map<string, VisitaLinha>();
    visitas.forEach((v) => {
      const doc = v.client_document;
      if (!doc) return;
      if (v.status === "agendada") {
        if (v.scheduled_date >= hoje) futuras.add(doc);
        else {
          const atual = atrasadas.get(doc);
          if (!atual || v.scheduled_date > atual.scheduled_date) atrasadas.set(doc, v);
        }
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
    const limite: Item[] = [];
    const semDia: Item[] = [];
    let recentesPulados = 0;
    clientes.forEach((c) => {
      if (c.vencido <= 0.01) return; // nada vencido: nao entra
      if (futuras.has(c.documento)) return;
      if (recentes.has(c.documento)) {
        recentesPulados += 1;
        return;
      }
      const atrasada = atrasadas.get(c.documento) ?? null;
      const data = getNextAllowedVisitDate(
        c.cidade,
        c.bairro || null,
        regras,
        cobradorId,
        new Date(ay, am - 1, ad),
      );
      const item: Item = {
        ...c,
        visitaId: atrasada?.id ?? null,
        eraEm: atrasada?.scheduled_date ?? null,
        data,
      };
      if (atrasada && (atrasada.reschedule_count ?? 0) >= 3) limite.push(item);
      else if (!data) semDia.push(item);
      else itens.push(item);
    });

    const porDia = new Map<string, Item[]>();
    itens.forEach((i) => {
      if (!porDia.has(i.data!)) porDia.set(i.data!, []);
      porDia.get(i.data!)!.push(i);
    });
    const dias = [...porDia.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    return { itens, dias, limite, semDia, recentesPulados };
  }, [visitas, clientes, regras, cobradorId, hoje]);

  const confirmar = async () => {
    if (!plano || plano.itens.length === 0) return;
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

  const nReorg = plano?.itens.filter((i) => i.visitaId).length ?? 0;
  const nNovas = (plano?.itens.length ?? 0) - nReorg;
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
              {cobradorNome}: clientes com valor vencido, no próximo dia programado da cidade a partir de amanhã.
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
              <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["Atrasadas reorganizadas", nReorg, "text-amber-700 dark:text-amber-300"],
                  ["Visitas novas", nNovas, "text-green-700 dark:text-green-300"],
                  ["Visitados há pouco (fora)", plano.recentesPulados, "text-gray-500"],
                  ["Para você resolver", plano.limite.length + plano.semDia.length, "text-red-600 dark:text-red-400"],
                ].map(([rotulo, n, cor]) => (
                  <div key={rotulo as string} className="rounded-xl bg-gray-50 p-3 dark:bg-dark-bg">
                    <div className={`text-2xl font-bold ${cor}`}>{n as number}</div>
                    <div className="text-[11px] leading-tight text-gray-500">{rotulo as string}</div>
                  </div>
                ))}
              </div>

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
                            <div key={i.documento} className="flex items-center gap-2 py-0.5 text-xs">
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

              {(plano.limite.length > 0 || plano.semDia.length > 0) && (
                <div className="mt-4 rounded-xl border border-red-100 bg-red-50/50 p-3 dark:border-red-900/40 dark:bg-red-900/10">
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-red-700 dark:text-red-300">
                    <AlertTriangle className="h-3.5 w-3.5" /> Para você resolver (não entram)
                  </div>
                  {[
                    ...plano.limite.map((i) => ({ i, motivo: "já remarcada 3 vezes" })),
                    ...plano.semDia.map((i) => ({ i, motivo: "cidade sem dia no roteiro" })),
                  ].map(({ i, motivo }) => (
                    <div key={i.documento} className="flex items-center gap-2 py-0.5 text-xs">
                      <span className="flex-1 truncate text-gray-700 dark:text-dark-text">{i.nome}</span>
                      <span className="text-gray-400">{i.cidade}</span>
                      <span className="w-44 text-right text-red-600">{motivo}</span>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
          {erro && <p className="mt-3 text-sm text-red-600">{erro}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-dark-border">
          <button
            type="button"
            onClick={onFechar}
            disabled={gravando}
            className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-dark-border dark:text-dark-text"
          >
            {resultado ? "Fechar" : "Cancelar"}
          </button>
          {!resultado && (
            <button
              type="button"
              onClick={() => void confirmar()}
              disabled={gravando || !plano || plano.itens.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {gravando && <Loader2 className="h-4 w-4 animate-spin" />}
              Agendar {plano?.itens.length ?? 0} {plano?.itens.length === 1 ? "visita" : "visitas"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AgendarPeloRoteiroModal;
