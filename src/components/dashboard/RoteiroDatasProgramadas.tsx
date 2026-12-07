import { MarcaSelecao } from "../common/KitListaGestor";
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarCheck,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Save,
  Undo2,
  Download,
  Eraser,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  Target,
  X,
  Route as RouteIcon,
} from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { supabase } from "../../lib/supabase";
import { AllowedVisitDate, Collection } from "../../types";
import { dataCache } from "../../utils/cache";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { addDaysLocalStr, todayLocalStr } from "../../config/visitStatus";
import { collectionsBalanceSplit } from "../../filters/clientStatus";
import { criarCalculoAtraso } from "../../utils/formatters";
import InfoDica from "../common/InfoDica";
import {
  SUGESTAO_PADRAO,
  VisitaFeita,
  aderencia,
  exportarDatasProgramadasExcel,
  sugerirRoteiro,
  dividirPorBairros,
  conflitosRoteiro,
  CLIENTES_MINIMO_2_DIAS_PADRAO,
  OPCOES_MINIMO_2_DIAS,
  VisitaAgendada,
  Conflito,
} from "../../utils/roteiroDatasProgramadas";
import {
  Coord,
  IndiceMunicipios,
  LIMITE_KM_MESMO_DIA,
  OPCOES_LIMITE_KM,
  OPCOES_TOLERANCIA_KM,
  indexarMunicipios,
  kmEntre,
  localizarCidade,
} from "../../utils/distanciaCidades";

// Roteiro do cobrador externo (Acompanhamento de Visitas > Datas Programadas,
// 07/12/2026). Substitui o formulario cidade a cidade por uma grade
// cidades x dias do mes (clique ou arraste para marcar) com o calendario do
// mes ao lado, sugestao automatica e aderencia (visitas no dia programado).
// Regras continuam em allowed_visit_dates: dia do mes por cobrador + cidade
// (+ bairro opcional, que vale no lugar da cidade). So cobrador externo
// ('collector') ativo: e o unico perfil cuja agenda le estas datas.

// Mapa (Leaflet) so carrega quando abrir a rota.
const RotaCobradorModal = React.lazy(() => import("./RotaCobradorModal"));
const AgendarPeloRoteiroModal = React.lazy(() => import("./AgendarPeloRoteiroModal"));

const DIAS = Array.from({ length: 31 }, (_, i) => i + 1);
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const CORES = [
  "#2563eb", "#16a34a", "#ea580c", "#9333ea", "#0891b2", "#db2777",
  "#ca8a04", "#4f46e5", "#059669", "#dc2626", "#7c3aed", "#0d9488",
  "#c2410c", "#65a30d", "#be185d", "#475569",
];
const HISTORICO_DIAS = 90;

const brl = (v: number) => {
  if (v >= 1_000_000)
    return `R$ ${(v / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`;
  if (v >= 1_000) return `R$ ${Math.round(v / 1_000).toLocaleString("pt-BR")} mil`;
  return `R$ ${Math.round(v).toLocaleString("pt-BR")}`;
};
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0);
const corAderencia = (p: number) =>
  p >= 70 ? "text-green-600 dark:text-green-400" : p >= 40 ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";
const barraAderencia = (p: number) =>
  p >= 70 ? "bg-green-500" : p >= 40 ? "bg-amber-500" : "bg-red-500";

/** Chave de linha: cidade ou cidade|bairro. */
const chave = (cidade: string, bairro?: string | null) =>
  bairro ? `${cidade}|${bairro}` : cidade;

interface LinhaBairro {
  bairro: string;
  clientes: number;
  vencido: number;
}
interface LinhaCidade {
  cidade: string;
  clientes: number;
  vencido: number;
  bairros: LinhaBairro[];
  /** Clientes da cidade (para a rota mostrar quem visitar). */
  lista: { documento: string; nome: string; bairro: string; vencido: number; aVencer: number }[];
}

type Base = "vencido" | "clientes";
type Filtro = "todas" | "sem_dia" | "com_dia" | "fora_rota" | "bairro" | "sem_cliente";

const semAcento = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Rascunho guardado fora do componente: trocar de aba no app desmonta a
// tela e nao pode perder o que nao foi salvo.
let rascunhoGuardado: { cobradorId: string; edicoes: Map<string, Set<number>> } | null =
  null;

