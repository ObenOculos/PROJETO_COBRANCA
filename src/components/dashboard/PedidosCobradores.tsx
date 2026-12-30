import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Hourglass,
  Inbox,
  ListChecks,
  Loader2,
  Percent,
  RotateCcw,
  Store,
  Tag,
  Undo2,
  Users,
  XCircle,
} from "lucide-react";
import SummaryCard from "../common/SummaryCard";
import Pagination from "../common/Pagination";
import { ModelosMensagem } from "../common/ModelosMensagem";
import {
  CampoBusca,
  MarcaSelecao,
  SeletorMes,
} from "../common/KitListaGestor";
import FiltroMultiplo from "../common/FiltroMultiplo";
import {
  BotaoExcel,
  BotaoLimparFiltros,
  BotaoSairSelecao,
  MenuSelecionar,
} from "../common/AcoesLista";
import { useSelecaoLista } from "../../hooks/useSelecaoLista";
import { excelPedidos } from "../../utils/correcoesExcel";
import { useCollection } from "../../contexts/CollectionContext";
import { supabase } from "../../lib/supabase";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { round2 } from "../../filters/clientStatus";
import { documentoCombina } from "../../filters/documento";
import { ATTEMPT_RESULT_LABELS } from "../../config/collectionAttempts";
import { MODELOS_RECUSA_GESTOR } from "../../config/mensagensAtribuicao";
import { invalidarHistoricoCliente } from "../../utils/cacheHistoricoCliente";
import { gravarCacheTela, lerCacheTela } from "../../utils/cacheTela";
import {
  contarPorCobrador,
  diasDesde,
  limitesDoMes,
  mesAtualStr,
  nomeDoMes,
  pilulaMenu,
  POR_PAGINA_CORRECOES as POR_PAGINA,
} from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import {
  AtribuicaoPagamento,
  carregarPainelAtribuicao,
  decidirAtribuicaoPagamento,
  LinhaPainelAtribuicao,
  listarAtribuicoesGestor,
} from "../../services/atribuicoesPagamento";
import {
  listarPedidosCorrecao,
  PedidoCorrecao,
} from "../../services/pedidosCorrecao";
import {
  decidirPedidoDesconto,
  listarPedidosDescontoGestor,
  PedidoDescontoGestor,
} from "../../services/pedidosDesconto";
import {
  decidirPedidoPrazo,
  listarPedidosPrazoGestor,
  PedidoPrazoGestor,
} from "../../services/pedidosPrazoAcordo";

// "Pedidos dos cobradores" (02/12): uma caixa de entrada para os tres pedidos
// que o cobrador faz ao gestor sobre pagamento -- antes eram tres subabas:
// - Credito (item 66): cliente pagou na loja depois da cobranca; aprovado,
//   conta no desempenho do cobrador (RPC decidir_atribuicao_pagamento, por
//   lote de parcelas; confere de novo no ERP).
// - Estorno (item 62): pagamento registrado errado; estornar MEXE NO DINHEIRO
//   do caixa do cobrador, por isso nunca vai em lote (decidir_pedido_correcao).
// - Desconto (item 71/90): desconto antes do pagamento ou acima do maximo do
//   acordo; vale 3 dias e o cobrador costuma estar com o cliente, por isso
//   fica no topo (decidir_pedido_desconto).
// - Prazo (21/12/2026): acordo com a ultima parcela depois do prazo maximo
//   (meses) da configuracao; vale 3 dias, como o desconto, e tambem fica no
//   topo (decidir_pedido_prazo_acordo).
// O detalhe e a decisao de cada tipo sao os de antes; a lista, os filtros,
// a Ficha, o lote e o mes vem do kit de Correções.

export type TipoPedido = "credito" | "estorno" | "desconto" | "prazo";

const TIPOS: {
  key: TipoPedido;
  label: string;
  icon: React.ElementType;
  cor: string;
}[] = [
  { key: "credito", label: "Crédito", icon: Store, cor: "text-teal-700 bg-teal-50 dark:text-teal-300 dark:bg-teal-900/30" },
  { key: "estorno", label: "Estorno", icon: RotateCcw, cor: "text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-900/30" },
  { key: "desconto", label: "Desconto", icon: Percent, cor: "text-indigo-700 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-900/30" },
  { key: "prazo", label: "Prazo", icon: CalendarClock, cor: "text-amber-700 bg-amber-50 dark:text-amber-300 dark:bg-amber-900/30" },
];
/** Desconto e prazo valem 3 dias e o cobrador costuma estar com o cliente. */
const urgente = (t: TipoPedido) => t === "desconto" || t === "prazo";
const tipoInfo = (t: TipoPedido) => TIPOS.find((x) => x.key === t)!;

/** Credito: um pedido pode ter varias parcelas (mesmo lote). */
interface Lote {
  lote: string;
  itens: AtribuicaoPagamento[];
  total: number;
}

/** Pedido normalizado para a lista unica. */
interface Item {
  key: string;
  tipo: TipoPedido;
  documento: string;
  cliente: string | null;
  cobradorId: string;
  criadoEm: string;
  /** Valor de referencia (credito, estorno pedido, desconto pedido). */
  valor: number;
  motivo: string;
  decisao: string | null;
  decididoEm: string | null;
  decididoPor: string | null;
  resposta: string | null;
  lote?: Lote;
  correcao?: PedidoCorrecao;
  desconto?: PedidoDescontoGestor;
  prazo?: PedidoPrazoGestor;
}

interface PagamentoResumo {
  id: string;
  payment_date: string;
  payment_amount: number;
  payment_method: string | null;
  sale_number: number | null;
}

type Dados = {
  creditos: AtribuicaoPagamento[];
  painel: LinhaPainelAtribuicao[];
  correcoes: PedidoCorrecao[];
  pagamentos: PagamentoResumo[];
  descontos: PedidoDescontoGestor[];
  /** Ausente no cache de antes de 21/12/2026. */
  prazos?: PedidoPrazoGestor[];
};

