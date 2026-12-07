import React, { useEffect, useMemo, useState } from "react";
import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import {
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Home,
  Loader2,
  Map as MapIcon,
  Route,
  X,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { AllowedVisitDate } from "../../types";
import { Coord, LIMITE_KM_MESMO_DIA } from "../../utils/distanciaCidades";
import { VisitaAgendada } from "../../utils/roteiroDatasProgramadas";
import {
  RotaCalculada,
  calcularRota,
  formatarHoras,
  FATOR_ESTRADA,
  VELOCIDADE_MEDIA_KMH,
} from "../../utils/rotaCobrador";
import { todayLocalStr } from "../../config/visitStatus";
import { formatCurrency } from "../../utils/formatters";

// "Ver a rota" das Datas Programadas (07/12/2026, fase 1). Mapa
// (OpenStreetMap) com a saida do cobrador e, no dia escolhido, a ROTA IDEAL
// (cidades e bairros das Datas Programadas, na ordem mais curta) junto com a
// ROTA DOS AGENDAMENTOS (visitas ja marcadas na data). Sem endereco de
// cliente: so a sede de cada cidade (IBGE). "Mes inteiro" = todas as cidades.

export interface ClienteCarteira {
  documento: string;
  nome: string;
  bairro: string;
  vencido: number;
  aVencer: number;
}
export interface CidadeCarteira {
  cidade: string;
  clientes: number;
  bairros: { bairro: string; clientes: number }[];
  lista: ClienteCarteira[];
}

interface Props {
  onFechar: () => void;
  cobradorId: string;
  cobradorNome: string;
  regras: AllowedVisitDate[];
  carteira: CidadeCarteira[];
  visitasFuturas: VisitaAgendada[];
  coordDe: (cidade: string) => Coord | null;
  corDe: (cidade: string) => string;
  mesInicial: string; // YYYY-MM
}

type Modo = "dia" | "mes";

const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const COR_IDEAL = "#4f46e5";
const COR_AGENDADO = "#ea580c";

const icone = (cor: string, texto: string, tamanho = 26, aro = "#fff") =>
  L.divIcon({
    className: "",
    iconSize: [tamanho, tamanho],
    iconAnchor: [tamanho / 2, tamanho / 2],
    html: `<div style="width:${tamanho}px;height:${tamanho}px;border-radius:9999px;background:${cor};color:#fff;border:3px solid ${aro};box-shadow:0 1px 4px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;font:700 12px/1 system-ui,sans-serif">${texto}</div>`,
  });
const iconeSaida = L.divIcon({
  className: "",
  iconSize: [30, 30],
  iconAnchor: [15, 15],
  html: `<div style="width:30px;height:30px;border-radius:8px;background:#111827;color:#fff;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/></svg></div>`,
});

/** Enquadra o mapa nos pontos quando eles mudam. */
const Enquadrar: React.FC<{ pontos: Coord[] }> = ({ pontos }) => {
  const map = useMap();
  const chave = pontos.map((p) => p.join(",")).join("|");
  useEffect(() => {
    if (pontos.length === 0) return;
    if (pontos.length === 1) map.setView(pontos[0], 11);
    else map.fitBounds(L.latLngBounds(pontos), { padding: [40, 40], maxZoom: 11 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, map]);
  return null;
};

interface ParadaPlano {
  cidade: string;
  bairros: string[];
  clientes: ClienteCarteira[];
}
interface ParadaAgendada {
  cidade: string;
  visitas: VisitaAgendada[];
}

const linhaDaRota = (saida: Coord | null, rota: RotaCalculada): Coord[] =>
  rota.ordem.length === 0
    ? []
    : [...(saida ? [saida] : []), ...rota.ordem.map((p) => p.coord), ...(saida ? [saida] : [])];

const RotaCobradorModal: React.FC<Props> = ({
  onFechar,
  cobradorId,
  cobradorNome,
  regras,
  carteira,
  visitasFuturas,
  coordDe,
  corDe,
  mesInicial,
}) => {
  const [mesRef, setMesRef] = useState(mesInicial);
  const [modo, setModo] = useState<Modo>("dia");
  const [dia, setDia] = useState<number | null>(null);
  const [verIdeal, setVerIdeal] = useState(true);
  const [verAgendado, setVerAgendado] = useState(true);
  const [aberta, setAberta] = useState<string | null>(null); // cidade com clientes abertos
  const [diaHover, setDiaHover] = useState<number | null>(null); // mes inteiro
  const [saida, setSaida] = useState<string | null>(null);
  const [saidaSalva, setSaidaSalva] = useState<string | null>(null);
  const [salvandoSaida, setSalvandoSaida] = useState(false);
  const [erroSaida, setErroSaida] = useState<string | null>(null);

  const [ano, mes] = mesRef.split("-").map(Number);
  const diasNoMes = new Date(ano, mes, 0).getDate();
  const diaSemana = (d: number) => new Date(ano, mes - 1, d).getDay();
  const mudarMes = (delta: number) => {
    const d = new Date(ano, mes - 1 + delta, 1);
    setMesRef(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    setDia(null);
  };
  const dataDoDia = (d: number) => `${mesRef}-${String(d).padStart(2, "0")}`;

  // Cidade de saida gravada (tabela pode ainda nao existir: segue sem ela).
  useEffect(() => {
    let vivo = true;
    void supabase
      .from("rota_saida_cobrador")
      .select("cidade")
      .eq("collector_id", cobradorId)
      .maybeSingle()
      .then(({ data }) => {
        if (!vivo) return;
        setSaidaSalva(data?.cidade ?? null);
        setSaida(data?.cidade ?? null);
      });
    return () => {
      vivo = false;
    };
  }, [cobradorId]);

  const cidadesDoCobrador = useMemo(() => {
    const s = new Set<string>([...carteira.map((c) => c.cidade), ...regras.map((r) => r.city)]);
    return [...s].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [carteira, regras]);
  const sugestaoSaida = useMemo(
    () => [...carteira].sort((a, b) => b.clientes - a.clientes)[0]?.cidade ?? null,
    [carteira],
  );
  const saidaUsada = saida ?? sugestaoSaida;
  const coordSaida = saidaUsada ? coordDe(saidaUsada) : null;

  const gravarSaida = async (cidade: string) => {
    setSaida(cidade);
    setSalvandoSaida(true);
    setErroSaida(null);
    const { error } = await supabase.rpc("definir_saida_rota", {
      p_collector_id: cobradorId,
      p_cidade: cidade,
    });
    setSalvandoSaida(false);
    if (error)
      setErroSaida("Não foi possível gravar a saída (o banco ainda não tem esta atualização?). Vale só agora.");
    else setSaidaSalva(cidade);
  };

  // ---------------- o que cada dia tem ----------------
  const porCidade = useMemo(() => {
    const m = new Map<string, { cidadeDias: Set<number>; bairroDias: Map<string, Set<number>> }>();
    regras.forEach((r) => {
      const x = m.get(r.city) ?? { cidadeDias: new Set<number>(), bairroDias: new Map() };
      const d = Number(r.allowed_date);
      if (r.neighborhood) {
        if (!x.bairroDias.has(r.neighborhood)) x.bairroDias.set(r.neighborhood, new Set());
        x.bairroDias.get(r.neighborhood)!.add(d);
      } else x.cidadeDias.add(d);
      m.set(r.city, x);
    });
    return m;
  }, [regras]);

  /** Plano: cidades do dia, com os bairros e os clientes que caem nele. */
  const planoDoDia = useMemo(
    () => (d: number): ParadaPlano[] => {
      const out: ParadaPlano[] = [];
      porCidade.forEach((x, cidade) => {
        const cidadeNoDia = x.cidadeDias.has(d);
        const proprios = [...x.bairroDias.entries()].filter(([, ds]) => ds.has(d)).map(([b]) => b);
        if (!cidadeNoDia && proprios.length === 0) return;
        const comRegra = new Set(x.bairroDias.keys());
        const entra = (bairro: string) =>
          proprios.includes(bairro) || (cidadeNoDia && !comRegra.has(bairro));
        const cart = carteira.find((c) => c.cidade === cidade);
        const clientes = (cart?.lista ?? [])
          .filter((c) => entra(c.bairro))
          .sort((a, b) => b.vencido - a.vencido || a.nome.localeCompare(b.nome, "pt-BR"));
        const bairros =
          comRegra.size > 0
            ? [...new Set([...proprios, ...(cart?.bairros ?? []).map((b) => b.bairro).filter(entra)])]
            : [];
        out.push({ cidade, bairros, clientes });
      });
      return out;
    },
    [porCidade, carteira],
  );

  /** Agendado: visitas marcadas na data, por cidade. */
  const agendadoDoDia = useMemo(
    () => (d: number): ParadaAgendada[] => {
      const data = dataDoDia(d);
      const m = new Map<string, VisitaAgendada[]>();
      visitasFuturas.forEach((v) => {
        if (v.data !== data || !v.cidade) return;
        if (!m.has(v.cidade)) m.set(v.cidade, []);
        m.get(v.cidade)!.push(v);
      });
      return [...m.entries()].map(([cidade, visitas]) => ({ cidade, visitas }));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visitasFuturas, mesRef],
  );

  const resumoDias = useMemo(() => {
    const m = new Map<number, { plano: number; agendado: number }>();
    for (let d = 1; d <= diasNoMes; d++)
      m.set(d, {
        plano: planoDoDia(d).length,
        agendado: agendadoDoDia(d).reduce((s, p) => s + p.visitas.length, 0),
      });
    return m;
  }, [planoDoDia, agendadoDoDia, diasNoMes]);
  const temAlgo = (d: number) => {
    const r = resumoDias.get(d);
    return !!r && (r.plano > 0 || r.agendado > 0);
  };

  // Dia inicial: hoje (se tiver algo) ou o primeiro dia com algo.
  useEffect(() => {
    if (dia !== null && temAlgo(dia)) return;
    const hoje = todayLocalStr();
    const diaHoje = hoje.slice(0, 7) === mesRef ? Number(hoje.slice(8, 10)) : null;
    if (diaHoje && temAlgo(diaHoje)) setDia(diaHoje);
    else setDia([...resumoDias.keys()].find((d) => temAlgo(d)) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesRef, resumoDias]);

  const plano = useMemo(() => (dia ? planoDoDia(dia) : []), [dia, planoDoDia]);
  const agendado = useMemo(() => (dia ? agendadoDoDia(dia) : []), [dia, agendadoDoDia]);
  const agendadosNaCidade = (cidade: string) =>
    agendado.find((a) => a.cidade === cidade)?.visitas ?? [];
  const foraDoPlano = agendado.filter((a) => !plano.some((p) => p.cidade === a.cidade));

  const paradasCom = (cidades: string[]) =>
    cidades
      .map((cidade) => ({ cidade, coord: coordDe(cidade) }))
      .filter((p): p is { cidade: string; coord: Coord } => !!p.coord);
  const rotaIdeal = useMemo(
    () => calcularRota(coordSaida, paradasCom(plano.map((p) => p.cidade))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plano, coordSaida, coordDe],
  );
  const rotaAgendada = useMemo(
    () => calcularRota(coordSaida, paradasCom(agendado.map((p) => p.cidade))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agendado, coordSaida, coordDe],
  );
  const semLocal = [...new Set([...plano, ...agendado].map((p) => p.cidade))].filter((c) => !coordDe(c));
  const totalVisitas = agendado.reduce((s, p) => s + p.visitas.length, 0);
  const totalClientesPlano = plano.reduce((s, p) => s + p.clientes.length, 0);

  // Mes inteiro: todas as cidades com dia, e os dias de cada uma.
  const cidadesMes = useMemo(
    () =>
      [...porCidade.entries()]
        .map(([cidade, x]) => {
          const dias = new Set<number>(x.cidadeDias);
          x.bairroDias.forEach((ds) => ds.forEach((d) => dias.add(d)));
          return { cidade, dias: [...dias].sort((a, b) => a - b), coord: coordDe(cidade) };
        })
        .sort((a, b) => a.cidade.localeCompare(b.cidade, "pt-BR")),
    [porCidade, coordDe],
  );

  // Mes inteiro: a rota ideal de cada dia do plano.
  const rotasMes = useMemo(() => {
    const out: { dia: number; rota: RotaCalculada; clientes: number }[] = [];
    for (let d = 1; d <= diasNoMes; d++) {
      const p = planoDoDia(d);
      if (p.length === 0) continue;
      out.push({
        dia: d,
        rota: calcularRota(coordSaida, paradasCom(p.map((x) => x.cidade))),
        clientes: p.reduce((s, x) => s + x.clientes.length, 0),
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planoDoDia, diasNoMes, coordSaida, coordDe]);
  const kmMes = rotasMes.reduce((s, r) => s + r.rota.totalKm, 0);
  const horasMes = rotasMes.reduce((s, r) => s + r.rota.horas, 0);
  const CORES_DIA = ["#4f46e5", "#0891b2", "#16a34a", "#ca8a04", "#db2777", "#7c3aed", "#ea580c", "#0d9488"];

  const pontosMapa: Coord[] =
    modo === "mes"
      ? [...cidadesMes.map((c) => c.coord).filter((c): c is Coord => !!c), ...(coordSaida ? [coordSaida] : [])]
      : [
          ...rotaIdeal.ordem.map((p) => p.coord),
          ...rotaAgendada.ordem.map((p) => p.coord),
          ...(coordSaida ? [coordSaida] : []),
        ];
  const centro: Coord = pontosMapa[0] ?? [-5.2, -40.6];
  const numeroIdeal = (cidade: string) => rotaIdeal.ordem.findIndex((p) => p.cidade === cidade) + 1;

  // ---------------- pedacos de tela ----------------
  const listaClientes = (p: ParadaPlano) => {
    const agendadosDocs = new Set(agendadosNaCidade(p.cidade).map((v) => v.documento));
    return (
      <ul className="mt-1.5 max-h-64 space-y-0.5 overflow-y-auto rounded-lg bg-gray-50 p-2 dark:bg-dark-bg">
        {p.clientes.map((c) => (
          <li key={c.documento} className="flex items-center gap-2 text-[11px]">
            <span className="min-w-0 flex-1 truncate text-gray-800 dark:text-dark-text" title={c.nome}>
              {c.nome}
              {c.bairro && <span className="text-gray-400"> · {c.bairro}</span>}
            </span>
            {agendadosDocs.has(c.documento) && (
              <span className="flex-shrink-0 rounded bg-orange-100 px-1 text-[10px] font-semibold text-orange-700">
                agendado
              </span>
            )}
            {c.vencido > 0 && (
              <span className="flex-shrink-0 font-semibold text-red-600" title="Vencido">
                {formatCurrency(c.vencido)}
              </span>
            )}
            {c.aVencer > 0 && (
              <span className="flex-shrink-0 text-gray-500" title="A vencer">
                {formatCurrency(c.aVencer)}
              </span>
            )}
          </li>
        ))}
        {p.clientes.length === 0 && <li className="text-[11px] text-gray-400">Nenhum cliente na carteira.</li>}
      </ul>
    );
  };
  const listaVisitas = (visitas: VisitaAgendada[]) => (
    <ul className="mt-1.5 max-h-64 space-y-0.5 overflow-y-auto rounded-lg bg-orange-50/60 p-2 dark:bg-orange-900/10">
      {visitas.map((v, i) => (
        <li key={`${v.documento}-${i}`} className="flex items-center gap-2 text-[11px]">
          <span className="min-w-0 flex-1 truncate text-gray-800 dark:text-dark-text" title={v.nome ?? ""}>
            {v.nome || v.documento}
            {v.bairro && <span className="text-gray-400"> · {v.bairro}</span>}
          </span>
          {v.valor ? (
            <span className="flex-shrink-0 text-gray-600" title="Valor no agendamento">
              {formatCurrency(v.valor)}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3" onClick={onFechar}>
      <div
        className="flex h-[92vh] w-[96vw] max-w-[1700px] flex-col overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-dark-bg-secondary"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecalho */}
        <div className="flex flex-wrap items-center gap-3 border-b border-gray-100 px-5 py-3 dark:border-dark-border">
          <Route className="h-5 w-5 text-indigo-600" />
          <h3 className="text-base font-bold text-gray-900 dark:text-dark-text">Rota de {cobradorNome}</h3>
          <div className="flex rounded-lg border border-gray-200 p-0.5 text-xs font-semibold dark:border-dark-border">
            {(
              [
                ["dia", "Dia a dia", CalendarDays],
                ["mes", "Mês inteiro", MapIcon],
              ] as const
            ).map(([k, rotulo, Icone]) => (
              <button
                key={k}
                onClick={() => setModo(k)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 ${
                  modo === k ? "bg-indigo-600 text-white" : "text-gray-600 hover:bg-gray-100 dark:text-dark-text"
                }`}
              >
                <Icone className="h-3.5 w-3.5" /> {rotulo}
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-2 text-xs text-gray-600 dark:text-dark-text-secondary">
            <Home className="h-4 w-4 text-gray-800 dark:text-dark-text" />
            Sai de
            <select
              value={saidaUsada ?? ""}
              onChange={(e) => void gravarSaida(e.target.value)}
              className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-sm font-semibold text-gray-800 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
            >
              {cidadesDoCobrador.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {salvandoSaida && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {!saidaSalva && !salvandoSaida && (
              <span className="text-amber-600" title="Ainda não escolhida: usando a cidade com mais clientes">
                (sugestão)
              </span>
            )}
          </label>
          <button onClick={onFechar} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        {erroSaida && (
          <div className="bg-amber-50 px-5 py-1.5 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
            {erroSaida}
          </div>
        )}

        {/* Faixa de dias */}
        <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2 dark:border-dark-border">
          <button onClick={() => mudarMes(-1)} className="rounded p-1 hover:bg-gray-100" aria-label="Mês anterior">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="w-28 text-center text-sm font-bold text-gray-800 dark:text-dark-text">
            {MESES[mes - 1]} {ano}
          </span>
          <button onClick={() => mudarMes(1)} className="rounded p-1 hover:bg-gray-100" aria-label="Próximo mês">
            <ChevronRight className="h-4 w-4" />
          </button>
          {modo === "dia" && (
            <div className="flex flex-1 gap-0.5 overflow-x-auto pb-1">
              {Array.from({ length: diasNoMes }, (_, i) => i + 1).map((d) => {
                const r = resumoDias.get(d) ?? { plano: 0, agendado: 0 };
                const w = diaSemana(d);
                const sel = d === dia;
                const algo = r.plano > 0 || r.agendado > 0;
                return (
                  <button
                    key={d}
                    disabled={!algo}
                    onClick={() => {
                      setDia(d);
                      setAberta(null);
                    }}
                    title={`${r.plano} ${r.plano === 1 ? "cidade" : "cidades"} no plano · ${r.agendado} ${
                      r.agendado === 1 ? "visita agendada" : "visitas agendadas"
                    }`}
                    className={`flex w-9 flex-shrink-0 flex-col items-center rounded-lg py-1 text-[10px] ${
                      sel
                        ? "bg-indigo-600 text-white"
                        : algo
                          ? "bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-200"
                          : "text-gray-300"
                    }`}
                  >
                    <span className={w === 0 && !sel ? "text-rose-400" : ""}>{SEMANA[w]}</span>
                    <span className="text-sm font-bold leading-tight">{d}</span>
                    <span className="flex h-2 items-center gap-0.5">
                      {r.plano > 0 && <span className={`h-1.5 w-1.5 rounded-full ${sel ? "bg-white" : "bg-indigo-500"}`} />}
                      {r.agendado > 0 && <span className="h-1.5 w-1.5 rounded-full bg-orange-500" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[1fr_460px]">
          {/* Mapa */}
          <div className="relative min-h-[300px]">
            <MapContainer center={centro} zoom={9} className="h-full w-full" scrollWheelZoom>
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <Enquadrar pontos={pontosMapa} />
              {modo === "mes" &&
                rotasMes.map((r, i) => {
                  const destaque = diaHover === r.dia;
                  return (
                    <Polyline
                      key={`m-${r.dia}-${destaque}`}
                      positions={linhaDaRota(coordSaida, r.rota)}
                      pathOptions={{
                        color: CORES_DIA[i % CORES_DIA.length],
                        weight: destaque ? 5 : 2,
                        opacity: diaHover === null ? 0.45 : destaque ? 0.95 : 0.12,
                      }}
                      eventHandlers={{
                        mouseover: () => setDiaHover(r.dia),
                        mouseout: () => setDiaHover(null),
                        click: () => {
                          setModo("dia");
                          setDia(r.dia);
                        },
                      }}
                    >
                      <Tooltip sticky>
                        Dia {r.dia}: {r.rota.ordem.map((p) => p.cidade).join(" → ")} · {Math.round(r.rota.totalKm)} km
                      </Tooltip>
                    </Polyline>
                  );
                })}
              {modo === "dia" && verAgendado && rotaAgendada.ordem.length > 0 && (
                <Polyline
                  positions={linhaDaRota(coordSaida, rotaAgendada)}
                  pathOptions={{ color: COR_AGENDADO, weight: 4, opacity: 0.8 }}
                />
              )}
              {modo === "dia" && verIdeal && rotaIdeal.ordem.length > 0 && (
                <Polyline
                  positions={linhaDaRota(coordSaida, rotaIdeal)}
                  pathOptions={{ color: COR_IDEAL, weight: 4, opacity: 0.85, dashArray: "8 7" }}
                />
              )}
              {coordSaida && (
                <Marker position={coordSaida} icon={iconeSaida}>
                  <Tooltip direction="top" offset={[0, -14]}>
                    Saída: {saidaUsada}
                  </Tooltip>
                </Marker>
              )}
              {modo === "mes"
                ? cidadesMes.map(
                    (c) =>
                      c.coord && (
                        <Marker key={c.cidade} position={c.coord} icon={icone(corDe(c.cidade), "", 18)}>
                          <Tooltip direction="top" offset={[0, -8]}>
                            <b>{c.cidade}</b>
                            <br />
                            dias {c.dias.join(", ")}
                          </Tooltip>
                        </Marker>
                      ),
                  )
                : [
                    ...(verIdeal
                      ? rotaIdeal.ordem.map((p, i) => {
                          const n = agendadosNaCidade(p.cidade).length;
                          return (
                            <Marker
                              key={`i-${p.cidade}`}
                              position={p.coord}
                              icon={icone(corDe(p.cidade), String(i + 1), 28, n > 0 && verAgendado ? COR_AGENDADO : "#fff")}
                            >
                              <Tooltip direction="top" offset={[0, -14]} permanent>
                                {p.cidade}
                                {n > 0 && verAgendado ? ` · ${n} agend.` : ""}
                              </Tooltip>
                            </Marker>
                          );
                        })
                      : []),
                    ...(verAgendado
                      ? rotaAgendada.ordem
                          .filter((p) => !verIdeal || numeroIdeal(p.cidade) === 0)
                          .map((p) => (
                            <Marker key={`a-${p.cidade}`} position={p.coord} icon={icone(COR_AGENDADO, "!", 26)}>
                              <Tooltip direction="top" offset={[0, -14]} permanent>
                                {p.cidade} · {agendadosNaCidade(p.cidade).length} agend.
                                {verIdeal ? " (fora do plano)" : ""}
                              </Tooltip>
                            </Marker>
                          ))
                      : []),
                  ]}
            </MapContainer>
            {modo === "dia" && (
              <div className="absolute right-3 top-3 z-[400] flex flex-col gap-1 rounded-xl bg-white/95 p-2 text-xs shadow dark:bg-dark-bg-secondary/95">
                <button
                  onClick={() => setVerIdeal((v) => !v)}
                  className={`flex items-center gap-2 rounded-md px-1.5 py-1 font-semibold ${verIdeal ? "" : "opacity-40"}`}
                >
                  <span className="w-6 border-t-[3px] border-dashed" style={{ borderColor: COR_IDEAL }} />
                  Rota ideal (plano)
                </button>
                <button
                  onClick={() => setVerAgendado((v) => !v)}
                  className={`flex items-center gap-2 rounded-md px-1.5 py-1 font-semibold ${verAgendado ? "" : "opacity-40"}`}
                >
                  <span className="w-6 border-t-[3px]" style={{ borderColor: COR_AGENDADO }} />
                  Rota dos agendamentos
                </button>
              </div>
            )}
          </div>

          {/* Roteiro */}
          <div className="min-h-0 overflow-y-auto border-l border-gray-100 p-4 dark:border-dark-border">
            {modo === "mes" ? (
              <div>
                <div className="mb-3 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 dark:border-indigo-900 dark:bg-indigo-900/20">
                  <div className="text-[10px] font-bold uppercase text-indigo-500">
                    Rota ideal de {MESES[mes - 1].toLowerCase()}
                  </div>
                  <div className="text-xl font-bold text-gray-900 dark:text-dark-text">
                    {Math.round(kmMes).toLocaleString("pt-BR")} km
                  </div>
                  <div className="text-[11px] text-gray-600 dark:text-dark-text-secondary">
                    {rotasMes.length} dias de rota · ~{formatarHoras(horasMes)} de estrada · média{" "}
                    {rotasMes.length ? Math.round(kmMes / rotasMes.length) : 0} km por dia
                  </div>
                </div>
                <div className="mb-1 text-xs font-bold uppercase text-gray-400">Dia a dia</div>
                <ul className="space-y-0.5">
                  {rotasMes.map((r, i) => {
                    const longe = r.rota.ordem.some(
                      (_p, k) => k > 0 && r.rota.trechos[coordSaida ? k : k - 1] / FATOR_ESTRADA > LIMITE_KM_MESMO_DIA,
                    );
                    return (
                      <li key={r.dia}>
                        <button
                          type="button"
                          onMouseEnter={() => setDiaHover(r.dia)}
                          onMouseLeave={() => setDiaHover(null)}
                          onClick={() => {
                            setModo("dia");
                            setDia(r.dia);
                          }}
                          title="Abrir o dia"
                          className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left ${
                            diaHover === r.dia ? "bg-indigo-50 dark:bg-indigo-900/30" : "hover:bg-gray-50 dark:hover:bg-dark-bg"
                          }`}
                        >
                          <span
                            className="mt-0.5 flex h-7 w-9 flex-shrink-0 flex-col items-center justify-center rounded-md text-white"
                            style={{ background: CORES_DIA[i % CORES_DIA.length] }}
                          >
                            <span className="text-[9px] leading-none opacity-80">{SEMANA[diaSemana(r.dia)]}</span>
                            <span className="text-xs font-bold leading-none">{r.dia}</span>
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-gray-800 dark:text-dark-text">
                              {r.rota.ordem.map((p) => p.cidade).join(" → ") || "—"}
                            </span>
                            <span className="text-[11px] text-gray-500">
                              {Math.round(r.rota.totalKm)} km · ~{formatarHoras(r.rota.horas)} · {r.clientes} clientes
                            </span>
                          </span>
                          {longe && (
                            <span title={`Tem cidades a mais de ${LIMITE_KM_MESMO_DIA} km no mesmo dia`}>
                              <AlertTriangle className="mt-1 h-4 w-4 flex-shrink-0 text-red-500" />
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {cidadesMes.some((c) => !c.coord) && (
                  <div className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
                    Sem localização no mapa: {cidadesMes.filter((c) => !c.coord).map((c) => c.cidade).join(", ")}.
                  </div>
                )}
              </div>
            ) : dia === null ? (
              <div className="py-10 text-center text-sm text-gray-400">Nada programado nem agendado neste mês.</div>
            ) : (
              <>
                {/* Ideal x agendado */}
                <div className="mb-4 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3 dark:border-indigo-900 dark:bg-indigo-900/20">
                    <div className="text-[10px] font-bold uppercase text-indigo-500">Rota ideal · dia {dia}</div>
                    <div className="text-xl font-bold text-gray-900 dark:text-dark-text">
                      {Math.round(rotaIdeal.totalKm)} km
                    </div>
                    <div className="text-[11px] text-gray-600 dark:text-dark-text-secondary">
                      ~{formatarHoras(rotaIdeal.horas)} · {plano.length} {plano.length === 1 ? "cidade" : "cidades"} ·{" "}
                      {totalClientesPlano} clientes
                    </div>
                  </div>
                  <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-3 dark:border-orange-900 dark:bg-orange-900/20">
                    <div className="text-[10px] font-bold uppercase text-orange-600">Agendado · dia {dia}</div>
                    <div className="text-xl font-bold text-gray-900 dark:text-dark-text">
                      {totalVisitas ? `${Math.round(rotaAgendada.totalKm)} km` : "—"}
                    </div>
                    <div className="text-[11px] text-gray-600 dark:text-dark-text-secondary">
                      {totalVisitas
                        ? `~${formatarHoras(rotaAgendada.horas)} · ${agendado.length} ${agendado.length === 1 ? "cidade" : "cidades"} · ${totalVisitas} ${totalVisitas === 1 ? "visita" : "visitas"}`
                        : "nenhuma visita marcada"}
                    </div>
                  </div>
                </div>

                {plano.length > 0 && (
                  <>
                    <div className="mb-1 text-xs font-bold uppercase text-gray-400">Roteiro ideal</div>
                    <ol>
                      {coordSaida && (
                        <li className="flex items-center gap-2 pb-2 text-sm font-semibold text-gray-800 dark:text-dark-text">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-gray-900 text-white">
                            <Home className="h-3.5 w-3.5" />
                          </span>
                          Sai de {saidaUsada}
                        </li>
                      )}
                      {rotaIdeal.ordem.map((o, i) => {
                        const p = plano.find((x) => x.cidade === o.cidade)!;
                        const trecho = rotaIdeal.trechos[coordSaida ? i : i - 1];
                        const longeDemais = i > 0 && trecho / FATOR_ESTRADA > LIMITE_KM_MESMO_DIA;
                        const ag = agendadosNaCidade(p.cidade).length;
                        const open = aberta === p.cidade;
                        return (
                          <li key={p.cidade}>
                            {trecho !== undefined && (
                              <div
                                className={`ml-3 border-l-2 border-dashed py-1 pl-4 text-[11px] ${
                                  longeDemais ? "border-red-300 text-red-600" : "border-indigo-200 text-gray-500"
                                }`}
                              >
                                {Math.round(trecho)} km
                                {longeDemais && (
                                  <span className="ml-1 inline-flex items-center gap-0.5">
                                    <AlertTriangle className="h-3 w-3" /> mais de {LIMITE_KM_MESMO_DIA} km
                                  </span>
                                )}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => setAberta(open ? null : p.cidade)}
                              className="flex w-full items-start gap-2 rounded-lg py-1 text-left hover:bg-gray-50 dark:hover:bg-dark-bg"
                            >
                              <span
                                className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                                style={{ background: corDe(p.cidade) }}
                              >
                                {i + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-gray-800 dark:text-dark-text">
                                  {p.cidade}
                                  <span className="font-normal text-gray-500">· {p.clientes.length} cli.</span>
                                  {ag > 0 && (
                                    <span className="rounded-full bg-orange-100 px-1.5 text-[10px] font-bold text-orange-700">
                                      {ag} {ag === 1 ? "agendado" : "agendados"}
                                    </span>
                                  )}
                                  <ChevronDown
                                    className={`ml-auto h-4 w-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
                                  />
                                </div>
                                {p.bairros.length > 0 && (
                                  <div className="text-[11px] leading-snug text-gray-500" title={p.bairros.join(", ")}>
                                    {p.bairros.slice(0, 6).join(", ")}
                                    {p.bairros.length > 6 ? ` e mais ${p.bairros.length - 6}` : ""}
                                  </div>
                                )}
                              </div>
                            </button>
                            {open && <div className="ml-8">{listaClientes(p)}</div>}
                          </li>
                        );
                      })}
                      {coordSaida && rotaIdeal.ordem.length > 0 && (
                        <li>
                          <div className="ml-3 border-l-2 border-dashed border-indigo-200 py-1 pl-4 text-[11px] text-gray-500">
                            {Math.round(rotaIdeal.trechos[rotaIdeal.trechos.length - 1])} km
                          </div>
                          <div className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-dark-text">
                            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-gray-900 text-white">
                              <Home className="h-3.5 w-3.5" />
                            </span>
                            Volta para {saidaUsada}
                          </div>
                        </li>
                      )}
                    </ol>
                  </>
                )}

                {foraDoPlano.length > 0 && (
                  <div className="mt-4">
                    <div className="mb-1 flex items-center gap-1 text-xs font-bold uppercase text-orange-600">
                      <AlertTriangle className="h-3.5 w-3.5" /> Agendado fora do plano
                    </div>
                    {foraDoPlano.map((a) => {
                      const open = aberta === `ag:${a.cidade}`;
                      return (
                        <div key={a.cidade}>
                          <button
                            type="button"
                            onClick={() => setAberta(open ? null : `ag:${a.cidade}`)}
                            className="flex w-full items-center gap-2 rounded-lg py-1 text-left text-sm hover:bg-gray-50 dark:hover:bg-dark-bg"
                          >
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-500 text-xs font-bold text-white">
                              !
                            </span>
                            <span className="font-semibold text-gray-800 dark:text-dark-text">{a.cidade}</span>
                            <span className="text-gray-500">
                              · {a.visitas.length} {a.visitas.length === 1 ? "visita" : "visitas"}
                            </span>
                            <ChevronDown
                              className={`ml-auto h-4 w-4 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
                            />
                          </button>
                          {open && <div className="ml-8">{listaVisitas(a.visitas)}</div>}
                        </div>
                      );
                    })}
                  </div>
                )}

                {plano.length === 0 && foraDoPlano.length === 0 && (
                  <div className="py-6 text-center text-sm text-gray-400">Nada neste dia.</div>
                )}

                {semLocal.length > 0 && (
                  <div className="mt-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
                    Sem localização no mapa: {semLocal.join(", ")}.
                  </div>
                )}
              </>
            )}
            <p className="mt-4 text-[10px] leading-snug text-gray-400">
              Distância em linha reta × {String(FATOR_ESTRADA).replace(".", ",")} (estimativa de estrada) e{" "}
              {VELOCIDADE_MEDIA_KMH} km/h de média. Localização: centro de cada cidade (IBGE), não o endereço do
              cliente. Vencido em vermelho, a vencer em cinza.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default RotaCobradorModal;