const RoteiroDatasProgramadas: React.FC = () => {
  const { collections, users, fetchAllowedVisitDates, acordoAtivoOverdueMap } =
    useCollection();

  const [regras, setRegras] = useState<AllowedVisitDate[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [cobradorId, setCobradorId] = useState(() => rascunhoGuardado?.cobradorId ?? "");
  const [mesRef, setMesRef] = useState(() => todayLocalStr().slice(0, 7));
  const [historico, setHistorico] = useState<VisitaFeita[]>([]);
  const [visitasFuturas, setVisitasFuturas] = useState<VisitaAgendada[]>([]);
  const [municipios, setMunicipios] = useState<IndiceMunicipios | null>(null);
  // Aviso na hora de marcar (ex.: cidade longe de outra no mesmo dia).
  const [avisoRapido, setAvisoRapido] = useState<string | null>(null);
  const [verRota, setVerRota] = useState(false);
  const [agendarRoteiro, setAgendarRoteiro] = useState(false);
  const [expandidas, setExpandidas] = useState<Set<string>>(new Set());
  const [foco, setFoco] = useState<string | null>(null); // cidade em destaque
  const [diaFoco, setDiaFoco] = useState<number | null>(null);
  const [sugestao, setSugestao] = useState<Map<string, number[]> | null>(null);
  const [base, setBase] = useState<Base>("vencido");
  const [diasTrabalho, setDiasTrabalho] = useState(SUGESTAO_PADRAO.diasTrabalho);
  // Sem limite de cidades por dia (07/12, regra do gestor): a regra e a
  // distancia -- ate LIMITE_KM_MESMO_DIA, quantas cidades quiser.
  const maxPorDia = 99;
  // Proposta tambem divide a cidade grande entre os bairros (07/12).
  const [dividirBairros, setDividirBairros] = useState(true);
  // Nao trabalha sabado/domingo: vale para o mes da grade (dia do mes muda
  // de dia da semana a cada mes).
  const [semFimDeSemana, setSemFimDeSemana] = useState(false);
  // Mais clientes que isto: 2 dias ou mais (15 ou 30; lembra a escolha).
  const [minClientes2Dias, setMinClientes2Dias] = useState<number>(() => {
    const v = Number(localStorage.getItem("datasProgramadas.minClientes2Dias"));
    return (OPCOES_MINIMO_2_DIAS as readonly number[]).includes(v)
      ? v
      : CLIENTES_MINIMO_2_DIAS_PADRAO;
  });
  useEffect(() => {
    localStorage.setItem("datasProgramadas.minClientes2Dias", String(minClientes2Dias));
  }, [minClientes2Dias]);
  // Distancia no mesmo dia (07/12, pedido do gestor): limite e tolerancia
  // escolhidos no painel (lembra a escolha). Tolerancia so vale para a
  // cidade que ficaria sem nenhum dia na montagem automatica.
  const [limiteKm, setLimiteKm] = useState<number>(() => {
    const v = Number(localStorage.getItem("datasProgramadas.limiteKm"));
    return OPCOES_LIMITE_KM.includes(v) ? v : LIMITE_KM_MESMO_DIA;
  });
  const [toleranciaKm, setToleranciaKm] = useState<number>(() => {
    const v = localStorage.getItem("datasProgramadas.toleranciaKm");
    return v != null && OPCOES_TOLERANCIA_KM.includes(Number(v)) ? Number(v) : 20;
  });
  useEffect(() => {
    localStorage.setItem("datasProgramadas.limiteKm", String(limiteKm));
    localStorage.setItem("datasProgramadas.toleranciaKm", String(toleranciaKm));
  }, [limiteKm, toleranciaKm]);
  const [encaixadas, setEncaixadas] = useState<
    Map<string, { dia: number; cidade: string; km: number }>
  >(new Map());
  // Dias por cidade escolhidos pelo gestor na proposta (- 1 dia +).
  const [diasFixos, setDiasFixos] = useState<Map<string, number>>(new Map());
  const [confirmar, setConfirmar] = useState<null | "aplicar" | "limpar">(null);
  const [filtro, setFiltro] = useState<Filtro>("todas");
  // Cidades que ficam como estao ao salvar a proposta automatica.
  const [mantidas, setMantidas] = useState<Set<string>>(new Set());
  // Rascunho (07/12, pedido do usuario apos limpar uma cidade sem querer):
  // nada vai ao banco ate "Salvar alteracoes". Linha editada -> dias dela.
  const [edicoes, setEdicoes] = useState<Map<string, Set<number>>>(
    () => rascunhoGuardado?.edicoes ?? new Map(),
  );
  useEffect(() => {
    rascunhoGuardado = edicoes.size > 0 ? { cobradorId, edicoes } : null;
  }, [edicoes, cobradorId]);
  const [revisarSalvar, setRevisarSalvar] = useState(false);
  const [trocarPara, setTrocarPara] = useState<string | null>(null);
  const [busca, setBusca] = useState("");

  // Pintura por arraste: linha, valor e celulas marcadas ate soltar.
  const [arrasto, setArrasto] = useState<{
    linha: string;
    cidade: string;
    bairro: string | null;
    valor: boolean;
    dias: Set<number>;
    /** true = mexendo na proposta (nada vai ao banco ate salvar). */
    proposta: boolean;
  } | null>(null);
  const arrastoRef = useRef(arrasto);
  arrastoRef.current = arrasto;

  // ---------------- dados ----------------
  const carregarRegras = useCallback(async () => {
    const { data, error } = await supabase
      .from("allowed_visit_dates")
      .select("*")
      .order("city", { ascending: true })
      .order("allowed_date", { ascending: true })
      .order("id", { ascending: true });
    if (error) {
      setErro(error.message);
    } else {
      setRegras((data || []) as AllowedVisitDate[]);
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    void carregarRegras();
  }, [carregarRegras]);

  const cobradores = useMemo(
    () =>
      (users || [])
        .filter((u) => u.type === "collector" && u.active !== false)
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [users],
  );
  const nomeCobrador = useCallback(
    (id?: string | null) =>
      (users || []).find((u) => u.id === id)?.name || "Sem cobrador",
    [users],
  );

  useEffect(() => {
    if (!cobradorId && cobradores.length > 0) setCobradorId(cobradores[0].id);
  }, [cobradores, cobradorId]);

  // Visitas feitas nos ultimos 90 dias (aderencia + cidades visitadas juntas).
  useEffect(() => {
    if (!cobradorId) return;
    let cancelado = false;
    const desde = addDaysLocalStr(todayLocalStr(), -HISTORICO_DIAS);
    fetchAllRows<{
      scheduled_date: string;
      client_city: string | null;
      client_neighborhood: string | null;
    }>(
      (from, to) =>
        supabase
          .from("scheduled_visits")
          .select("scheduled_date, client_city, client_neighborhood")
          .eq("collector_id", cobradorId)
          .in("status", ["realizada", "nao_encontrado"])
          .gte("scheduled_date", desde)
          .lte("scheduled_date", todayLocalStr())
          .order("id")
          .range(from, to),
      () => cancelado,
    )
      .then((rows) => {
        if (cancelado) return;
        setHistorico(
          rows.map((r) => ({
            data: r.scheduled_date,
            cidade: r.client_city,
            bairro: r.client_neighborhood,
          })),
        );
      })
      .catch(() => !cancelado && setHistorico([]));
    return () => {
      cancelado = true;
    };
  }, [cobradorId]);

  // Visitas agendadas daqui para frente (avisos e preferencia da proposta).
  useEffect(() => {
    if (!cobradorId) return;
    let cancelado = false;
    fetchAllRows<{
      scheduled_date: string;
      client_city: string | null;
      client_neighborhood: string | null;
      client_name: string | null;
      client_document: string | null;
      total_pending_value: number | null;
    }>(
      (from, to) =>
        supabase
          .from("scheduled_visits")
          .select(
            "scheduled_date, client_city, client_neighborhood, client_name, client_document, total_pending_value",
          )
          .eq("collector_id", cobradorId)
          .eq("status", "agendada")
          .gte("scheduled_date", todayLocalStr())
          .order("id")
          .range(from, to),
      () => cancelado,
    )
      .then((rows) => {
        if (cancelado) return;
        setVisitasFuturas(
          rows.map((r) => ({
            data: r.scheduled_date,
            cidade: r.client_city,
            bairro: r.client_neighborhood,
            nome: r.client_name,
            documento: r.client_document,
            valor: r.total_pending_value,
          })),
        );
      })
      .catch(() => !cancelado && setVisitasFuturas([]));
    return () => {
      cancelado = true;
    };
  }, [cobradorId]);

  // Coordenadas dos municipios (arquivo grande: carrega so nesta tela).
  useEffect(() => {
    let vivo = true;
    void import("../../data/municipiosCoord").then((m) => {
      if (vivo) setMunicipios(indexarMunicipios(m.MUNICIPIOS_COORD));
    });
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    if (!avisoRapido) return;
    const t = setTimeout(() => setAvisoRapido(null), 7000);
    return () => clearTimeout(t);
  }, [avisoRapido]);

  // Carteira do cobrador por cidade e bairro (clientes e vencido).
  const carteira = useMemo<LinhaCidade[]>(() => {
    if (!cobradorId) return [];
    const porCliente = new Map<string, Collection[]>();
    collections.forEach((t) => {
      if (t.user_id !== cobradorId || !t.documento) return;
      if (!porCliente.has(t.documento)) porCliente.set(t.documento, []);
      porCliente.get(t.documento)!.push(t);
    });
    const atraso = criarCalculoAtraso();
    const cidades = new Map<string, LinhaCidade>();
    const bairros = new Map<string, LinhaBairro>();
    porCliente.forEach((titulos, doc) => {
      const cidade = titulos.find((t) => t.cidade)?.cidade?.trim();
      if (!cidade) return;
      const bairro = titulos.find((t) => t.bairro)?.bairro?.trim() || "";
      const { vencido, aVencer } = collectionsBalanceSplit(
        doc,
        titulos,
        acordoAtivoOverdueMap,
        atraso,
      );
      const c = cidades.get(cidade) ?? { cidade, clientes: 0, vencido: 0, bairros: [], lista: [] };
      c.clientes += 1;
      c.vencido += vencido;
      c.lista.push({
        documento: doc,
        nome: titulos.find((t) => t.cliente)?.cliente?.trim() || doc,
        bairro,
        vencido,
        aVencer,
      });
      cidades.set(cidade, c);
      if (bairro) {
        const k = chave(cidade, bairro);
        const b = bairros.get(k) ?? { bairro, clientes: 0, vencido: 0 };
        b.clientes += 1;
        b.vencido += vencido;
        bairros.set(k, b);
      }
    });
    bairros.forEach((b, k) => {
      const cidade = k.slice(0, k.length - b.bairro.length - 1);
      cidades.get(cidade)?.bairros.push(b);
    });
    const lista = [...cidades.values()];
    lista.forEach((c) => c.bairros.sort((a, b) => b.clientes - a.clientes));
    return lista;
  }, [collections, cobradorId, acordoAtivoOverdueMap]);

  /** Clientes por linha (cidade e cidade|bairro). */
  const clientesPorLinha = useMemo(() => {
    const m = new Map<string, number>();
    carteira.forEach((c) => {
      m.set(c.cidade, c.clientes);
      c.bairros.forEach((b) => m.set(chave(c.cidade, b.bairro), b.clientes));
    });
    return m;
  }, [carteira]);

  /** Coordenada da sede da cidade (null = nao achada no IBGE). */
  const coordCidade = useMemo(() => {
    const ufPorCidade = new Map<string, Map<string, number>>();
    collections.forEach((t) => {
      if (t.user_id !== cobradorId || !t.cidade || !t.estado) return;
      const c = t.cidade.trim();
      const m = ufPorCidade.get(c) ?? new Map<string, number>();
      m.set(t.estado, (m.get(t.estado) ?? 0) + 1);
      ufPorCidade.set(c, m);
    });
    const ufs = [
      ...new Set([...ufPorCidade.values()].flatMap((m) => [...m.keys()].map((u) => u.toUpperCase().trim()))),
    ];
    const cache = new Map<string, Coord | null>();
    return (c: string): Coord | null => {
      if (!municipios) return null;
      if (!cache.has(c)) {
        const m = ufPorCidade.get(c);
        const uf = m ? [...m.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
        cache.set(c, localizarCidade(municipios, c, uf, ufs));
      }
      return cache.get(c) ?? null;
    };
  }, [collections, cobradorId, municipios]);
  const kmCidades = useMemo(
    () =>
      (a: string, b: string): number | null => {
        if (a === b) return 0;
        const ca = coordCidade(a);
        const cb = coordCidade(b);
        return ca && cb ? kmEntre(ca, cb) : null;
      },
    [coordCidade],
  );
  const longe = useCallback(
    (a: string, b: string) => (kmCidades(a, b) ?? 0) > limiteKm,
    [kmCidades, limiteKm],
  );
  /** Cidade que a montagem automatica deixou sem dia: por que (07/12,
   * pedido do usuario: "por qual motivo nao foi atribuido?"). Hoje o unico
   * motivo e a regra dos km: todo dia de trabalho ja tem cidade longe. */
  const motivoForaDaRota = useMemo(() => {
    const m = new Map<string, string>();
    if (!sugestao) return m;
    const naRota = [...sugestao.entries()].filter(([, d]) => d.length > 0).map(([c]) => c);
    sugestao.forEach((dias, cidade) => {
      if (dias.length > 0) return;
      let perto: { cidade: string; km: number } | null = null;
      naRota.forEach((o) => {
        const km = kmCidades(cidade, o);
        if (km !== null && (!perto || km < perto.km)) perto = { cidade: o, km };
      });
      const p = perto as { cidade: string; km: number } | null;
      m.set(
        cidade,
        `Ficou fora da montagem automática: todos os dias de trabalho já têm uma cidade a mais de ${limiteKm + toleranciaKm} km (limite ${limiteKm} km${toleranciaKm ? ` + ${toleranciaKm} km de tolerância` : ""}).` +
          (p ? `\nA cidade do roteiro mais perto é ${p.cidade}, a ${Math.round(p.km)} km.` : "") +
          `\nSe quiser visitá-la, marque um dia à mão (o aviso de distância vai aparecer) ou passe os clientes para outro cobrador.`,
      );
    });
    return m;
  }, [sugestao, kmCidades, limiteKm, toleranciaKm]);
  /** Dias do mes com visita agendada, por cidade (preferidos na proposta). */
  const diasAgendados = useMemo(() => {
    const m: Record<string, number[]> = {};
    visitasFuturas.forEach((v) => {
      if (!v.cidade) return;
      (m[v.cidade] ??= []).push(Number(v.data.slice(8, 10)));
    });
    return m;
  }, [visitasFuturas]);

  /** O que esta gravado no banco para o cobrador. */
  const regrasSalvas = useMemo(
    () => regras.filter((r) => r.collector_id === cobradorId),
    [regras, cobradorId],
  );
  /** Dias gravados por linha (dia -> id), para comparar e gravar. */
  const salvoPorLinha = useMemo(() => {
    const m = new Map<string, Map<number, string>>();
    regrasSalvas.forEach((r) => {
      const k = chave(r.city, r.neighborhood);
      if (!m.has(k)) m.set(k, new Map());
      m.get(k)!.set(Number(r.allowed_date), r.id);
    });
    return m;
  }, [regrasSalvas]);
  /** O que a tela mostra: o gravado com as linhas do rascunho por cima. */
  const regrasCobrador = useMemo(() => {
    const out = regrasSalvas.filter(
      (r) => !edicoes.has(chave(r.city, r.neighborhood)),
    );
    edicoes.forEach((dias, linha) => {
      const [city, bairro] = linha.split("|");
      dias.forEach((d) =>
        out.push({
          id: `rascunho:${linha}:${d}`,
          city,
          neighborhood: bairro || null,
          allowed_date: d,
          collector_id: cobradorId,
        } as AllowedVisitDate),
      );
    });
    return out;
  }, [regrasSalvas, edicoes, cobradorId]);

  /** Alteracoes do rascunho que diferem do gravado. */
  const pendencias = useMemo(() => {
    const lista: {
      linha: string;
      rotulo: string;
      entram: number[];
      saem: number[];
    }[] = [];
    edicoes.forEach((dias, linha) => {
      const salvo = salvoPorLinha.get(linha) ?? new Map<number, string>();
      const entram = [...dias].filter((d) => !salvo.has(d)).sort((a, b) => a - b);
      const saem = [...salvo.keys()].filter((d) => !dias.has(d)).sort((a, b) => a - b);
      if (entram.length || saem.length) {
        const [cidade, bairro] = linha.split("|");
        lista.push({
          linha,
          rotulo: bairro ? `${cidade} — ${bairro}` : cidade,
          entram,
          saem,
        });
      }
    });
    return lista.sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt-BR"));
  }, [edicoes, salvoPorLinha]);
  const temPendencia = pendencias.length > 0;

  // Conflitos (07/12): so avisam; o gestor decide.
  const conflitos = useMemo(
    () =>
      conflitosRoteiro(
        regrasCobrador,
        regrasSalvas,
        visitasFuturas,
        kmCidades,
        limiteKm,
        cobradorId,
        clientesPorLinha,
        minClientes2Dias,
      ),
    [
      regrasCobrador,
      regrasSalvas,
      visitasFuturas,
      kmCidades,
      limiteKm,
      cobradorId,
      clientesPorLinha,
      minClientes2Dias,
    ],
  );
  const conflitosPorCidade = useMemo(() => {
    const m = new Map<string, Conflito[]>();
    conflitos.forEach((c) =>
      c.cidades.forEach((cid) => {
        if (!m.has(cid)) m.set(cid, []);
        m.get(cid)!.push(c);
      }),
    );
    return m;
  }, [conflitos]);
  const diasComCidadeLonge = useMemo(() => {
    const m = new Map<number, string[]>();
    conflitos.forEach((c) => {
      if (c.tipo !== "cidades_longe" || c.dia == null) return;
      if (!m.has(c.dia)) m.set(c.dia, []);
      m.get(c.dia)!.push(c.texto);
    });
    return m;
  }, [conflitos]);
  /** Conflitos que tem a ver com o que vai ser salvo. */
  const conflitosDaMudanca = useMemo(() => {
    const cs = new Set(pendencias.map((x) => x.linha.split("|")[0]));
    return conflitos.filter(
      (c) =>
        c.cidades.some((x) => cs.has(x)) &&
        (c.tipo !== "agendadas_fora" || (c.novas ?? 0) > 0),
    );
  }, [conflitos, pendencias]);

  // Fechar/recarregar a pagina com alteracao pendente: o navegador avisa.
  useEffect(() => {
    if (!temPendencia) return;
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [temPendencia]);

  /** Poe dias de varias linhas no rascunho (linha -> dias finais). */
  const editar = (mudar: (atual: (linha: string) => Set<number>) => Map<string, Set<number>>) => {
    setEdicoes((ed) => {
      const atual = (linha: string) =>
        new Set(ed.get(linha) ?? salvoPorLinha.get(linha)?.keys() ?? []);
      const n = new Map(ed);
      mudar(atual).forEach((dias, linha) => n.set(linha, dias));
      return n;
    });
  };

  /** Dias por linha (cidade ou cidade|bairro). */
  const diasPorLinha = useMemo(() => {
    const m = new Map<string, Map<number, string>>(); // dia -> id
    regrasCobrador.forEach((r) => {
      const k = chave(r.city, r.neighborhood);
      if (!m.has(k)) m.set(k, new Map());
      m.get(k)!.set(Number(r.allowed_date), r.id);
    });
    return m;
  }, [regrasCobrador]);

  const ordenadas = useMemo(
    () =>
      [...carteira].sort((a, b) =>
        base === "vencido"
          ? b.vencido - a.vencido || b.clientes - a.clientes
          : b.clientes - a.clientes || b.vencido - a.vencido,
      ),
    [carteira, base],
  );
  const cidadesCarteira = useMemo(
    () => new Set(carteira.map((c) => c.cidade)),
    [carteira],
  );
  /** Cidades com dia cadastrado e nenhum cliente na carteira do cobrador. */
  const orfas = useMemo(() => {
    const s = new Set<string>();
    regrasCobrador.forEach((r) => {
      if (!cidadesCarteira.has(r.city)) s.add(r.city);
    });
    return [...s].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [regrasCobrador, cidadesCarteira]);

  // Cor fixa (07/12): ordem alfabetica de todas as cidades do cobrador, que
  // nao muda com filtro nem ordenacao.
  const corDe = useMemo(() => {
    const todas = [
      ...new Set([...carteira.map((c) => c.cidade), ...regrasSalvas.map((r) => r.city)]),
    ].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const m = new Map(todas.map((c, i) => [c, CORES[i % CORES.length]]));
    return (c: string) => m.get(c) ?? "#64748b";
  }, [carteira, regrasSalvas]);

  /** Cidade tem algum dia (dela ou de algum bairro)? */
  const temDia = useCallback(
    (cidade: string) =>
      regrasCobrador.some((r) => r.city === cidade),
    [regrasCobrador],
  );

  // Cidades por dia (para o rodape e o calendario).
  const cidadesNoDia = useMemo(() => {
    const m = new Map<number, Set<string>>();
    regrasCobrador.forEach((r) => {
      const d = Number(r.allowed_date);
      if (!m.has(d)) m.set(d, new Set());
      m.get(d)!.add(r.city);
    });
    return m;
  }, [regrasCobrador]);

  const ader = useMemo(
    () => aderencia(historico, regrasCobrador, cobradorId),
    [historico, regrasCobrador, cobradorId],
  );

  // Mes de referencia: dia da semana de cada dia e quantos dias tem.
  const [ano, mes] = mesRef.split("-").map(Number);
  const diasNoMes = new Date(ano, mes, 0).getDate();
  const diaSemana = (d: number) => new Date(ano, mes - 1, d).getDay();
  const mudarMes = (delta: number) => {
    const d = new Date(ano, mes - 1 + delta, 1);
    setMesRef(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  // ---------------- resumo ----------------
  const semDia = ordenadas.filter((c) => !temDia(c.cidade));

  // ---------------- filtros (so a grade; a sugestao usa todas) ----------------
  const baixaAderencia = (cidade: string) => {
    const a = ader.porCidade.get(cidade);
    return !!a && a.total >= 3 && pct(a.noDia, a.total) < 40;
  };
  const temBairroProprio = (cidade: string) =>
    regrasCobrador.some((r) => r.city === cidade && !!r.neighborhood);
  const passaFiltro: Record<Filtro, (c: LinhaCidade) => boolean> = {
    todas: () => true,
    sem_dia: (c) => !temDia(c.cidade),
    com_dia: (c) => temDia(c.cidade),
    fora_rota: (c) => baixaAderencia(c.cidade),
    bairro: (c) => temBairroProprio(c.cidade),
    sem_cliente: () => false,
  };
  const termo = semAcento(busca.trim());
  const casaBusca = (cidade: string, bairros: string[] = []) =>
    !termo ||
    semAcento(cidade).includes(termo) ||
    bairros.some((b) => semAcento(b).includes(termo));
  const visiveis = ordenadas.filter(
    (c) => passaFiltro[filtro](c) && casaBusca(c.cidade, c.bairros.map((b) => b.bairro)),
  );
  const orfasVisiveis =
    filtro === "todas" || filtro === "sem_cliente"
      ? orfas.filter((c) => casaBusca(c))
      : [];
  const contagemFiltro: Record<Filtro, number> = {
    todas: ordenadas.length,
    sem_dia: semDia.length,
    com_dia: ordenadas.length - semDia.length,
    fora_rota: ordenadas.filter((c) => baixaAderencia(c.cidade)).length,
    bairro: ordenadas.filter((c) => temBairroProprio(c.cidade)).length,
    sem_cliente: orfas.length,
  };
  // Busca num bairro abre a cidade para mostrar o bairro.
  const abertas = (cidade: string) =>
    expandidas.has(cidade) ||
    (!!termo &&
      !semAcento(cidade).includes(termo) &&
      (carteira.find((c) => c.cidade === cidade)?.bairros ?? []).some((b) =>
        semAcento(b.bairro).includes(termo),
      ));
  const comDia = ordenadas.length - semDia.length;
  const regrasOrfas = regrasCobrador.filter((r) => !cidadesCarteira.has(r.city));

  // ---------------- gravacao ----------------
  const depoisDeGravar = async () => {
    await carregarRegras();
    dataCache.invalidatePrefix("allowed-visit-dates");
    void fetchAllowedVisitDates();
  };

  const gravar = async (
    inserir: { city: string; neighborhood: string | null; allowed_date: number }[],
    apagarIds: string[],
  ): Promise<boolean> => {
    if (!cobradorId || (inserir.length === 0 && apagarIds.length === 0)) return true;
    setSalvando(true);
    setErro(null);
    let ok = true;
    try {
      if (apagarIds.length > 0) {
        const { error } = await supabase
          .from("allowed_visit_dates")
          .delete()
          .in("id", apagarIds);
        if (error) throw error;
      }
      if (inserir.length > 0) {
        const { error } = await supabase
          .from("allowed_visit_dates")
          .insert(inserir.map((r) => ({ ...r, collector_id: cobradorId })));
        if (error) throw error;
      }
    } catch (e) {
      const msg = (e as { message?: string } | null)?.message;
      setErro(msg || "Não foi possível salvar.");
      ok = false;
    } finally {
      await depoisDeGravar();
      setSalvando(false);
    }
    return ok;
  };

  /** Liga/desliga um conjunto de dias numa linha. */
  const aplicarNaLinha = (
    cidade: string,
    bairro: string | null,
    dias: Iterable<number>,
    valor: boolean,
  ) => {
    const linha = chave(cidade, bairro);
    const lista = [...dias];
    editar((atual) => {
      const s = atual(linha);
      for (const d of lista) {
        if (valor) s.add(d);
        else s.delete(d);
      }
      return new Map([[linha, s]]);
    });
    if (valor) {
      // Aviso na hora: cidade longe de outra que ja esta no mesmo dia.
      const avisos: string[] = [];
      lista.forEach((d) => {
        (cidadesNoDia.get(d) ?? new Set<string>()).forEach((o) => {
          const km = o !== cidade ? kmCidades(cidade, o) : null;
          if (km !== null && km > limiteKm)
            avisos.push(`dia ${d}: ${cidade} fica a ${Math.round(km)} km de ${o}`);
        });
      });
      if (avisos.length)
        setAvisoRapido(
          `${[...new Set(avisos)].slice(0, 3).join("; ")}${avisos.length > 3 ? "…" : ""}. Passa do limite de ${limiteKm} km no mesmo dia.`,
        );
    }
  };

  // Soltar o mouse em qualquer lugar grava o arraste.
  useEffect(() => {
    const soltar = () => {
      const a = arrastoRef.current;
      if (!a) return;
      setArrasto(null);
      if (a.proposta) {
        setSugestao((sg) => {
          if (!sg) return sg;
          const n = new Map(sg);
          const atual = new Set(n.get(a.cidade) ?? []);
          a.dias.forEach((d) => (a.valor ? atual.add(d) : atual.delete(d)));
          n.set(a.cidade, [...atual].sort((x, y) => x - y));
          return n;
        });
        return;
      }
      aplicarNaLinha(a.cidade, a.bairro, a.dias, a.valor);
    };
    window.addEventListener("mouseup", soltar);
    return () => window.removeEventListener("mouseup", soltar);
  });

  const iniciarArrasto = (cidade: string, bairro: string | null, dia: number) => {
    if (salvando) return;
    if (sugestao) {
      // Na proposta so se ajusta cidade inteira; bairro depois de salvar.
      if (bairro || !sugestao.has(cidade)) return;
      // Cidade marcada "nao mexer": ao ajustar, passa a usar a proposta,
      // partindo dos dias de hoje.
      if (mantidas.has(cidade)) {
        setMantidas((s) => {
          const n = new Set(s);
          n.delete(cidade);
          return n;
        });
        setSugestao((sg) => {
          if (!sg) return sg;
          const n = new Map(sg);
          n.set(
            cidade,
            [...(diasPorLinha.get(chave(cidade, null))?.keys() ?? [])].sort((a, b) => a - b),
          );
          return n;
        });
        return;
      }
      const ligadoProp = sugestao.get(cidade)?.includes(dia) ?? false;
      setArrasto({
        linha: chave(cidade, null),
        cidade,
        bairro: null,
        valor: !ligadoProp,
        dias: new Set([dia]),
        proposta: true,
      });
      return;
    }
    const ligado = diasPorLinha.get(chave(cidade, bairro))?.has(dia) ?? false;
    setArrasto({
      linha: chave(cidade, bairro),
      cidade,
      bairro,
      valor: !ligado,
      dias: new Set([dia]),
      proposta: false,
    });
  };
  const passarArrasto = (linha: string, dia: number) => {
    setArrasto((a) =>
      a && a.linha === linha && !a.dias.has(dia)
        ? { ...a, dias: new Set(a.dias).add(dia) }
        : a,
    );
  };

  const limparLinha = (cidade: string, bairro: string | null) => {
    editar(() => new Map([[chave(cidade, bairro), new Set<number>()]]));
  };
  const escolherCobrador = (id: string) => {
    setCobradorId(id);
    setEdicoes(new Map());
    setSugestao(null);
    setMantidas(new Set());
    setDiasFixos(new Map());
    setExpandidas(new Set());
    setDiaFoco(null);
  };

  const salvarAlteracoes = async () => {
    const inserir: { city: string; neighborhood: string | null; allowed_date: number }[] = [];
    const apagar: string[] = [];
    pendencias.forEach((x) => {
      const [city, bairro] = x.linha.split("|");
      const salvo = salvoPorLinha.get(x.linha);
      x.entram.forEach((d) =>
        inserir.push({ city, neighborhood: bairro || null, allowed_date: d }),
      );
      x.saem.forEach((d) => {
        const id = salvo?.get(d);
        if (id) apagar.push(id);
      });
    });
    const ok = await gravar(inserir, apagar);
    if (ok) {
      setEdicoes(new Map());
      setRevisarSalvar(false);
    }
  };

  // Trocou o mes com "nao trabalha no fim de semana": refaz a proposta.
  const mesAnterior = useRef(mesRef);
  useEffect(() => {
    if (mesAnterior.current === mesRef) return;
    mesAnterior.current = mesRef;
    if (sugestao && semFimDeSemana) gerarSugestao();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mesRef]);

  /** Reparte os bairros entre os dias que a cidade ja tem (rascunho). */
  const dividirBairrosDaCidade = (c: LinhaCidade) => {
    const dias = [...(diasPorLinha.get(chave(c.cidade, null))?.keys() ?? [])];
    const divisao = dividirPorBairros(dias, c.bairros, historico, c.cidade, minClientes2Dias);
    if (divisao.size === 0) return;
    editar(() => {
      const m = new Map<string, Set<number>>();
      regrasCobrador
        .filter((r) => r.city === c.cidade && r.neighborhood)
        .forEach((r) => m.set(chave(c.cidade, r.neighborhood), new Set()));
      divisao.forEach((ds, b) => m.set(chave(c.cidade, b), new Set(ds)));
      return m;
    });
  };

  /** Tira os dias da cidade inteira e de todos os bairros dela. */
  const limparCidadeToda = (cidade: string) => {
    const linhas = new Set(
      regrasCobrador.filter((r) => r.city === cidade).map((r) => chave(r.city, r.neighborhood)),
    );
    editar(() => new Map([...linhas].map((l) => [l, new Set<number>()])));
  };


  const aplicarSugestao = async () => {
    if (!sugestao) return;
    const proposta = sugestao;
    const ficam = mantidas;
    const dividir = dividirBairros;
    const porBairro = sugestaoBairros;
    editar(() => {
      const m = new Map<string, Set<number>>();
      proposta.forEach((dias, cidade) => {
        if (ficam.has(cidade)) return;
        m.set(chave(cidade, null), new Set(dias));
        // Dividindo por bairro, a proposta decide todos os bairros da cidade:
        // o dia separado antigo que nao estiver nela sai.
        if (dividir)
          regrasCobrador
            .filter((r) => r.city === cidade && r.neighborhood)
            .forEach((r) => m.set(chave(cidade, r.neighborhood), new Set()));
      });
      porBairro.forEach((dias, linha) => m.set(linha, new Set(dias)));
      return m;
    });
    setConfirmar(null);
    setSugestao(null);
    setMantidas(new Set());
    setDiasFixos(new Map());
  };

  /** O que muda em cada cidade com a proposta (so cidade inteira). */
  const mudancas = useMemo(() => {
    const m = new Map<string, { antes: number[]; depois: number[]; entram: number[]; saem: number[] }>();
    sugestao?.forEach((depois, cidade) => {
      const antes = [...(diasPorLinha.get(chave(cidade, null))?.keys() ?? [])].sort((a, b) => a - b);
      m.set(cidade, {
        antes,
        depois,
        entram: depois.filter((d) => !antes.includes(d)),
        saem: antes.filter((d) => !depois.includes(d)),
      });
    });
    return m;
  }, [sugestao, diasPorLinha]);
  /** Proposta por bairro (linha cidade|bairro -> dias), derivada dos dias
   * propostos da cidade. Cidade "nao mexer" fica fora. */
  const sugestaoBairros = useMemo(() => {
    const m = new Map<string, number[]>();
    if (!sugestao || !dividirBairros) return m;
    carteira.forEach((c) => {
      const dias = sugestao.get(c.cidade);
      if (!dias || mantidas.has(c.cidade)) return;
      dividirPorBairros(dias, c.bairros, historico, c.cidade, minClientes2Dias).forEach(
        (ds, bairro) => m.set(chave(c.cidade, bairro), ds),
      );
    });
    return m;
  }, [sugestao, dividirBairros, carteira, mantidas, historico, minClientes2Dias]);
  /** A proposta decide os bairros desta cidade? */
  const propostaNosBairros = (cidade: string) =>
    !!sugestao && dividirBairros && sugestao.has(cidade) && !mantidas.has(cidade);
  const bairrosDivididos = (cidade: string) =>
    [...sugestaoBairros.keys()].filter((k) => k.startsWith(`${cidade}|`)).length;
  /** Bairros cujo dia muda com a proposta. */
  const bairrosMudam = useMemo(() => {
    if (!sugestao || !dividirBairros) return { bairros: 0, cidades: 0 };
    const linhas = new Set<string>(sugestaoBairros.keys());
    regrasCobrador.forEach((r) => {
      if (r.neighborhood && propostaNosBairros(r.city)) linhas.add(chave(r.city, r.neighborhood));
    });
    let bairros = 0;
    const cidades = new Set<string>();
    linhas.forEach((l) => {
      const novo = sugestaoBairros.get(l) ?? [];
      const atual = [...(diasPorLinha.get(l)?.keys() ?? [])].sort((a, b) => a - b);
      if (novo.join(",") !== atual.join(",")) {
        bairros += 1;
        cidades.add(l.split("|")[0]);
      }
    });
    return { bairros, cidades: cidades.size };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sugestao, dividirBairros, sugestaoBairros, regrasCobrador, diasPorLinha, mantidas]);

  const resumoMudancas = useMemo(() => {
    let ganham = 0;
    let mudam = 0;
    let iguais = 0;
    mudancas.forEach((x, cidade) => {
      if (mantidas.has(cidade)) return;
      if (x.antes.length === 0) ganham += 1;
      else if (x.entram.length || x.saem.length) mudam += 1;
      else iguais += 1;
    });
    return { ganham, mudam, iguais, mantidas: mantidas.size };
  }, [mudancas, mantidas]);

  const fimDeSemanaDoMes = useMemo(
    () =>
      Array.from({ length: 28 }, (_, k) => k + 1).filter((d) => {
        const w = diaSemana(d);
        return w === 0 || w === 6;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ano, mes],
  );
  const diasUteisPossiveis = 28 - fimDeSemanaDoMes.length;

  const gerarSugestao = (
    b: Base = base,
    dt = diasTrabalho,
    mx = maxPorDia,
    fds = semFimDeSemana,
    fx = diasFixos,
    mc = minClientes2Dias,
  ) => {
    const novasEncaixadas = new Map<string, { dia: number; cidade: string; km: number }>();
    setSugestao(
      sugerirRoteiro(
        ordenadas.map((c) => ({
          cidade: c.cidade,
          peso: b === "vencido" ? c.vencido : c.clientes,
          clientes: c.clientes,
        })),
        historico,
        {
          diasTrabalho: dt,
          maxCidadesPorDia: mx,
          diasFora: fds ? fimDeSemanaDoMes : [],
          diasPorCidade: Object.fromEntries(fx),
          diasAgendados,
          longe,
          minClientes2Dias: mc,
          km: kmCidades,
          limiteKm,
          toleranciaKm,
          encaixadas: novasEncaixadas,
        },
      ),
    );
    setEncaixadas(novasEncaixadas);
  };
  // Trocou limite/tolerancia com a proposta aberta: refaz a proposta.
  const kmAnterior = useRef(`${limiteKm}|${toleranciaKm}`);
  useEffect(() => {
    const k = `${limiteKm}|${toleranciaKm}`;
    if (kmAnterior.current === k) return;
    kmAnterior.current = k;
    if (sugestao) gerarSugestao();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limiteKm, toleranciaKm]);


  // ---------------- celula ----------------
  const celula = (
    cidade: string,
    bairro: string | null,
    dia: number,
    herdado: boolean, // bairro sem regra propria: mostra os dias da cidade
  ) => {
    const linha = chave(cidade, bairro);
    const cor = corDe(cidade);
    const ligadoBanco = diasPorLinha.get(linha)?.has(dia) ?? false;
    const pintando = arrasto?.linha === linha && arrasto.dias.has(dia);
    const ligado = pintando ? arrasto!.valor : ligadoBanco;
    const salvoDia = salvoPorLinha.get(linha)?.has(dia) ?? false;
    const bairroNaProposta = !!bairro && propostaNosBairros(cidade);
    const sug = bairroNaProposta
      ? sugestaoBairros.get(linha)
      : !bairro && !mantidas.has(cidade)
        ? sugestao?.get(cidade)
        : undefined;
    // Bairro sem dia proprio na proposta: segue os dias propostos da cidade.
    const segueCidadeProposta =
      bairroNaProposta && !sug && (sugestao?.get(cidade)?.includes(dia) ?? false);
    const sugerido =
      sug && pintando && arrasto!.proposta ? arrasto!.valor : (sug?.includes(dia) ?? false);
    const herdadoLigado =
      herdado && (diasPorLinha.get(chave(cidade, null))?.has(dia) ?? false);
    const foraDoMes = dia > diasNoMes;
    const domingo = !foraDoMes && diaSemana(dia) === 0;
    const colunaFoco = diaFoco === dia;

    // Quadradinho preenchido (07/12, pedido do usuario no lugar das bolinhas).
    // fundo = cor da cidade; tom claro = segue a cidade; aro = mudanca.
    const ARO_NOVO = "shadow-[inset_0_0_0_2px_#4ade80]";
    const ARO_RASCUNHO = "shadow-[inset_0_0_0_2px_#f59e0b]";
    let fundo: string | undefined;
    let classe = "";
    let icone: React.ReactNode = null;
    const sai = (cls: string, x: string) => {
      classe = cls;
      icone = <X className={`h-3 w-3 ${x}`} />;
    };
    if (sug) {
      if (sugerido) {
        fundo = cor;
        if (!ligadoBanco) {
          classe = ARO_NOVO;
          icone = <span className="text-xs font-black leading-none text-white">+</span>;
        }
      } else if (ligadoBanco) sai("bg-red-50 dark:bg-red-900/30", "text-red-500");
    } else if (bairroNaProposta) {
      if (ligadoBanco) sai("bg-red-50 dark:bg-red-900/30", "text-red-500");
      else if (segueCidadeProposta) fundo = `${cor}2e`;
    } else if (ligado && !salvoDia) {
      // Marcado no rascunho, ainda nao salvo.
      fundo = cor;
      classe = ARO_RASCUNHO;
    } else if (!ligado && salvoDia) {
      // Tirado no rascunho, ainda nao salvo.
      sai(`bg-amber-50 dark:bg-amber-900/30 ${ARO_RASCUNHO}`, "text-amber-600");
    } else if (ligado) {
      fundo = cor;
    } else if (herdadoLigado) {
      fundo = `${cor}2e`;
    }
    const conteudo = (
      <span className="flex h-8 items-center justify-center">
        <span
          className={`flex h-5 w-5 items-center justify-center rounded-[4px] transition-[filter] group-hover:brightness-110 ${classe}`}
          style={fundo ? { background: fundo } : undefined}
        >
          {icone}
        </span>
      </span>
    );

    const dica = bairroNaProposta
      ? sug
        ? `${bairro}: dia ${sug.join(", ")} pela proposta. Para mudar, use a proposta e ajuste antes de salvar.`
        : `${bairro}: segue os dias da cidade.`
      : sugestao && bairro
      ? "Esta cidade não está na proposta. Ajuste o bairro depois de usar a proposta."
      : sugestao && !bairro && mantidas.has(cidade)
        ? `${cidade}: sem mexer. Clique para ajustar os dias pela proposta.`
        : sug
      ? sugerido
        ? ligadoBanco
          ? `Dia ${dia}: continua. Clique para tirar da proposta.`
          : `Dia ${dia}: dia novo. Clique para tirar da proposta.`
        : ligadoBanco
          ? `Dia ${dia}: sai. Clique para manter.`
          : `Dia ${dia}: clique para pôr na proposta.`
      : `${bairro ? `${cidade} — ${bairro}` : cidade} · dia ${dia}${
          foraDoMes ? ` (não existe em ${MESES[mes - 1]})` : domingo ? " (domingo)" : ""
        }${ligado && !salvoDia ? " — marcado agora (não salvo). Clique para tirar." : !ligado && salvoDia ? " — tirado agora (não salvo). Clique para voltar." : ligado ? " — dia de visita. Clique para tirar." : herdadoLigado ? " — mesmo dia da cidade. Clique para dar um dia separado ao bairro." : " — clique ou arraste para marcar."}`;

    const bairrosDoDia =
      !bairro && sugerido && propostaNosBairros(cidade)
        ? [...sugestaoBairros.entries()]
            .filter(([k, ds]) => k.startsWith(`${cidade}|`) && ds.includes(dia))
            .map(([k]) => k.slice(cidade.length + 1))
        : [];
    const dicaFinal = bairrosDoDia.length
      ? `${dica}
Bairros neste dia: ${bairrosDoDia.join(", ")}`
      : dica;

    return (
      <td
        key={dia}
        title={dicaFinal}
        onMouseDown={(e) => {
          e.preventDefault();
          iniciarArrasto(cidade, bairro, dia);
        }}
        onMouseEnter={() => passarArrasto(linha, dia)}
        className={`group h-8 w-7 min-w-[1.75rem] select-none p-0 text-center align-middle ${
          sugestao && bairro ? "cursor-not-allowed" : "cursor-pointer"
        } ${
          foraDoMes
            ? "bg-[repeating-linear-gradient(135deg,transparent,transparent_3px,rgba(148,163,184,0.15)_3px,rgba(148,163,184,0.15)_5px)]"
            : domingo
              ? "bg-rose-50/60 dark:bg-rose-900/10"
              : ""
        } ${colunaFoco ? "bg-blue-50 dark:bg-blue-900/20" : ""} ${
          !(sugestao && bairro) && !ligado ? "hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary" : ""
        }`}
      >
        {conteudo}
      </td>
    );
  };

  // ---------------- render ----------------
  const cobradorNome = nomeCobrador(cobradorId);
  const visitasNoDia = ader.geral;
  const aderGeral = pct(visitasNoDia.noDia, visitasNoDia.total);

  if (carregando) {
    return (
      <div className="flex items-center justify-center py-16 text-sm text-gray-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Carregando as datas…
      </div>
    );
  }

  const linhaCidade = (c: LinhaCidade) => {
    const aberta = abertas(c.cidade);
    const a = ader.porCidade.get(c.cidade);
    const p = a ? pct(a.noDia, a.total) : null;
    const sem = !temDia(c.cidade);
    const qtd = diasPorLinha.get(chave(c.cidade, null))?.size ?? 0;
    const destaque = foco === c.cidade;
    return (
      <React.Fragment key={c.cidade}>
        <tr
          onMouseEnter={() => setFoco(c.cidade)}
          onMouseLeave={() => setFoco(null)}
          className={`border-t border-gray-100 dark:border-dark-border/50 ${
            destaque ? "bg-gray-50/80 dark:bg-dark-bg-tertiary/40" : ""
          }`}
        >
          <td className="sticky left-0 z-10 bg-white dark:bg-dark-bg-secondary py-1 pr-2">
            <div className="flex items-center gap-1.5 min-w-[12rem] max-w-[15rem]">
              <button
                type="button"
                onClick={() =>
                  setExpandidas((s) => {
                    const n = new Set(s);
                    if (n.has(c.cidade)) n.delete(c.cidade);
                    else n.add(c.cidade);
                    return n;
                  })
                }
                disabled={c.bairros.length === 0}
                title={c.bairros.length ? "Ver bairros" : "Sem bairro informado"}
                className="rounded p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-20"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${aberta ? "" : "-rotate-90"}`} />
              </button>
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: corDe(c.cidade) }} />
              <span className="truncate text-sm font-semibold text-gray-800 dark:text-dark-text" title={c.cidade}>
                {c.cidade}
              </span>
              {sugestao && !mantidas.has(c.cidade) && encaixadas.has(c.cidade) && (
                <span
                  title={`Encaixada pela tolerância: dia ${encaixadas.get(c.cidade)!.dia}, junto com ${encaixadas.get(c.cidade)!.cidade}, a ${Math.round(encaixadas.get(c.cidade)!.km)} km (limite ${limiteKm} km).`}
                  className="flex-shrink-0 cursor-help rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
                >
                  +{Math.round(encaixadas.get(c.cidade)!.km - limiteKm)} km
                </span>
              )}
              {!mantidas.has(c.cidade) && motivoForaDaRota.has(c.cidade) ? (
                <span
                  title={motivoForaDaRota.get(c.cidade)}
                  className="flex-shrink-0 cursor-help rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-900/30 dark:text-red-300"
                >
                  longe da rota
                </span>
              ) : (
                sem && (
                  <span className="flex-shrink-0 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-900/30 dark:text-red-300">
                    sem dia
                  </span>
                )
              )}
              {!sugestao && (conflitosPorCidade.get(c.cidade)?.length ?? 0) > 0 && (
                <span
                  className="flex-shrink-0 text-amber-500"
                  title={conflitosPorCidade.get(c.cidade)!.map((x) => x.texto).join("\n")}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
              )}
              {c.bairros.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setExpandidas((s) => {
                      const n = new Set(s);
                      if (n.has(c.cidade)) n.delete(c.cidade);
                      else n.add(c.cidade);
                      return n;
                    })
                  }
                  title={
                    propostaNosBairros(c.cidade) && bairrosDivididos(c.cidade) > 0
                      ? `A proposta dá dia próprio a ${bairrosDivididos(c.cidade)} de ${c.bairros.length} bairros. Clique para ver.`
                      : "Ver os bairros e dar dia separado a um bairro"
                  }
                  className={`flex-shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                    propostaNosBairros(c.cidade) && bairrosDivididos(c.cidade) > 0
                      ? "border-violet-300 bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300"
                      : aberta
                      ? "border-indigo-300 bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300"
                      : "border-gray-200 text-gray-500 hover:border-indigo-300 hover:text-indigo-700 dark:border-dark-border"
                  }`}
                >
                  {propostaNosBairros(c.cidade) && bairrosDivididos(c.cidade) > 0
                    ? `${bairrosDivididos(c.cidade)} bairros`
                    : `${c.bairros.length} ${c.bairros.length === 1 ? "bairro" : "bairros"}${temBairroProprio(c.cidade) ? " •" : ""}`}
                </button>
              )}
            </div>
          </td>
          {DIAS.map((d) => celula(c.cidade, null, d, false))}
          <td className="whitespace-nowrap pl-3 text-right text-xs text-gray-600 dark:text-dark-text-secondary">
            <div className="font-semibold text-gray-800 dark:text-dark-text">{c.clientes} cli.</div>
            <div>{brl(c.vencido)}</div>
          </td>
          <td className="whitespace-nowrap pl-3 text-xs">
            {sugestao ? (
              (() => {
                const x = mudancas.get(c.cidade);
                const manter = mantidas.has(c.cidade);
                const igual = !!x && x.entram.length === 0 && x.saem.length === 0;
                const qtd = sugestao.get(c.cidade)?.length ?? 0;
                // Mais de 30 clientes: nunca menos de 2 dias (regra do gestor).
                const minimo = c.clientes > minClientes2Dias ? 2 : 1;
                const fixo = diasFixos.has(c.cidade);
                const mudarQtd = (delta: number) => {
                  const v = Math.max(minimo, Math.min(10, qtd + delta));
                  if (v === qtd) return;
                  const fx = new Map(diasFixos).set(c.cidade, v);
                  setDiasFixos(fx);
                  gerarSugestao(base, diasTrabalho, maxPorDia, semFimDeSemana, fx);
                };
                return (
                  <div className="flex items-center gap-1.5">
                    {!manter && (
                      <span
                        className={`inline-flex items-center rounded-md border text-[10px] font-bold ${
                          fixo
                            ? "border-violet-300 bg-violet-50 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300"
                            : "border-gray-200 text-gray-600 dark:border-dark-border dark:text-dark-text"
                        }`}
                        title={
                          fixo
                            ? `Você escolheu ${qtd} ${qtd === 1 ? "dia" : "dias"} para ${c.cidade}. A proposta refaz as outras cidades em volta.`
                            : "Mais ou menos dias para esta cidade: a proposta refaz o mês respeitando isso."
                        }
                      >
                        <button
                          type="button"
                          onClick={() => mudarQtd(-1)}
                          disabled={qtd <= minimo}
                          className="px-1 py-0.5 hover:text-violet-700 disabled:opacity-30"
                          aria-label={`Menos dias em ${c.cidade}`}
                        >
                          −
                        </button>
                        <span className="min-w-[2.6rem] text-center">
                          {qtd} {qtd === 1 ? "dia" : "dias"}
                        </span>
                        <button
                          type="button"
                          onClick={() => mudarQtd(1)}
                          disabled={qtd >= 10}
                          className="px-1 py-0.5 hover:text-violet-700 disabled:opacity-30"
                          aria-label={`Mais dias em ${c.cidade}`}
                        >
                          +
                        </button>
                      </span>
                    )}
                    {manter ? (
                      <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-500 dark:bg-dark-bg-tertiary">
                        como está
                      </span>
                    ) : !x || igual ? (
                      <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-500 dark:bg-dark-bg-tertiary">
                        igual
                      </span>
                    ) : (
                      <span
                        className="whitespace-nowrap text-[10px] font-bold"
                        title={`Antes: ${x.antes.join(", ") || "nenhum"} → Depois: ${x.depois.join(", ")}`}
                      >
                        {x.entram.length > 0 && <span className="text-green-600">+{x.entram.length}</span>}
                        {x.entram.length > 0 && x.saem.length > 0 && " "}
                        {x.saem.length > 0 && <span className="text-red-500">−{x.saem.length}</span>}
                      </span>
                    )}
                    {!igual && x && (
                      <button
                        type="button"
                        onClick={() =>
                          setMantidas((s) => {
                            const n = new Set(s);
                            if (n.has(c.cidade)) n.delete(c.cidade);
                            else n.add(c.cidade);
                            return n;
                          })
                        }
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                          manter
                            ? "border-violet-300 bg-violet-50 text-violet-700"
                            : "border-gray-200 text-gray-500 hover:border-gray-300"
                        }`}
                        title={manter ? "Usar a proposta nesta cidade" : "Não mexer nesta cidade"}
                      >
                        {manter ? "usar proposta" : "não mexer"}
                      </button>
                    )}
                  </div>
                );
              })()
            ) : p === null ? (
              <span className="text-gray-300">—</span>
            ) : (
              <div className="w-16" title={`${a!.noDia} de ${a!.total} visitas no dia programado (${HISTORICO_DIAS} dias)`}>
                <div className={`font-bold ${corAderencia(p)}`}>{p}%</div>
                <div className="h-1 rounded-full bg-gray-100 dark:bg-dark-border">
                  <div className={`h-1 rounded-full ${barraAderencia(p)}`} style={{ width: `${p}%` }} />
                </div>
              </div>
            )}
          </td>
          <td className="pl-2 text-right">
            {qtd > 0 && !sugestao && (
              <button
                type="button"
                onClick={() => limparLinha(c.cidade, null)}
                title="Tirar todos os dias desta cidade"
                className="rounded p-1 text-gray-300 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-dark-bg-tertiary"
              >
                <Eraser className="h-3.5 w-3.5" />
              </button>
            )}
          </td>
        </tr>
        {aberta && !sugestao && (() => {
          const diasCidade = [...(diasPorLinha.get(chave(c.cidade, null))?.keys() ?? [])].sort((a, b) => a - b);
          const podeDividir = diasCidade.length >= 2 && c.bairros.filter((b) => b.clientes > 0).length >= 2;
          return (
            <tr className="bg-indigo-50/40 dark:bg-indigo-900/10">
              <td colSpan={DIAS.length + 4} className="py-1 pl-8 text-xs">
                {podeDividir ? (
                  <button
                    type="button"
                    onClick={() => dividirBairrosDaCidade(c)}
                    disabled={salvando}
                    title="Cada bairro vai para um dos dias da cidade, com número parecido de clientes por dia. Bairros que ele costuma visitar juntos ficam no mesmo dia. Fica no rascunho até salvar."
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-800 dark:bg-dark-bg dark:text-indigo-300"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Dividir os bairros nos dias da cidade ({diasCidade.join(", ")})
                  </button>
                ) : (
                  <span className="text-gray-400">
                    {diasCidade.length === 1
                      ? `${c.cidade} tem só o dia ${diasCidade[0]}. Clique em mais um dia na linha da cidade, acima, para poder dividir os bairros.`
                      : `${c.cidade} ainda não tem dia. Marque 2 dias ou mais na linha da cidade, acima, para poder dividir os bairros.`}
                  </span>
                )}
              </td>
            </tr>
          );
        })()}
        {aberta &&
          c.bairros
            .filter(
              (b) =>
                !termo ||
                semAcento(c.cidade).includes(termo) ||
                semAcento(b.bairro).includes(termo),
            )
            .map((b) => {
            const proprio = propostaNosBairros(c.cidade)
              ? sugestaoBairros.has(chave(c.cidade, b.bairro))
              : (diasPorLinha.get(chave(c.cidade, b.bairro))?.size ?? 0) > 0;
            return (
              <tr key={chave(c.cidade, b.bairro)} className="bg-gray-50/50 dark:bg-dark-bg/40">
                <td className="sticky left-0 z-10 bg-gray-50 dark:bg-dark-bg py-0.5 pr-2">
                  <div className="flex items-center gap-1.5 pl-6 min-w-[12rem] max-w-[15rem]">
                    <MapPin className="h-3 w-3 flex-shrink-0 text-gray-400" />
                    <span className="truncate text-xs text-gray-700 dark:text-dark-text" title={b.bairro}>
                      {b.bairro}
                    </span>
                    <span
                      className={`flex-shrink-0 rounded-full px-1.5 text-[10px] font-semibold ${
                        proprio
                          ? "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                          : "text-gray-400"
                      }`}
                    >
                      {proprio ? "dia separado" : "mesmo dia da cidade"}
                    </span>
                  </div>
                </td>
                {DIAS.map((d) => celula(c.cidade, b.bairro, d, !proprio))}
                <td className="whitespace-nowrap pl-3 text-right text-[11px] text-gray-500">
                  {b.clientes} cli. · {brl(b.vencido)}
                </td>
                <td />
                <td className="pl-2 text-right">
                  {proprio && !sugestao && (
                    <button
                      type="button"
                      onClick={() => limparLinha(c.cidade, b.bairro)}
                      title="Voltar a usar os dias da cidade"
                      className="rounded p-1 text-gray-300 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-dark-bg-tertiary"
                    >
                      <Eraser className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
      </React.Fragment>
    );
  };

  const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay();
  const hoje = todayLocalStr();

  return (
    <div className="space-y-5">
      {/* Cabecalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="shrink-0 rounded-xl bg-blue-50 p-2.5 dark:bg-blue-900/20">
            <CalendarClock className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h3 className="text-lg font-bold leading-none tracking-tight text-gray-900 dark:text-dark-text">
              Datas Programadas
            </h3>
            <p className="mt-1 text-[11px] font-medium text-gray-400 dark:text-dark-text-secondary">
              Em que dia do mês o cobrador externo visita cada cidade
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {salvando && (
            <span className="inline-flex items-center gap-1 text-xs text-gray-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Salvando…
            </span>
          )}
          <button
            onClick={() =>
              exportarDatasProgramadasExcel(regrasCobrador, nomeCobrador, cobradorNome)
            }
            disabled={regrasCobrador.length === 0}
            className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50 dark:border-dark-border dark:bg-dark-bg-secondary dark:text-dark-text"
            title={`Exportar as datas de ${cobradorNome}`}
          >
            <Download className="h-4 w-4" /> Excel
          </button>
        </div>
      </div>

      {/* Cobradores */}
      {cobradores.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 py-8 text-center text-sm text-gray-500">
          Nenhum cobrador externo ativo.
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {cobradores.map((u) => {
            const ativo = u.id === cobradorId;
            return (
              <button
                key={u.id}
                onClick={() => {
                  if (u.id === cobradorId) return;
                  if (temPendencia) setTrocarPara(u.id);
                  else escolherCobrador(u.id);
                }}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold transition-all ${
                  ativo
                    ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                    : "border-gray-200 bg-white text-gray-700 hover:border-blue-300 dark:border-dark-border dark:bg-dark-bg-secondary dark:text-dark-text"
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                    ativo ? "bg-white/20" : "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300"
                  }`}
                >
                  {u.name.charAt(0).toUpperCase()}
                </span>
                {u.name}
              </button>
            );
          })}
        </div>
      )}

      {erro && (
        <div className="flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/30 dark:bg-red-900/20 dark:text-red-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{erro}</span>
          <button onClick={() => setErro(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {cobradorId && (
        <>
          {/* Resumo: um card com as 3 leituras */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-gray-200 bg-white p-4 dark:border-dark-border dark:bg-dark-bg-secondary md:grid-cols-3">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                Cidades com dia de visita
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                <span className="text-2xl font-bold text-gray-900 dark:text-dark-text">{comDia}</span>
                <span className="text-sm text-gray-500">de {ordenadas.length}</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-gray-100 dark:bg-dark-border">
                <div
                  className="h-1.5 rounded-full bg-blue-500"
                  style={{ width: `${pct(comDia, ordenadas.length)}%` }}
                />
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                Cidades sem dia de visita
              </div>
              {semDia.length === 0 ? (
                <div className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-green-600">
                  <Check className="h-4 w-4" /> Todas as cidades têm dia
                </div>
              ) : (
                <>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="text-2xl font-bold text-red-600">{semDia.length}</span>
                    <span className="text-sm text-gray-500">
                      {semDia.length === 1 ? "cidade" : "cidades"} ·{" "}
                      {semDia.reduce((s, c) => s + c.clientes, 0)} clientes ·{" "}
                      {brl(semDia.reduce((s, c) => s + c.vencido, 0))}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-xs text-gray-500" title={semDia.map((c) => c.cidade).join(", ")}>
                    {semDia.slice(0, 4).map((c) => c.cidade).join(", ")}
                    {semDia.length > 4 ? "…" : ""}
                  </div>
                </>
              )}
            </div>
            <div>
              <div className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                Visitas no dia certo
                <InfoDica>
                  Das visitas feitas (realizada ou não encontrado) nos últimos{" "}
                  {HISTORICO_DIAS} dias em cidades com dia programado, quantas
                  caíram num dia de visita da cidade. Baixo = os dias
                  cadastrados não batem com o que ele faz; ajuste antes de
                  ligar a trava.
                </InfoDica>
              </div>
              {visitasNoDia.total === 0 ? (
                <div className="mt-1 text-sm text-gray-400">Sem visitas para comparar</div>
              ) : (
                <>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className={`text-2xl font-bold ${corAderencia(aderGeral)}`}>{aderGeral}%</span>
                    <span className="text-sm text-gray-500">
                      {visitasNoDia.noDia} de {visitasNoDia.total} visitas
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-gray-100 dark:bg-dark-border">
                    <div className={`h-1.5 rounded-full ${barraAderencia(aderGeral)}`} style={{ width: `${aderGeral}%` }} />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Barra de ferramentas / proposta automatica */}
          {sugestao ? (
            <div className="space-y-4 rounded-2xl border-2 border-violet-300 bg-violet-50/60 p-4 dark:border-violet-700 dark:bg-violet-900/10">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-base font-bold text-violet-900 dark:text-violet-200">
                    <Sparkles className="h-5 w-5" /> Proposta de dias para {cobradorNome}
                  </div>
                  <p className="mt-0.5 text-xs text-violet-800/80 dark:text-violet-300/80">
                    Nada é salvo aqui. Responda as perguntas, ajuste cidade por
                    cidade na grade (clique nos dias ou use “não mexer”) e clique
                    em “Usar estes dias”. Depois confira e salve.
                  </p>
                </div>
                <div className="flex items-center gap-3 rounded-xl bg-white px-3 py-2 text-xs dark:bg-dark-bg">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-sm bg-violet-500 text-xs font-black text-white shadow-[inset_0_0_0_2px_#4ade80]">+</span>
                    dia novo
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-5 w-5 rounded-sm bg-violet-500" /> continua
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-sm bg-red-50">
                      <X className="h-3 w-3 text-red-500" />
                    </span>
                    sai
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
                <div className="rounded-xl bg-white p-3 dark:bg-dark-bg">
                  <div className="mb-2 text-xs font-bold text-gray-700 dark:text-dark-text">
                    1. Quem ganha mais dias?
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {(["vencido", "clientes"] as Base[]).map((b) => (
                      <button
                        key={b}
                        onClick={() => {
                          setBase(b);
                          gerarSugestao(b);
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-left text-xs font-semibold ${
                          base === b
                            ? "border-violet-600 bg-violet-600 text-white"
                            : "border-gray-200 text-gray-600 hover:border-violet-300 dark:border-dark-border dark:text-dark-text"
                        }`}
                      >
                        {b === "vencido" ? "Cidade com mais dinheiro vencido" : "Cidade com mais clientes"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rounded-xl bg-white p-3 dark:bg-dark-bg">
                  <div className="mb-2 text-xs font-bold text-gray-700 dark:text-dark-text">
                    2. Quantos dias por mês ele sai para cobrar?
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        const v = Math.max(8, diasTrabalho - 1);
                        setDiasTrabalho(v);
                        gerarSugestao(base, v);
                      }}
                      className="h-8 w-8 rounded-lg border border-gray-200 text-lg font-bold text-gray-600 dark:border-dark-border"
                      aria-label="Menos dias"
                    >
                      −
                    </button>
                    <span className="min-w-[4.5rem] text-center text-lg font-bold text-gray-900 dark:text-dark-text">
                      {semFimDeSemana ? Math.min(diasTrabalho, diasUteisPossiveis) : diasTrabalho} dias
                    </span>
                    <button
                      onClick={() => {
                        const v = Math.min(28, diasTrabalho + 1);
                        setDiasTrabalho(v);
                        gerarSugestao(base, v);
                      }}
                      className="h-8 w-8 rounded-lg border border-gray-200 text-lg font-bold text-gray-600 dark:border-dark-border"
                      aria-label="Mais dias"
                    >
                      +
                    </button>
                  </div>
                  <label className="mt-2 flex cursor-pointer items-start gap-2 text-xs text-gray-700 dark:text-dark-text">
                    <MarcaSelecao
                      marcado={semFimDeSemana}
                      onChange={() => {
                        const v = !semFimDeSemana;
                        setSemFimDeSemana(v);
                        gerarSugestao(base, diasTrabalho, maxPorDia, v);
                      }}
                    />
                    <span>
                      <span className="font-semibold">Não trabalha no fim de semana</span>
                      <span className="block text-[11px] text-gray-500">
                        Sem sábado e domingo de {MESES[mes - 1]}. O dia da semana muda a cada mês: troque o mês na grade para montar outro.
                      </span>
                    </span>
                  </label>
                </div>
                <div className="rounded-xl bg-white p-3 dark:bg-dark-bg">
                  <div className="mb-2 text-xs font-bold text-gray-700 dark:text-dark-text">
                    3. Quem ganha 2 dias ou mais?
                  </div>
                  <div className="flex gap-1.5">
                    {OPCOES_MINIMO_2_DIAS.map((v) => (
                      <button
                        key={v}
                        onClick={() => {
                          setMinClientes2Dias(v);
                          gerarSugestao(base, diasTrabalho, maxPorDia, semFimDeSemana, diasFixos, v);
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                          minClientes2Dias === v
                            ? "border-violet-600 bg-violet-600 text-white"
                            : "border-gray-200 text-gray-600 hover:border-violet-300 dark:border-dark-border dark:text-dark-text"
                        }`}
                      >
                        Mais de {v} clientes
                      </button>
                    ))}
                  </div>
                  <div className="mt-1.5 text-[11px] leading-snug text-gray-500">
                    Cidade ou bairro com mais de {minClientes2Dias} clientes nunca fica com 1 dia só.
                  </div>
                </div>
                <div className="rounded-xl bg-white p-3 dark:bg-dark-bg">
                  <div className="mb-2 flex items-center gap-1 text-xs font-bold text-gray-700 dark:text-dark-text">
                    4. Distância no mesmo dia
                    <InfoDica>
                      Cidades a mais de {limiteKm} km uma da outra não ficam no mesmo dia.
                      {toleranciaKm
                        ? ` A folga só vale para a cidade que ficaria sem nenhum dia: ela ganha 1 dia com cidades até ${limiteKm + toleranciaKm} km (selo laranja na grade).`
                        : " Sem folga, a cidade que não cabe fica \"longe da rota\"."}
                    </InfoDica>
                  </div>
                  {(
                    [
                      ["Até", OPCOES_LIMITE_KM, limiteKm, setLimiteKm, (v: number) => `${v} km`],
                      ["Folga", OPCOES_TOLERANCIA_KM, toleranciaKm, setToleranciaKm, (v: number) => (v ? `+${v}` : "0")],
                    ] as const
                  ).map(([rotulo, opcoes, atual, definir, texto]) => (
                    <div key={rotulo} className="mb-1.5 flex items-center gap-2">
                      <span className="w-10 text-[11px] font-semibold text-gray-500">{rotulo}</span>
                      <div className="flex flex-1 divide-x divide-gray-200 overflow-hidden rounded-lg border border-gray-200 dark:divide-dark-border dark:border-dark-border">
                        {opcoes.map((v) => (
                          <button
                            key={v}
                            onClick={() => definir(v)}
                            className={`flex-1 py-1 text-xs font-semibold transition-colors ${
                              atual === v
                                ? "bg-violet-600 text-white"
                                : "text-gray-600 hover:bg-violet-50 dark:text-dark-text dark:hover:bg-dark-bg-tertiary"
                            }`}
                          >
                            {texto(v)}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {(() => {
                    // Regua: verde = mesmo dia; laranja = so se faltar dia;
                    // vermelho = longe da rota. Escala ate 150 km.
                    const escala = 150;
                    const pv = Math.min(100, (limiteKm / escala) * 100);
                    const pa = Math.min(100 - pv, (toleranciaKm / escala) * 100);
                    return (
                      <div className="mt-2">
                        <div className="flex h-2 overflow-hidden rounded-full">
                          <div className="bg-green-500" style={{ width: `${pv}%` }} title={`Até ${limiteKm} km: mesmo dia`} />
                          {pa > 0 && (
                            <div
                              className="bg-amber-400"
                              style={{ width: `${pa}%` }}
                              title={`${limiteKm}–${limiteKm + toleranciaKm} km: só se a cidade ficaria sem dia`}
                            />
                          )}
                          <div className="flex-1 bg-red-300 dark:bg-red-900/60" title={`Mais de ${limiteKm + toleranciaKm} km: longe da rota`} />
                        </div>
                        <div className="relative mt-0.5 h-3 text-[10px] font-semibold text-gray-400">
                          <span className="absolute left-0">0</span>
                          <span className="absolute -translate-x-1/2 text-green-600" style={{ left: `${pv}%` }}>
                            {limiteKm}
                          </span>
                          {pa >= 10 && (
                            <span className="absolute -translate-x-1/2 text-amber-600" style={{ left: `${pv + pa}%` }}>
                              {limiteKm + toleranciaKm}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-2.5 text-[10px] text-gray-500">
                          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-green-500" />mesmo dia</span>
                          {toleranciaKm > 0 && (
                            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-amber-400" />até {limiteKm + toleranciaKm} se faltar dia</span>
                          )}
                          <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-red-300" />longe da rota</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <div className="rounded-xl bg-white p-3 dark:bg-dark-bg">
                  <div className="mb-2 text-xs font-bold text-gray-700 dark:text-dark-text">
                    5. Dividir cidade grande por bairro?
                  </div>
                  <div className="flex gap-1.5">
                    {([true, false] as const).map((v) => (
                      <button
                        key={String(v)}
                        onClick={() => setDividirBairros(v)}
                        className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${
                          dividirBairros === v
                            ? "border-violet-600 bg-violet-600 text-white"
                            : "border-gray-200 text-gray-600 hover:border-violet-300 dark:border-dark-border dark:text-dark-text"
                        }`}
                      >
                        {v ? "Sim" : "Não"}
                      </button>
                    ))}
                  </div>
                  <div className="mt-1.5 text-[11px] leading-snug text-gray-500">
                    {dividirBairros
                      ? "Cada dia da cidade fica com um grupo de bairros; cada bairro vai num dia só."
                      : "Só a cidade inteira; bairros com dia separado não mudam."}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-gray-700 dark:text-dark-text">O que muda:</span>
                {resumoMudancas.ganham > 0 && (
                  <span className="rounded-full bg-green-100 px-2.5 py-1 font-semibold text-green-700 dark:bg-green-900/30 dark:text-green-300">
                    {resumoMudancas.ganham} {resumoMudancas.ganham === 1 ? "cidade passa" : "cidades passam"} a ter dia
                  </span>
                )}
                <span className="rounded-full bg-violet-100 px-2.5 py-1 font-semibold text-violet-700 dark:bg-violet-900/30 dark:text-violet-300">
                  {resumoMudancas.mudam} {resumoMudancas.mudam === 1 ? "muda" : "mudam"} de dia
                </span>
                <span className="rounded-full bg-gray-100 px-2.5 py-1 font-semibold text-gray-600 dark:bg-dark-bg-tertiary dark:text-dark-text-secondary">
                  {resumoMudancas.iguais} {resumoMudancas.iguais === 1 ? "fica igual" : "ficam iguais"}
                </span>
                {bairrosMudam.bairros > 0 && (
                  <span className="rounded-full bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                    {bairrosMudam.bairros} {bairrosMudam.bairros === 1 ? "bairro" : "bairros"} com dia próprio em{" "}
                    {bairrosMudam.cidades} {bairrosMudam.cidades === 1 ? "cidade" : "cidades"}
                  </span>
                )}
                {resumoMudancas.mantidas > 0 && (
                  <span className="rounded-full bg-gray-100 px-2.5 py-1 font-semibold text-gray-600 dark:bg-dark-bg-tertiary dark:text-dark-text-secondary">
                    {resumoMudancas.mantidas} sem mexer (você escolheu)
                  </span>
                )}
                <InfoDica>
                  As cidades com mais {base === "vencido" ? "dinheiro vencido" : "clientes"} ganham
                  mais dias. Os dias ficam espalhados pelo mês (do 1 ao 28, que
                  existem em todo mês). Cidades que {cobradorNome} costuma visitar
                  juntas ficam no mesmo dia. Cidades a mais de {limiteKm} km uma da
                  outra não ficam no mesmo dia (com a tolerância, a cidade que ficaria sem
                  dia aceita até {limiteKm + toleranciaKm} km); dentro disso, sem limite de cidades.
                  Cidade ou bairro com mais de {minClientes2Dias} clientes tem 2 dias ou mais.{" "}
                  {dividirBairros
                    ? "Cidade com 2 dias ou mais é dividida: cada bairro vai para um dia (bairro muito grande pode ficar com mais de um), com número parecido de clientes por dia; bairros que ele costuma visitar juntos ficam no mesmo dia. Cliente sem bairro segue os dias da cidade."
                    : "Bairros com dia separado não mudam."}
                  Na grade, use “não mexer” para deixar uma cidade como está.
                </InfoDica>
                <div className="ml-auto flex gap-2">
                  <button
                    onClick={() => {
                      setSugestao(null);
                      setMantidas(new Set());
                      setDiasFixos(new Map());
                    }}
                    className="rounded-lg border border-gray-200 bg-white px-4 py-2 font-semibold text-gray-700 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => setConfirmar("aplicar")}
                    disabled={resumoMudancas.ganham + resumoMudancas.mudam + bairrosMudam.bairros === 0}
                    className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-4 py-2 font-semibold text-white hover:bg-violet-700 disabled:opacity-40"
                  >
                    <Check className="h-4 w-4" /> Usar estes dias
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setMantidas(new Set());
                  setDiasFixos(new Map());
                  gerarSugestao();
                }}
                disabled={ordenadas.length === 0 || salvando}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-violet-700 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" /> Montar dias automaticamente
              </button>
              <span className="text-xs text-gray-500 dark:text-dark-text-secondary">
                Clique num dia para marcar ou tirar · arraste na linha para marcar vários · nada é salvo até “Salvar alterações”
              </span>
            </div>
          )}

          {/* Filtros da grade */}
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <div className="relative lg:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar cidade ou bairro"
                className="w-full rounded-xl border border-gray-200 bg-white py-2 pl-9 pr-8 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
              />
              {busca && (
                <button
                  onClick={() => setBusca("")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:text-gray-700"
                  aria-label="Limpar busca"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["todas", "Todas", "bg-gray-700", null],
                  ["sem_dia", "Sem dia de visita", "bg-red-600", AlertTriangle],
                  ["com_dia", "Com dia de visita", "bg-blue-600", Check],
                  ["fora_rota", "Visita fora do dia", "bg-amber-600", Target],
                  ["bairro", "Bairro com dia separado", "bg-indigo-600", MapPin],
                  ["sem_cliente", "Cidade sem cliente", "bg-gray-500", Eraser],
                ] as const
              ).map(([id, rotulo, cor, Icone]) => {
                const n = contagemFiltro[id];
                const ativo = filtro === id;
                if (id !== "todas" && n === 0 && !ativo) return null;
                return (
                  <button
                    key={id}
                    onClick={() => setFiltro(id)}
                    title={
                      id === "fora_rota"
                        ? "Cidades onde menos de 40% das visitas (90 dias) caíram num dia de visita"
                        : undefined
                    }
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-all ${
                      ativo
                        ? `${cor} border-transparent text-white shadow-sm`
                        : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 dark:border-dark-border dark:bg-dark-bg-secondary dark:text-dark-text-secondary"
                    }`}
                  >
                    {Icone && <Icone className="h-3 w-3" />}
                    {rotulo}
                    <span
                      className={`rounded-full px-1.5 text-[10px] ${
                        ativo ? "bg-white/25" : "bg-gray-100 dark:bg-dark-bg-tertiary"
                      }`}
                    >
                      {n}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="lg:ml-auto inline-flex rounded-lg bg-gray-100 p-0.5 text-xs dark:bg-dark-bg">
              {(["vencido", "clientes"] as Base[]).map((b) => (
                <button
                  key={b}
                  onClick={() => setBase(b)}
                  className={`rounded-md px-2.5 py-1 font-semibold ${
                    base === b
                      ? "bg-white text-gray-900 shadow-sm dark:bg-dark-bg-secondary dark:text-dark-text"
                      : "text-gray-500"
                  }`}
                  title="Ordem das cidades na grade"
                >
                  {b === "vencido" ? "Ordenar: mais vencido" : "Ordenar: mais clientes"}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[1fr_20rem]">
            {/* Grade */}
            <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white dark:border-dark-border dark:bg-dark-bg-secondary">
              <table className="border-separate border-spacing-0 [&_td]:border-b [&_td]:border-r [&_td]:border-gray-100 [&_th]:border-b [&_th]:border-gray-200 dark:[&_td]:border-dark-border/40 dark:[&_th]:border-dark-border/60">
                <thead>
                  <tr>
                    <th className="sticky left-0 z-20 bg-white px-2 py-2 text-left dark:bg-dark-bg-secondary">
                      <div className="flex items-center gap-1">
                        <button onClick={() => mudarMes(-1)} className="rounded p-0.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary" aria-label="Mês anterior">
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <span className="min-w-[7.5rem] text-center text-xs font-semibold text-gray-600 dark:text-dark-text-secondary" title="Mês só para ver o dia da semana: o roteiro vale todo mês">
                          {MESES[mes - 1]} {ano}
                        </span>
                        <button onClick={() => mudarMes(1)} className="rounded p-0.5 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary" aria-label="Próximo mês">
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </th>
                    {DIAS.map((d) => {
                      const fora = d > diasNoMes;
                      const dom = !fora && diaSemana(d) === 0;
                      return (
                        <th
                          key={d}
                          onClick={() => setDiaFoco((f) => (f === d ? null : d))}
                          className={`cursor-pointer px-0 py-1 text-center ${diaFoco === d ? "bg-blue-100 dark:bg-blue-900/30" : ""}`}
                          title={fora ? `Não existe em ${MESES[mes - 1]}` : `Dia ${d}`}
                        >
                          <div className={`text-[9px] font-semibold ${dom ? "text-rose-500" : "text-gray-400"}`}>
                            {fora ? "·" : SEMANA[diaSemana(d)]}
                          </div>
                          <div className={`text-xs font-bold ${fora ? "text-gray-300" : dom ? "text-rose-600" : "text-gray-700 dark:text-dark-text"}`}>
                            {d}
                          </div>
                        </th>
                      );
                    })}
                    <th className="pl-3 text-right text-[10px] font-semibold uppercase text-gray-400">Clientes</th>
                    <th className="pl-3 text-left text-[10px] font-semibold uppercase text-gray-400">
                      <span className="inline-flex items-center gap-1">
                        <Target className="h-3 w-3" /> {sugestao ? "Mudança" : "No dia certo"}
                      </span>
                    </th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visiveis.length === 0 && orfasVisiveis.length === 0 && (
                    <tr>
                      <td colSpan={35} className="py-8 text-center text-sm text-gray-500">
                        {ordenadas.length === 0
                          ? `${cobradorNome} não tem clientes na carteira.`
                          : "Nenhuma cidade com este filtro."}
                      </td>
                    </tr>
                  )}
                  {visiveis.map(linhaCidade)}

                  {orfasVisiveis.length > 0 && (
                    <>
                      <tr>
                        <td colSpan={35} className="border-t-2 border-gray-100 px-2 pb-1 pt-3 dark:border-dark-border">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                              Cidades com dia, mas sem cliente na carteira
                            </span>
                            {!sugestao && (
                              <button
                                onClick={() => setConfirmar("limpar")}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-gray-500 hover:bg-red-50 hover:text-red-600"
                              >
                                <Eraser className="h-3.5 w-3.5" /> Limpar {orfas.length}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {orfasVisiveis.map((cidade) => (
                        <tr key={`orfa-${cidade}`} className="border-t border-gray-100 opacity-60 dark:border-dark-border/50">
                          <td className="sticky left-0 z-10 bg-white py-1 pr-2 dark:bg-dark-bg-secondary">
                            <div className="flex min-w-[12rem] max-w-[15rem] items-center gap-1.5 pl-5">
                              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: corDe(cidade) }} />
                              <span className="truncate text-sm text-gray-600 dark:text-dark-text-secondary">{cidade}</span>
                            </div>
                          </td>
                          {DIAS.map((d) => celula(cidade, null, d, false))}
                          <td className="pl-3 text-right text-xs text-gray-400">0 cli.</td>
                          <td />
                          <td className="pl-2 text-right">
                            {!sugestao && (
                              <button
                                onClick={() => {
                                  limparCidadeToda(cidade);
                                }}
                                title="Tirar os dias desta cidade"
                                className="rounded p-1 text-gray-300 hover:bg-gray-100 hover:text-red-600"
                              >
                                <Eraser className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </>
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t border-gray-200">
                    <td className="sticky left-0 z-10 bg-white px-2 py-2 text-right text-[10px] font-semibold uppercase text-gray-400 dark:bg-dark-bg-secondary">
                      Cidades por dia
                    </td>
                    {DIAS.map((d) => {
                      const n = (sugestao
                        ? [...sugestao.values()].filter((ds) => ds.includes(d)).length
                        : cidadesNoDia.get(d)?.size) ?? 0;
                      return (
                        <td
                          key={d}
                          className="py-2 text-center"
                          title={
                            !sugestao && diasComCidadeLonge.has(d)
                              ? diasComCidadeLonge.get(d)!.join("\n")
                              : undefined
                          }
                        >
                          <span
                            className={`inline-flex h-5 w-5 items-center justify-center rounded-md text-[10px] font-bold ${
                              !sugestao && diasComCidadeLonge.has(d)

                                ? "bg-red-100 text-red-700 ring-1 ring-red-300 dark:bg-red-900/30 dark:text-red-300"

                                : n === 0

                                  ? "text-gray-300"

                                  : "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300"
                            }`}
                            title={`${n} ${n === 1 ? "cidade" : "cidades"} no dia ${d}`}
                          >
                            {n || "·"}
                          </span>
                        </td>
                      );
                    })}
                    <td colSpan={3} />
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Calendario do mes */}
            <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-dark-border dark:bg-dark-bg-secondary">
              <div className="mb-2 flex items-center justify-between">
                <button onClick={() => mudarMes(-1)} className="rounded p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary" aria-label="Mês anterior">
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-bold text-gray-800 dark:text-dark-text">
                  {MESES[mes - 1]} {ano}
                </span>
                <button onClick={() => mudarMes(1)} className="rounded p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary" aria-label="Próximo mês">
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-7 gap-1 text-center">
                {["D", "S", "T", "Q", "Q", "S", "S"].map((s, i) => (
                  <div key={i} className={`text-[10px] font-semibold ${i === 0 ? "text-rose-500" : "text-gray-400"}`}>
                    {s}
                  </div>
                ))}
                {Array.from({ length: primeiroDiaSemana }).map((_, i) => (
                  <div key={`v${i}`} />
                ))}
                {Array.from({ length: diasNoMes }, (_, i) => i + 1).map((d) => {
                  const cidadesDia = sugestao
                    ? [...sugestao.entries()].filter(([, ds]) => ds.includes(d)).map(([c]) => c)
                    : [...(cidadesNoDia.get(d) ?? [])];
                  const ehHoje = `${mesRef}-${String(d).padStart(2, "0")}` === hoje;
                  const temFoco = foco && cidadesDia.includes(foco);
                  return (
                    <button
                      key={d}
                      onClick={() => setDiaFoco((f) => (f === d ? null : d))}
                      className={`flex min-h-[3rem] flex-col items-center rounded-lg border p-1 transition-all ${
                        diaFoco === d
                          ? "border-blue-500 bg-blue-50 dark:bg-blue-900/20"
                          : temFoco
                            ? "border-gray-400 bg-gray-50 dark:bg-dark-bg-tertiary"
                            : "border-transparent hover:border-gray-200 dark:hover:border-dark-border"
                      } ${diaSemana(d) === 0 ? "bg-rose-50/50 dark:bg-rose-900/10" : ""}`}
                      title={cidadesDia.length ? cidadesDia.join(", ") : "Sem cidade"}
                    >
                      <span
                        className={`text-[11px] font-bold ${
                          ehHoje
                            ? "rounded-full bg-blue-600 px-1.5 text-white"
                            : diaSemana(d) === 0
                              ? "text-rose-600"
                              : "text-gray-700 dark:text-dark-text"
                        }`}
                      >
                        {d}
                      </span>
                      <span className="mt-1 flex flex-wrap justify-center gap-0.5">
                        {cidadesDia.slice(0, 4).map((c) => (
                          <span
                            key={c}
                            className={`h-2 w-2 rounded-full ${foco && foco !== c ? "opacity-25" : ""}`}
                            style={{ background: corDe(c) }}
                          />
                        ))}
                        {cidadesDia.length > 4 && (
                          <span className="text-[8px] font-bold text-gray-500">+{cidadesDia.length - 4}</span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Detalhe do dia escolhido */}
              <div className="mt-3 border-t border-gray-100 pt-3 dark:border-dark-border">
                {diaFoco === null ? (
                  <p className="text-xs text-gray-400">
                    Clique num dia para ver as cidades daquele dia. Passe o mouse
                    numa cidade da grade para ver os dias dela aqui.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-gray-700 dark:text-dark-text">
                      Dia {diaFoco} de cada mês
                    </div>
                    {(() => {
                      const lista = sugestao
                        ? [...sugestao.entries()].filter(([, ds]) => ds.includes(diaFoco)).map(([c]) => c)
                        : [...(cidadesNoDia.get(diaFoco) ?? [])];
                      if (lista.length === 0)
                        return <p className="text-xs text-gray-400">Nenhuma cidade.</p>;
                      return lista.map((c) => {
                        const info = carteira.find((x) => x.cidade === c);
                        return (
                          <div key={c} className="flex items-center gap-2 text-xs">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: corDe(c) }} />
                            <span className="flex-1 truncate text-gray-700 dark:text-dark-text">{c}</span>
                            <span className="text-gray-400">
                              {info ? `${info.clientes} cli.` : "sem cliente"}
                            </span>
                          </div>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setVerRota(true)}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300"
              >
                <RouteIcon className="h-4 w-4" /> Ver a rota de {cobradorNome}
              </button>
              <button
                type="button"
                onClick={() => setAgendarRoteiro(true)}
                disabled={temPendencia || regrasSalvas.length === 0}
                title={
                  temPendencia
                    ? "Salve o roteiro antes: o agendamento usa os dias salvos."
                    : regrasSalvas.length === 0
                      ? "Cadastre os dias do roteiro antes."
                      : "Agenda os clientes com valor vencido (atrasados e sem visita) nos dias do roteiro"
                }
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CalendarCheck className="h-4 w-4" /> Agendar pelo roteiro
              </button>
            </div>
          </div>
        </>
      )}

      {/* Confirmacao (modal do app, sem dialog nativo) */}
      {agendarRoteiro && cobradorId && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
              <Loader2 className="h-8 w-8 animate-spin text-white" />
            </div>
          }
        >
          <AgendarPeloRoteiroModal
            onFechar={() => setAgendarRoteiro(false)}
            cobradorId={cobradorId}
            cobradorNome={cobradorNome}
            regras={regrasSalvas}
            clientes={carteira.flatMap((c) => c.lista.map((l) => ({ ...l, cidade: c.cidade })))}
          />
        </Suspense>
      )}

      {verRota && cobradorId && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
              <Loader2 className="h-8 w-8 animate-spin text-white" />
            </div>
          }
        >
          <RotaCobradorModal
            onFechar={() => setVerRota(false)}
            cobradorId={cobradorId}
            cobradorNome={cobradorNome}
            regras={regrasCobrador}
            carteira={carteira}
            visitasFuturas={visitasFuturas}
            coordDe={coordCidade}
            corDe={corDe}
            mesInicial={mesRef}
          />
        </Suspense>
      )}

      {avisoRapido && (
        <div className="sticky bottom-24 z-30 mx-auto flex max-w-2xl items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 shadow-lg dark:border-red-800 dark:bg-red-900/40 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span className="flex-1">{avisoRapido}</span>
          <button type="button" onClick={() => setAvisoRapido(null)} aria-label="Fechar aviso">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Barra fixa: alteracoes nao salvas */}
      {temPendencia && !sugestao && (
        <div className="sticky bottom-3 z-30 mx-auto flex max-w-3xl flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-lg dark:border-amber-700 dark:bg-amber-900/40">
          <AlertTriangle className="h-5 w-5 flex-shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-bold text-amber-900 dark:text-amber-200">
              {pendencias.length}{" "}
              {pendencias.length === 1 ? "alteração" : "alterações"} — ainda não salvo
            </div>
            <div className="truncate text-xs text-amber-800/80 dark:text-amber-300/80">
              {pendencias.map((x) => x.rotulo).join(", ")}
            </div>
          </div>
          <button
            onClick={() => setEdicoes(new Map())}
            disabled={salvando}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 dark:bg-dark-bg dark:text-amber-300"
          >
            <Undo2 className="h-4 w-4" /> Desfazer tudo
          </button>
          <button
            onClick={() => setRevisarSalvar(true)}
            disabled={salvando}
            className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-green-700 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> Salvar alterações
          </button>
        </div>
      )}

      {/* Revisao antes de salvar */}
      {revisarSalvar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setRevisarSalvar(false)}>
          <div
            className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl dark:bg-dark-bg-secondary"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-gray-100 p-5 dark:border-dark-border">
              <h4 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-dark-text">
                <Save className="h-5 w-5 text-green-600" /> Salvar as datas de {cobradorNome}?
              </h4>
              <p className="mt-1 text-xs text-gray-500">
                Confira o que muda. Vale a partir de agora para os próximos agendamentos.
              </p>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {conflitosDaMudanca.length > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-900/30">
                  <div className="mb-1.5 flex items-center gap-1.5 text-sm font-bold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="h-4 w-4" /> Atenção antes de salvar
                  </div>
                  <ul className="space-y-1 text-xs text-amber-900 dark:text-amber-200">
                    {conflitosDaMudanca.map((c, i) => (
                      <li key={i} className="flex gap-1.5">
                        <span className="mt-0.5 flex-shrink-0">•</span>
                        <span>{c.texto}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {pendencias.map((x) => (
                <div key={x.linha} className="rounded-xl border border-gray-100 p-3 dark:border-dark-border">
                  <div className="flex items-center gap-2 text-sm font-semibold text-gray-800 dark:text-dark-text">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: corDe(x.linha.split("|")[0]) }} />
                    {x.rotulo}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 pl-4 text-xs">
                    {x.entram.length > 0 && (
                      <span className="text-green-700 dark:text-green-400">
                        + entram: dia {x.entram.join(", ")}
                      </span>
                    )}
                    {x.saem.length > 0 && (
                      <span className="text-red-600 dark:text-red-400">
                        − saem: dia {x.saem.join(", ")}
                      </span>
                    )}
                    {(() => {
                      const ficam = [...(edicoes.get(x.linha) ?? [])].sort((a, b) => a - b);
                      return (
                        <span className={ficam.length ? "text-gray-500" : "font-semibold text-red-600"}>
                          {ficam.length ? `fica: ${ficam.join(", ")}` : "fica sem dia de visita"}
                        </span>
                      );
                    })()}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-100 p-4 dark:border-dark-border">
              <button
                onClick={() => setRevisarSalvar(false)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-dark-border dark:text-dark-text"
              >
                {conflitosDaMudanca.length > 0 ? "Voltar e ajustar" : "Voltar"}
              </button>
              <button
                onClick={() => void salvarAlteracoes()}
                disabled={salvando}
                className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                {conflitosDaMudanca.length > 0 ? "Salvar assim mesmo" : "Salvar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Trocar de cobrador com alteracao pendente */}
      {trocarPara && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setTrocarPara(null)}>
          <div
            className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-xl dark:bg-dark-bg-secondary"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-dark-text">
              <AlertTriangle className="h-5 w-5 text-amber-600" /> Alterações não salvas
            </h4>
            <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
              {cobradorNome} tem {pendencias.length}{" "}
              {pendencias.length === 1 ? "alteração não salva" : "alterações não salvas"}. Se trocar de cobrador, elas se perdem.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setTrocarPara(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-dark-border dark:text-dark-text"
              >
                Voltar
              </button>
              <button
                onClick={() => {
                  const id = trocarPara;
                  setTrocarPara(null);
                  setEdicoes(new Map());
                  escolherCobrador(id);
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Descartar e trocar
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setConfirmar(null)}>
          <div
            className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl dark:bg-dark-bg-secondary"
            onClick={(e) => e.stopPropagation()}
          >
            {confirmar === "aplicar" ? (
              <>
                <h4 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-dark-text">
                  <Sparkles className="h-5 w-5 text-violet-600" /> Usar a proposta?
                </h4>
                <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                  {resumoMudancas.ganham + resumoMudancas.mudam} cidades de{" "}
                  {cobradorNome} mudam de dia
                  {bairrosMudam.bairros > 0 ? ` e ${bairrosMudam.bairros} bairros ganham ou trocam de dia` : ""}.
                  As marcadas “não mexer”{dividirBairros ? "" : ", os bairros com dia separado"} e as cidades sem cliente ficam como
                  estão. Ainda não salva: você confere na grade e depois clica
                  em “Salvar alterações”.
                </p>
              </>
            ) : (
              <>
                <h4 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-dark-text">
                  <Eraser className="h-5 w-5 text-red-600" /> Limpar cidades sem cliente?
                </h4>
                <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                  Tira os dias de {orfas.length} {orfas.length === 1 ? "cidade" : "cidades"} onde{" "}
                  {cobradorNome} não tem cliente na carteira ({regrasOrfas.length} dias):{" "}
                  {orfas.join(", ")}. Fica no rascunho até você clicar em
                  “Salvar alterações”.
                </p>
              </>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                onClick={() => setConfirmar(null)}
                className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-semibold text-gray-700 dark:border-dark-border dark:text-dark-text"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  if (confirmar === "aplicar") void aplicarSugestao();
                  else {
                    setConfirmar(null);
                    orfas.forEach((c) => limparCidadeToda(c));
                  }
                }}
                className={`rounded-lg px-4 py-2 text-sm font-semibold text-white ${
                  confirmar === "aplicar" ? "bg-violet-600 hover:bg-violet-700" : "bg-red-600 hover:bg-red-700"
                }`}
              >
                {confirmar === "aplicar" ? "Usar proposta" : "Tirar os dias"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RoteiroDatasProgramadas;