type Ordem = "espera" | "valor";
const ORDENS: { key: Ordem; label: string }[] = [
  { key: "espera", label: "Esperando há mais tempo" },
  { key: "valor", label: "Maior valor" },
];

const chaveCache = (mes: string) => `correcoes|pedidos|${mes}`;

const lerValor = (texto: string): number => {
  const t = texto.trim();
  if (!t) return NaN;
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
};
const dataBR = (iso: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "";
const dataHora = (iso: string): string =>
  new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const pctTexto = (v: number | null) =>
  v == null ? "" : `${String(Math.round(v * 100) / 100).replace(".", ",")}%`;
const pct = (v: number, base: number) =>
  base > 0 ? `${((v / base) * 100).toFixed(1).replace(".", ",")}%` : "";
const rotuloResultado = (r: string): string =>
  (ATTEMPT_RESULT_LABELS as Record<string, string>)[r] ?? r;
const ehAcordo = (p: PedidoDescontoGestor) => p.tipo === "acordo";

/** Agrupa as parcelas de credito por lote. Lote com parte desfeita (11/12:
 * correcao do contado em dobro) vira dois grupos: o que vale e o desfeito. */
const agrupar = (lista: AtribuicaoPagamento[]): Lote[] => {
  const m = new Map<string, Lote>();
  lista.forEach((p) => {
    const chave = p.desfeita_em ? `${p.lote}:desfeito` : p.lote;
    const l = m.get(chave) ?? { lote: p.lote, itens: [], total: 0 };
    l.itens.push(p);
    l.total = round2(l.total + Number(p.valor_aprovado ?? p.valor));
    m.set(chave, l);
  });
  return [...m.values()];
};

const montarItens = (d: Dados): Item[] => [
  ...agrupar(d.creditos).map((l): Item => {
    const p0 = l.itens[0];
    return {
      key: `c:${l.lote}${p0.desfeita_em ? ":desfeito" : ""}`,
      tipo: "credito",
      documento: p0.documento,
      cliente: p0.cliente,
      cobradorId: p0.solicitado_por_id,
      criadoEm: p0.created_at,
      valor: l.total,
      motivo: p0.observacao,
      decisao: p0.desfeita_em ? "desfeito" : p0.decisao,
      decididoEm: p0.decidido_em,
      decididoPor: p0.decidido_por_id,
      resposta: p0.resposta,
      lote: l,
    };
  }),
  ...d.correcoes.map(
    (p): Item => ({
      key: `e:${p.id}`,
      tipo: "estorno",
      documento: p.documento,
      cliente: p.cliente,
      cobradorId: p.solicitado_por_id,
      criadoEm: p.created_at,
      valor: Number(p.valor),
      motivo: p.motivo,
      decisao: p.decisao,
      decididoEm: p.decidido_em,
      decididoPor: p.decidido_por_id,
      resposta: p.resposta,
      correcao: p,
    }),
  ),
  ...d.descontos.map(
    (p): Item => ({
      key: `d:${p.id}`,
      tipo: "desconto",
      documento: p.documento,
      cliente: p.cliente,
      cobradorId: p.solicitado_por_id,
      criadoEm: p.created_at,
      valor: p.desconto_pedido,
      motivo: p.motivo,
      decisao: p.decisao,
      decididoEm: p.decidido_em,
      decididoPor: p.decidido_por_id,
      resposta: p.resposta,
      desconto: p,
    }),
  ),
  ...(d.prazos ?? []).map(
    (p): Item => ({
      key: `p:${p.id}`,
      tipo: "prazo",
      documento: p.documento,
      cliente: p.cliente,
      cobradorId: p.solicitado_por_id,
      criadoEm: p.created_at,
      valor: p.valor_negociado,
      motivo: p.motivo,
      decisao: p.decisao,
      decididoEm: p.decidido_em,
      decididoPor: p.decidido_por_id,
      resposta: p.resposta,
      prazo: p,
    }),
  ),
];

const PedidosCobradores: React.FC<{ tipoInicial?: TipoPedido }> = ({
  tipoInicial,
}) => {
  const { users, salePayments, decidirPedidoCorrecao } = useCollection();
  const [mes, setMes] = useState(mesAtualStr);
  const [dados, setDados] = useState<Dados | null>(
    () => lerCacheTela<Dados>(chaveCache(mesAtualStr()))?.valor ?? null,
  );
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [secao, setSecao] = useState<"analise" | "decididos">("analise");
  // Filtros de marcar varios: guardam o que foi DESMARCADO (vazio = todos).
  const [semTipos, setSemTipos] = useState<Set<string>>(
    () => new Set(tipoInicial ? TIPOS.map((t) => t.key).filter((k) => k !== tipoInicial) : []),
  );
  const [busca, setBusca] = useState("");
  const [semCobradores, setSemCobradores] = useState<Set<string>>(new Set());
  const [ordem, setOrdem] = useState<Ordem>("espera");
  const [pagina, setPagina] = useState(1);

  // Decisao: uma linha (key) ou o lote ("lote").
  const [aberto, setAberto] = useState<string | null>(null);
  const [acao, setAcao] = useState<"aprovar" | "recusar">("aprovar");
  const [valorTexto, setValorTexto] = useState("");
  const [resposta, setResposta] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  // Credito: cliente ja pagou (pode estar quitado) -> Ficha com quitados.
  const ficha = useFichaCliente({ incluirQuitados: true });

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
      const [creditos, painel, correcoes, descontos, prazos] = await Promise.all([
        listarAtribuicoesGestor(de, ate),
        carregarPainelAtribuicao(),
        listarPedidosCorrecao({ desde: de, ate }),
        listarPedidosDescontoGestor(de, ate),
        // Sem a migration 20261221000005 a tela segue sem os pedidos de prazo.
        listarPedidosPrazoGestor(de, ate).catch((e) => {
          console.error("Erro ao carregar pedidos de prazo:", e);
          return [] as PedidoPrazoGestor[];
        }),
      ]);
      // Pagamento pedido + o estorno gravado (valor efetivamente estornado).
      const ids = Array.from(
        new Set(
          correcoes.flatMap((p) =>
            p.estorno_id ? [p.sale_payment_id, p.estorno_id] : [p.sale_payment_id],
          ),
        ),
      );
      const pagamentos: PagamentoResumo[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await supabase
          .from("sale_payments")
          .select("id, payment_date, payment_amount, payment_method, sale_number")
          .in("id", ids.slice(i, i + 200));
        if (error) throw error;
        pagamentos.push(...((data ?? []) as PagamentoResumo[]));
      }
      const novo: Dados = { creditos, painel, correcoes, pagamentos, descontos, prazos };
      setDados(novo);
      gravarCacheTela<Dados>(chaveCache(mes), novo);
    } catch (e) {
      console.error("Erro ao carregar pedidos dos cobradores:", e);
      setErro(
        (e as { message?: string } | null)?.message || "Falha ao carregar os pedidos.",
      );
      setDados({ creditos: [], painel: [], correcoes: [], pagamentos: [], descontos: [], prazos: [] });
    }
  }, [mes]);

  useEffect(() => {
    const cache = lerCacheTela<Dados>(chaveCache(mes));
    if (cache) {
      setDados(cache.valor);
      if (cache.fresco) return;
    } else {
      setDados(null);
    }
    void carregar();
  }, [carregar, mes]);

  const itens = useMemo(() => (dados ? montarItens(dados) : []), [dados]);
  const pagamentos = useMemo(
    () => new Map((dados?.pagamentos ?? []).map((p) => [p.id, p])),
    [dados],
  );
  const conversasPorParcela = useMemo(() => {
    const m = new Map<number, LinhaPainelAtribuicao[]>();
    (dados?.painel ?? []).forEach((l) => {
      const lista = m.get(l.id_parcela) ?? [];
      lista.push(l);
      m.set(l.id_parcela, lista);
    });
    return m;
  }, [dados]);

  const abertos = useMemo(() => itens.filter((i) => !i.decisao), [itens]);
  const decididos = useMemo(
    () =>
      itens
        .filter((i) => i.decisao)
        .sort((a, b) => (b.decididoEm ?? "").localeCompare(a.decididoEm ?? "")),
    [itens],
  );

  // ---- filtros ----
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
  const listaSecao = secao === "analise" ? abertos : decididos;
  // A quantidade de cada opcao segue a busca e o outro filtro.
  const opcoesTipo = useMemo(() => {
    const base = listaSecao.filter((i) => casaBusca(i) && !semCobradores.has(i.cobradorId));
    return TIPOS.map((t) => ({
      id: t.key,
      nome: t.label,
      qtd: base.filter((i) => i.tipo === t.key).length,
    }));
  }, [listaSecao, casaBusca, semCobradores]);
  const opcoesCobrador = useMemo(() => {
    const qtd = new Map(
      contarPorCobrador(
        listaSecao.filter((i) => casaBusca(i) && !semTipos.has(i.tipo)),
        (i) => i.cobradorId,
      ),
    );
    return Array.from(new Set(itens.map((i) => i.cobradorId)))
      .map((id) => ({ id, nome: nomePorId.get(id) ?? "Cobrador", qtd: qtd.get(id) ?? 0 }))
      .sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [itens, listaSecao, casaBusca, semTipos, nomePorId]);
  const filtrados = useMemo(() => {
    const l = listaSecao.filter(
      (i) =>
        casaBusca(i) &&
        !semTipos.has(i.tipo) &&
        !semCobradores.has(i.cobradorId),
    );
    if (secao === "decididos") return l;
    // Desconto e prazo primeiro: valem 3 dias e o cobrador costuma estar com
    // o cliente.
    const chave = (i: Item) =>
      ordem === "valor" ? i.valor : -new Date(i.criadoEm).getTime();
    return [...l].sort(
      (a, b) =>
        Number(urgente(b.tipo)) - Number(urgente(a.tipo)) ||
        chave(b) - chave(a) ||
        a.key.localeCompare(b.key),
    );
  }, [listaSecao, casaBusca, semTipos, semCobradores, secao, ordem]);

  // Estorno mexe no dinheiro do caixa: nunca entra no lote. Na selecao dos
  // pedidos em analise a lista mostra so o que pode ser marcado.
  const marcaveis = useMemo(
    () => (secao === "analise" ? filtrados.filter((i) => i.tipo !== "estorno") : filtrados),
    [filtrados, secao],
  );
  const selecao = useSelecaoLista(marcaveis, (i) => i.key);
  const visiveis = selecao.ativa ? marcaveis : filtrados;
  useEffect(
    () => setPagina(1),
    [busca, semCobradores, semTipos, ordem, secao, mes, selecao.ativa],
  );
  const paginaItens = visiveis.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const temFiltro = !!busca.trim() || semTipos.size > 0 || semCobradores.size > 0;
  const limparFiltros = () => {
    setBusca("");
    setSemTipos(new Set());
    setSemCobradores(new Set());
  };
  const sairDaSelecao = () => {
    selecao.sair();
    setAberto(null);
  };
  const iniciarSelecao = (todos: boolean) => {
    setAberto(null);
    selecao.iniciar(todos);
  };
  const trocarSecao = (s: "analise" | "decididos") => {
    if (s === secao) return;
    sairDaSelecao();
    setSecao(s);
  };

  // ---- estorno: quanto ainda da para estornar do pagamento ----
  const disponivel = useCallback(
    (pagamentoId: string, valorOriginal: number) => {
      const estornado = (salePayments ?? [])
        .filter((p) => p.estornoDe === pagamentoId)
        .reduce((s, p) => s - p.paymentAmount, 0);
      return round2(valorOriginal - estornado);
    },
    [salePayments],
  );
  const restaEstornar = (p: PedidoCorrecao) => {
    const pag = pagamentos.get(p.sale_payment_id);
    return pag ? disponivel(pag.id, Number(pag.payment_amount)) : 0;
  };

  // ---- decisao ----
  const abrir = (key: string, tipoAcao: "aprovar" | "recusar", i?: Item) => {
    setAberto(key);
    setAcao(tipoAcao);
    setResposta("");
    setErroAcao(null);
    if (i?.correcao) {
      const p = i.correcao;
      const pag = pagamentos.get(p.sale_payment_id);
      const resta = pag ? disponivel(pag.id, Number(pag.payment_amount)) : p.valor;
      setValorTexto(Math.min(Number(p.valor), resta).toFixed(2).replace(".", ","));
    } else if (i?.prazo) {
      setValorTexto(String(i.prazo.meses_pedido));
    } else if (i?.desconto) {
      const p = i.desconto;
      setValorTexto(
        ehAcordo(p)
          ? String(p.desconto_percentual_pedido ?? "").replace(".", ",")
          : p.desconto_pedido.toFixed(2).replace(".", ","),
      );
    } else {
      setValorTexto("");
    }
  };

  /** Grava a decisao de um item; devolve o texto do aviso. `valorDigitado`
   * so vale na decisao individual (no lote, aprova o que foi pedido). */
  const gravar = async (
    i: Item,
    aprovar: boolean,
    valorDigitado: number | null,
  ): Promise<string> => {
    const quem = i.cliente ?? i.documento;
    invalidarHistoricoCliente(i.documento);
    if (i.lote) {
      const r = await decidirAtribuicaoPagamento({
        lote: i.lote.lote,
        aprovar,
        resposta,
      });
      return aprovar
        ? `Crédito de ${formatCurrency(Number(r.valor ?? i.valor))} aprovado para ${nome(i.cobradorId)} (${quem}).`
        : `Crédito recusado (${quem}).`;
    }
    if (i.correcao) {
      const r = await decidirPedidoCorrecao({
        pedidoId: i.correcao.id,
        aprovar,
        valor: aprovar && valorDigitado != null ? round2(valorDigitado) : undefined,
        resposta,
      });
      return aprovar && r
        ? `Estorno de ${formatCurrency(r.valor)} registrado (${quem}).${
            r.parcelas > 0
              ? ` ${formatCurrency(r.revertidoParcelas)} desfeito em ${r.parcelas} parcela(s).`
              : ""
          }${
            r.descontoRevertido > 0.009
              ? ` Desconto de ${formatCurrency(r.descontoRevertido)} desfeito.`
              : ""
          }`
        : `Estorno recusado (${quem}).`;
    }
    if (i.prazo) {
      const r = await decidirPedidoPrazo({
        id: i.prazo.id,
        aprovar,
        mesesAprovado: aprovar ? (valorDigitado ?? i.prazo.meses_pedido) : undefined,
        resposta,
      });
      return r.decisao === "aprovado"
        ? `Prazo de até ${r.meses ?? valorDigitado ?? i.prazo.meses_pedido} meses liberado no acordo (${quem}), válido até ${dataBR(r.valido_ate ?? null)}.`
        : `Prazo recusado (${quem}).`;
    }
    const p = i.desconto!;
    const acordo = ehAcordo(p);
    const v =
      valorDigitado ?? (acordo ? (p.desconto_percentual_pedido ?? 0) : p.desconto_pedido);
    const r = await decidirPedidoDesconto({
      id: p.id,
      aprovar,
      descontoAprovado: aprovar && !acordo ? round2(v) : undefined,
      percentualAprovado: aprovar && acordo ? round2(v) : undefined,
      resposta,
    });
    return r.decisao === "aprovado" && acordo
      ? `Desconto de até ${pctTexto(Number(r.percentual ?? v))} liberado no acordo (${quem}), válido até ${dataBR(r.valido_ate ?? null)}.`
      : r.decisao === "aprovado"
        ? `Desconto de ${formatCurrency(Number(r.desconto ?? v))} autorizado (${quem}), válido até ${dataBR(r.valido_ate ?? null)}.`
        : `Desconto recusado (${quem}).`;
  };

  const decidir = async (i: Item) => {
    const aprovar = acao === "aprovar";
    let valor: number | null = null;
    if (aprovar && i.correcao) {
      const resta = restaEstornar(i.correcao);
      valor = lerValor(valorTexto);
      if (!(valor >= 0.01 && valor <= resta + 0.001)) {
        setErroAcao(`Informe um valor entre R$ 0,01 e ${formatCurrency(resta)}.`);
        return;
      }
    }
    if (aprovar && i.desconto) {
      const p = i.desconto;
      valor = lerValor(valorTexto);
      if (ehAcordo(p) && !(valor > 0 && valor <= (p.desconto_percentual_pedido ?? 0) + 0.001)) {
        setErroAcao(
          `Informe um percentual maior que 0 e até ${pctTexto(p.desconto_percentual_pedido)} (o pedido).`,
        );
        return;
      }
      if (!ehAcordo(p) && !(valor >= 0.01 && valor < p.valor_devido - 0.001)) {
        setErroAcao(
          `Informe um desconto entre R$ 0,01 e menos que ${formatCurrency(p.valor_devido)}.`,
        );
        return;
      }
    }
    if (aprovar && i.prazo) {
      valor = lerValor(valorTexto);
      if (!(Number.isInteger(valor) && valor >= 1 && valor <= i.prazo.meses_pedido)) {
        setErroAcao(`Informe um número inteiro de meses entre 1 e ${i.prazo.meses_pedido} (o pedido).`);
        return;
      }
    }
    if (!aprovar && !resposta.trim()) {
      setErroAcao("Escreva o motivo da recusa para o cobrador.");
      return;
    }
    setSalvando(true);
    setErroAcao(null);
    try {
      setAviso(await gravar(i, aprovar, valor));
      setAberto(null);
      await carregar();
    } catch (e) {
      setErroAcao(e instanceof Error ? e.message : "Falha ao registrar.");
    } finally {
      setSalvando(false);
    }
  };

  const decidirLote = async () => {
    const aprovar = acao === "aprovar";
    if (!aprovar && !resposta.trim()) {
      setErroAcao("Escreva o motivo da recusa para os cobradores.");
      return;
    }
    const alvo = selecao.marcados.filter((i) => i.tipo !== "estorno");
    setSalvando(true);
    setErroAcao(null);
    let ok = 0;
    const falhas: string[] = [];
    for (const i of alvo) {
      setProgresso(`${ok + falhas.length + 1} de ${alvo.length}`);
      try {
        await gravar(i, aprovar, null);
        ok += 1;
      } catch (e) {
        falhas.push(`${i.cliente ?? i.documento}: ${e instanceof Error ? e.message : "falha"}`);
      }
    }
    setProgresso(null);
    setAviso(
      `${ok} ${ok === 1 ? "pedido" : "pedidos"} ${aprovar ? (ok === 1 ? "aprovado" : "aprovados") : ok === 1 ? "recusado" : "recusados"}.` +
        (falhas.length ? ` ${falhas.length} com falha: ${falhas.join("; ")}` : ""),
    );
    setAberto(null);
    selecao.sair();
    await carregar();
    setSalvando(false);
  };

  // ---- pedacos de tela ----
  const seloTipo = (t: TipoPedido) => {
    const ti = tipoInfo(t);
    const Icone = ti.icon;
    return (
      <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${ti.cor}`}>
        <Icone className="h-3 w-3" />
        {ti.label}
      </span>
    );
  };

  const nomeCliente = (i: Item, classe: string) => (
    <>
      <button
        onClick={() => ficha.abrir(i.documento)}
        title="Abrir a ficha do cliente"
        className={`text-left text-blue-700 dark:text-blue-400 hover:underline ${classe}`}
      >
        {i.cliente ?? i.documento}
      </button>
      {ficha.pendente === i.documento && (
        <Loader2 className="ml-1 inline h-3.5 w-3.5 animate-spin" />
      )}
    </>
  );

  /** Quem conversou com o cliente antes do pagamento (credito). */
  const conversasDoLote = (l: Lote) => {
    const porCob = new Map<string, LinhaPainelAtribuicao>();
    l.itens.forEach((it) =>
      (conversasPorParcela.get(it.id_parcela) ?? []).forEach((c) => {
        const atual = porCob.get(c.cobrador_id);
        if (!atual || c.ultimo_contato_em > atual.ultimo_contato_em) porCob.set(c.cobrador_id, c);
      }),
    );
    return [...porCob.values()];
  };

  const linhaPagamento = (p: PedidoCorrecao) => {
    const pag = pagamentos.get(p.sale_payment_id);
    if (!pag) return "pagamento não encontrado";
    return `${formatDate(pag.payment_date)} · ${pag.payment_method || "Pagamento"}${
      pag.sale_number ? ` · venda #${pag.sale_number}` : ""
    } · ${formatCurrency(Number(pag.payment_amount))}`;
  };

  /** O que o cobrador pediu, por tipo (meio da linha e Excel). */
  const detalhe = (i: Item): string => {
    if (i.lote)
      return `Pagou na loja em ${formatDate(i.lote.itens[0].data_pagamento)} · ${i.lote.itens
        .map(
          (it) =>
            `venda #${it.venda ?? "—"} parc. ${it.parcela ?? "—"} (${formatCurrency(Number(it.valor))})`,
        )
        .join(", ")}`;
    if (i.correcao) return `Pagamento ${linhaPagamento(i.correcao)}`;
    if (i.prazo) {
      const pz = i.prazo;
      return `Acordo com ${pz.numero_parcelas} ${pz.numero_parcelas === 1 ? "parcela" : "parcelas"}, a última em ${formatDate(pz.ultima_parcela)} · total ${formatCurrency(pz.valor_negociado)}`;
    }
    const p = i.desconto!;
    return ehAcordo(p)
          ? `Acordo com ${p.parcelas.length} ${p.parcelas.length === 1 ? "título" : "títulos"}: total ${formatCurrency(p.valor_devido)}, negociado ${formatCurrency(p.valor_pago)}`
          : `${p.tipo === "tudo" ? "Quitar a dívida inteira" : `${p.parcelas.length} ${p.parcelas.length === 1 ? "parcela marcada" : "parcelas marcadas"}`}: devia ${formatCurrency(p.valor_devido)}, paga ${formatCurrency(p.valor_pago)}`;
  };

  /** Valor a direita, por tipo. */
  const valorLinha = (i: Item) => {
    if (i.tipo === "estorno") {
      return (
        <div className="text-sm font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">
          − {formatCurrency(i.valor)}
        </div>
      );
    }
    if (i.prazo) {
      return (
        <div className="text-sm font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
          {i.prazo.meses_pedido} meses
        </div>
      );
    }
    if (i.desconto && ehAcordo(i.desconto)) {
      return (
        <div className="text-sm font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
          {pctTexto(i.desconto.desconto_percentual_pedido)}{" "}
          <span className="text-xs font-normal text-gray-500">
            ({formatCurrency(i.desconto.desconto_pedido)})
          </span>
        </div>
      );
    }
    if (i.desconto) {
      return (
        <div className="text-sm font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
          {formatCurrency(i.valor)}{" "}
          <span className="text-xs font-normal text-gray-500">
            ({pct(i.desconto.desconto_pedido, i.desconto.valor_devido)})
          </span>
        </div>
      );
    }
    return (
      <div className="text-sm font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
        {formatCurrency(i.valor)}
      </div>
    );
  };

  const rotuloAprovar = (t: TipoPedido) =>
    t === "estorno" ? "Estornar" : urgente(t) ? "Liberar" : "Aprovar";

  const painelDecisao = (i: Item | null) => {
    const v = lerValor(valorTexto);
    const descontoP = i?.desconto;
    return (
      <div className="rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50/60 dark:bg-dark-bg p-3 space-y-2">
        {i === null && (
          <p className="text-xs text-gray-700 dark:text-dark-text">
            {acao === "aprovar"
              ? `${selecao.marcados.length} pedidos aprovados como foram pedidos (crédito: valor baixado no ERP; desconto: o valor ou percentual pedido).`
              : `${selecao.marcados.length} pedidos recusados, com o mesmo motivo para todos.`}
          </p>
        )}
        <div className="flex flex-col sm:flex-row gap-2">
          {acao === "aprovar" && i && i.tipo !== "credito" && (
            <label className="sm:w-44">
              <span className="text-[11px] font-semibold text-gray-600 dark:text-dark-text-secondary">
                {i.tipo === "estorno"
                  ? "Valor a estornar"
                  : i.prazo
                    ? "Prazo liberado (meses)"
                    : descontoP && ehAcordo(descontoP)
                    ? "Desconto autorizado (%)"
                    : "Desconto autorizado"}
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={valorTexto}
                onChange={(e) => setValorTexto(e.target.value)}
                className="mt-0.5 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </label>
          )}
          <label className="flex-1">
            <span className="text-[11px] font-semibold text-gray-600 dark:text-dark-text-secondary">
              {acao === "aprovar"
                ? "Resposta ao cobrador (opcional)"
                : "Motivo da recusa (obrigatório)"}
            </span>
            {acao === "recusar" && (i === null || i.tipo === "credito") && (
              <div className="mt-1">
                <ModelosMensagem modelos={MODELOS_RECUSA_GESTOR} onEscolher={setResposta} />
              </div>
            )}
            <input
              type="text"
              value={resposta}
              onChange={(e) => setResposta(e.target.value)}
              className="mt-0.5 w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </label>
        </div>
        {acao === "aprovar" && i?.lote && (
          <div className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
            Credita {formatCurrency(i.valor)} a {nome(i.cobradorId)} em{" "}
            {formatDate(i.lote.itens[0].data_pagamento)}. O valor vale o que
            estiver baixado no ERP na hora da aprovação.
          </div>
        )}
        {acao === "aprovar" && i?.correcao && (
          <div className="text-[11px] text-rose-700 dark:text-rose-400">
            Sai do caixa de {nome(i.cobradorId)}. O estorno é um registro novo;
            o pagamento original fica no histórico.
          </div>
        )}
        {acao === "aprovar" && i?.prazo && v > 0 && v < i.prazo.meses_pedido && (
          <div className="text-xs text-amber-700 dark:text-amber-400">
            Menor que o pedido: a última parcela pode ir até {v} meses depois do
            dia do acordo, e o cobrador precisa refazer as parcelas.
          </div>
        )}
        {acao === "aprovar" && descontoP && ehAcordo(descontoP) && v > 0 &&
          Math.abs(v - (descontoP.desconto_percentual_pedido ?? 0)) > 0.001 && (
            <div className="text-xs text-amber-700 dark:text-amber-400">
              Menor que o pedido: o cobrador poderá dar até {pctTexto(v)} (cerca de{" "}
              {formatCurrency(round2((descontoP.valor_devido * v) / 100))}) e precisa
              refazer o acordo com esse desconto.
            </div>
          )}
        {acao === "aprovar" && descontoP && !ehAcordo(descontoP) && v > 0 &&
          Math.abs(v - descontoP.desconto_pedido) > 0.009 && (
            <div className="text-xs text-amber-700 dark:text-amber-400">
              Diferente do pedido: o cliente precisa pagar{" "}
              {formatCurrency(round2(descontoP.valor_devido - v))} para usar este desconto.
            </div>
          )}
        {erroAcao && <div className="text-xs text-red-600 dark:text-red-400">{erroAcao}</div>}
        <div className="flex justify-end gap-2">
          <button
            onClick={() => setAberto(null)}
            disabled={salvando}
            className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text"
          >
            Cancelar
          </button>
          <button
            onClick={() => void (i === null ? decidirLote() : decidir(i))}
            disabled={salvando || (i === null && selecao.marcados.length === 0)}
            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40 ${
              acao === "aprovar" ? "bg-teal-600 hover:bg-teal-700" : "bg-red-600 hover:bg-red-700"
            }`}
          >
            {salvando && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {salvando
              ? progresso
                ? `Gravando ${progresso}…`
                : "Gravando…"
              : acao === "aprovar"
                ? i?.tipo === "estorno"
                  ? "Confirmar estorno"
                  : "Confirmar"
                : "Confirmar recusa"}
          </button>
        </div>
      </div>
    );
  };

  /** Texto do decidido, por tipo. */
  const resultadoDecidido = (i: Item) => {
    if (i.decisao === "desfeito") return { texto: "Desfeito", cor: "text-gray-500", Icone: Undo2 };
    const ok = i.decisao === "aprovado" || i.decisao === "estornado";
    if (!ok) return { texto: "Recusado", cor: "text-red-600 dark:text-red-400", Icone: XCircle };
    let texto = "Aprovado";
    if (i.correcao) {
      const est = i.correcao.estorno_id ? pagamentos.get(i.correcao.estorno_id) : undefined;
      texto = `Estornado ${formatCurrency(est ? Math.abs(Number(est.payment_amount)) : i.valor)}`;
    } else if (i.prazo) {
      texto = `Liberado ${i.prazo.meses_aprovado ?? ""} meses até ${dataBR(i.prazo.valido_ate)}`;
    } else if (i.desconto) {
      texto = ehAcordo(i.desconto)
        ? `Liberado ${pctTexto(i.desconto.desconto_percentual_aprovado)} até ${dataBR(i.desconto.valido_ate)}`
        : `Liberado ${formatCurrency(Number(i.desconto.desconto_aprovado))} até ${dataBR(i.desconto.valido_ate)}`;
    } else {
      texto = `Aprovado ${formatCurrency(i.valor)}`;
    }
    return { texto, cor: "text-teal-600 dark:text-teal-400", Icone: CheckCircle2 };
  };

  const itensExcel = selecao.ativa ? selecao.marcados : filtrados;
  const baixarExcel = () =>
    excelPedidos(
      itensExcel.map((i) => ({
        tipo: i.tipo,
        cliente: i.cliente ?? i.documento,
        documento: i.documento,
        cobrador: nome(i.cobradorId),
        pedidoEm: i.criadoEm,
        detalhe: detalhe(i),
        pedido: i.prazo
          ? `${i.prazo.meses_pedido} meses`
          : i.desconto && ehAcordo(i.desconto)
            ? pctTexto(i.desconto.desconto_percentual_pedido)
            : null,
        valor: i.valor,
        motivo: i.motivo,
        resultado: i.decisao ? resultadoDecidido(i).texto : null,
        decididoEm: i.decididoEm,
        decididoPor: i.decisao
          ? (i.decididoPor && nomePorId.get(i.decididoPor)) || "Gestor"
          : null,
        resposta: i.resposta,
      })),
      secao,
    );

  // ---- numeros dos cards ----
  const somaAbertos = (t: TipoPedido) => {
    const l = abertos.filter((i) => i.tipo === t);
    return { n: l.length, valor: l.reduce((s, i) => s + i.valor, 0) };
  };
  const aprovadosMes = decididos.filter(
    (i) => i.decisao === "aprovado" || i.decisao === "estornado",
  ).length;
  const recusadosMes = decididos.filter((i) => i.decisao === "recusado").length;
  const desfeitosMes = decididos.filter((i) => i.decisao === "desfeito").length;

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div>
        <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
          <Inbox className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-teal-600 flex-shrink-0" />
          Pedidos dos cobradores
        </h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
          Crédito de pagamento feito na loja, estorno de pagamento registrado
          errado e liberação de desconto ou de prazo do acordo. Desconto e
          prazo ficam no topo: valem 3 dias.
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

      {dados === null ? (
        <div className="py-10 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
          Carregando…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <SummaryCard
              selecionado={secao === "analise"}
              icon={Hourglass}
              title="Em análise"
              value={String(abertos.length)}
              valueTone={abertos.length > 0 ? "red" : "neutral"}
              caption={abertos.length === 1 ? "pedido" : "pedidos"}
              rows={TIPOS.map((t) => {
                const s = somaAbertos(t.key);
                return {
                  label: t.label,
                  value: s.n > 0 ? `${s.n} · ${formatCurrency(s.valor)}` : "0",
                };
              })}
              compact
              onClick={() => trocarSecao("analise")}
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
                { label: "Aprovados", value: String(aprovadosMes), tone: "green" },
                { label: "Recusados", value: String(recusadosMes) },
                ...(desfeitosMes > 0 ? [{ label: "Desfeitos", value: String(desfeitosMes) }] : []),
              ]}
              compact
              onClick={() => trocarSecao("decididos")}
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
              <FiltroMultiplo
                opcoes={opcoesTipo}
                excluidos={semTipos}
                onChange={setSemTipos}
                textos={{ todos: "Todos os tipos", nenhum: "Nenhum tipo", plural: "tipos" }}
                pilula={{
                  icone: <Tag className="h-3 w-3" />,
                  classe: pilulaMenu(semTipos.size > 0),
                }}
              />
              <FiltroMultiplo
                opcoes={opcoesCobrador}
                excluidos={semCobradores}
                onChange={setSemCobradores}
                textos={{ todos: "Todos os cobradores", nenhum: "Nenhum cobrador", plural: "cobradores" }}
                pilula={{
                  icone: <Users className="h-3 w-3" />,
                  classe: pilulaMenu(semCobradores.size > 0),
                }}
              />
              {temFiltro && <BotaoLimparFiltros onClick={limparFiltros} />}
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                {selecao.ativa && secao === "analise" && (
                  <>
                    <button
                      type="button"
                      onClick={() => abrir("lote", "aprovar")}
                      disabled={salvando || selecao.marcados.length === 0}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 bg-teal-600 text-white hover:bg-teal-700"
                    >
                      <CheckCircle2 className="h-4 w-4" /> Aprovar ({selecao.marcados.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => abrir("lote", "recusar")}
                      disabled={salvando || selecao.marcados.length === 0}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold disabled:opacity-50 bg-red-600 text-white hover:bg-red-700"
                    >
                      <XCircle className="h-4 w-4" /> Recusar ({selecao.marcados.length})
                    </button>
                  </>
                )}
                {!selecao.ativa && (
                  <MenuSelecionar total={marcaveis.length} onIniciar={iniciarSelecao} />
                )}
                <BotaoExcel
                  total={itensExcel.length}
                  selecionando={selecao.ativa}
                  onClick={baixarExcel}
                />
                {selecao.ativa && <BotaoSairSelecao onClick={sairDaSelecao} disabled={salvando} />}
              </div>
            </div>
          </div>
          {ficha.falhou && (
            <div className="text-xs text-amber-700 dark:text-amber-400">
              Não foi possível abrir a ficha deste cliente.
            </div>
          )}

          {secao === "analise" && (
            <section className="space-y-2">
              {aberto === "lote" && painelDecisao(null)}

              {visiveis.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                  {abertos.length === 0
                    ? "Nenhum pedido esperando decisão."
                    : "Nenhum pedido com estes filtros."}
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {paginaItens.map((i) => {
                    const espera = diasDesde(i.criadoEm);
                    const conversas = i.lote ? conversasDoLote(i.lote) : [];
                    const outros = conversas.filter((c) => c.cobrador_id !== i.cobradorId);
                    return (
                      <div
                        key={i.key}
                        onClickCapture={selecao.cliqueLinha(i.key, salvando)}
                        className={`px-3 py-3 space-y-2 transition-colors ${selecao.classeLinha(i.key)}`}
                      >
                        <div className="flex gap-3">
                          {selecao.ativa && (
                            <MarcaSelecao
                              className="mt-0.5"
                              marcado={selecao.marcado(i.key)}
                              onChange={() => selecao.alternar(i.key)}
                            />
                          )}
                          <div className="min-w-0 flex-1 flex flex-col lg:flex-row lg:items-start gap-2 lg:gap-4">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
                                {seloTipo(i.tipo)}
                                {i.desconto && ehAcordo(i.desconto) && (
                                  <span className="rounded-full bg-indigo-50 dark:bg-indigo-900/30 px-1.5 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                                    Acordo
                                  </span>
                                )}
                                {nomeCliente(i, "font-semibold")}
                                <span className="text-xs font-normal text-gray-400">{i.documento}</span>
                              </div>
                              <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                                {nome(i.cobradorId)} pediu em {dataHora(i.criadoEm)}
                              </div>
                              <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                                {detalhe(i)}
                              </div>
                              <div className="text-sm text-gray-700 dark:text-dark-text italic">
                                “{i.motivo}”
                              </div>
                            </div>
                            <div className="flex lg:flex-col items-center lg:items-end gap-3 lg:gap-0.5 flex-shrink-0 lg:min-w-[9rem]">
                              {valorLinha(i)}
                              {urgente(i.tipo) ? (
                                <div className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-300 whitespace-nowrap">
                                  cobrador esperando · {espera} {espera === 1 ? "dia" : "dias"}
                                </div>
                              ) : (
                                <div
                                  className={`text-[11px] whitespace-nowrap ${
                                    espera >= 7 ? "font-semibold text-red-600 dark:text-red-400" : "text-gray-400"
                                  }`}
                                >
                                  esperando há {espera} {espera === 1 ? "dia" : "dias"}
                                </div>
                              )}
                            </div>
                            {aberto !== i.key && (
                              <div className="flex gap-2 flex-shrink-0">
                                <button
                                  onClick={() => abrir(i.key, "aprovar", i)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                                >
                                  {i.tipo === "estorno" ? (
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  )}
                                  {rotuloAprovar(i.tipo)}
                                </button>
                                <button
                                  onClick={() => abrir(i.key, "recusar", i)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                                >
                                  <XCircle className="h-3.5 w-3.5" />
                                  Recusar
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Credito: prova da tratativa antes do pagamento */}
                        {i.lote && (
                          <div className="rounded-lg bg-gray-50 dark:bg-dark-bg/40 px-3 py-2 text-xs space-y-0.5">
                            <div className="font-semibold text-gray-700 dark:text-dark-text">
                              Conversas nos 30 dias antes do pagamento
                            </div>
                            {conversas.length === 0 ? (
                              <div className="text-gray-500">
                                Não encontradas agora (a parcela pode ter mudado no ERP).
                                Ao aprovar, o sistema confere de novo.
                              </div>
                            ) : (
                              conversas.map((c) => (
                                <div key={c.cobrador_id} className="text-gray-600 dark:text-dark-text-secondary">
                                  <span className="font-medium text-gray-800 dark:text-dark-text">
                                    {nome(c.cobrador_id)}
                                  </span>
                                  : {c.contatos} {c.contatos === 1 ? "conversa" : "conversas"} · última em{" "}
                                  {dataHora(c.ultimo_contato_em)} ({rotuloResultado(c.ultimo_resultado)})
                                </div>
                              ))
                            )}
                            {outros.length > 0 && (
                              <div className="flex items-center gap-1 pt-1 text-amber-700 dark:text-amber-400 font-medium">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Outro cobrador também conversou com o cliente antes do pagamento.
                              </div>
                            )}
                          </div>
                        )}

                        {aberto === i.key && painelDecisao(i)}
                      </div>
                    );
                  })}
                </div>
              )}
              <Pagination page={pagina} total={visiveis.length} perPage={POR_PAGINA} onChange={setPagina} />
            </section>
          )}

          {secao === "decididos" && (
            <section className="space-y-2">
              {visiveis.length === 0 ? (
                <div className="rounded-xl border border-dashed border-gray-200 dark:border-dark-border py-6 text-center text-sm text-gray-500 dark:text-dark-text-secondary">
                  Nenhum pedido decidido em {nomeDoMes(mes)}
                  {temFiltro ? " com estes filtros" : ""}.
                </div>
              ) : (
                <ul className="rounded-xl border border-gray-200 dark:border-dark-border divide-y divide-gray-100 dark:divide-dark-border/40">
                  {paginaItens.map((i) => {
                    const r = resultadoDecidido(i);
                    const p0 = i.lote?.itens[0];
                    return (
                      <li
                      key={i.key}
                      onClickCapture={selecao.cliqueLinha(i.key)}
                      className={`flex items-start gap-2.5 px-3 py-2 text-xs text-gray-600 dark:text-dark-text-secondary ${selecao.classeLinha(i.key)}`}
                    >
                      {selecao.ativa && (
                        <MarcaSelecao
                          marcado={selecao.marcado(i.key)}
                          onChange={() => selecao.alternar(i.key)}
                        />
                      )}
                        <div className="min-w-0 flex-1 space-y-1">
                        <div className={i.decisao === "desfeito" ? "line-through decoration-gray-400" : ""}>
                          {seloTipo(i.tipo)}{" "}
                          <span className={`inline-flex items-center gap-1 font-semibold ${r.cor}`}>
                            <r.Icone className="h-3 w-3" />
                            {r.texto}
                          </span>{" "}
                          {p0?.excecao && (
                            <span
                              className="rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                              title={`Atribuído pelo gestor sem pedido: ${p0.observacao}`}
                            >
                              exceção do gestor
                            </span>
                          )}{" "}
                          · {nomeCliente(i, "font-medium")} · {nome(i.cobradorId)} · decidido por{" "}
                          {(i.decididoPor && nomePorId.get(i.decididoPor)) || "gestor"} em{" "}
                          {i.decididoEm ? new Date(i.decididoEm).toLocaleDateString("pt-BR") : ""}
                          {i.resposta && ` — ${i.resposta}`}
                        </div>
                        {p0?.desfeita_em && (
                          <div className="text-gray-500 dark:text-dark-text-secondary">
                            Desfeito por {(p0.desfeita_por_id && nomePorId.get(p0.desfeita_por_id)) || "gestor"} em{" "}
                            {dataHora(p0.desfeita_em)} — {p0.desfeita_motivo}
                          </div>
                        )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
              <Pagination page={pagina} total={visiveis.length} perPage={POR_PAGINA} onChange={setPagina} />
            </section>
          )}
        </>
      )}

      {ficha.ficha}
    </div>
  );
};

export default PedidosCobradores;
