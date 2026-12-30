import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Banknote,
  CheckCircle2,
  Eye,
  FileDown,
  GitCompareArrows,
  Handshake,
  Hourglass,
  ListChecks,
  Loader2,
  RotateCcw,
  Send,
  Tag,
  Undo2,
  UserRound,
  Users,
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
import { useCollection } from "../../contexts/CollectionContext";
import { formatCurrency, formatDate } from "../../utils/formatters";
import { abrirWhatsApp } from "../../utils/whatsapp";
import { useSelecaoLista } from "../../hooks/useSelecaoLista";
import { useTermosAcordo } from "../../hooks/useTermosAcordo";
import { excelAppSistemaLoja } from "../../utils/appSistemaLojaExcel";
import { documentoCombina } from "../../filters/documento";
import { identificarCliente } from "../../utils/clienteNome";
import ClienteIdentificado from "../common/ClienteIdentificado";
import { USER_TYPE_LABELS } from "../../config/profiles";
import { UserType } from "../../types";
import {
  DIAS_ACORDO_ATRASADO,
  DIAS_DIVERGENCIA_ATRASADA,
  DIAS_PAGAMENTO_ATRASADO,
  ERP_LABEL,
} from "../../config/divergencias";
import {
  LinhaDivergenciaCancelamento,
  LinhaDivergenciaPagamento,
  carregarDivergenciasCancelamento,
  carregarDivergenciasPagamento,
  estornoRapido,
  faltaBaixarNaLoja,
  marcarDivergenciaPagamentoEnviada,
  mensagemErroDivergencia,
  reabrirVendaCancelada,
} from "../../utils/divergencias";
import {
  acordoEsperaDesde,
  AcordoNovo,
  acordoPendente,
  diaDoInstante,
  listarAcordosNovos,
  nomesSistemas,
  SituacaoAcordo,
  textoAcordoFinanceiro,
} from "../../services/acordosNovos";
import { avisarPendenciasMudaram } from "../../services/pendenciasCorrecoes";
import {
  contarPorCobrador,
  diasDesde,
  pilulaMenu,
  POR_PAGINA_CORRECOES as POR_PAGINA,
} from "../../utils/listaGestor";
import { useFichaCliente } from "../../hooks/useFichaCliente";
import AcordoDetailModal from "./AcordoDetailModal";

// "App × Sistema da loja" (02/12): junta Divergências (item 89) e Acordos
// novos (01/12) -- as duas acompanham o que foi feito no app e ainda falta
// aparecer no sistema da loja (Ciclone/SSÓtica):
// - Cancelamento: venda cancelada no app que o ERP nao cancelou. Vale no app
//   ate o ERP confirmar; o sync confere a cada rodada. O gestor pode reabrir.
// - Acordo (29/12): falta enviar ao financeiro -> enviado, falta lancar ->
//   lancado. So sai de pendente quando esta no Ciclone/SSOtica e batendo
//   (acordos_lancamento_lista). Acordo de gestor ja entra como falta lancar.
// - Pagamento (02/12): parcela paga no app que a loja nao baixou, ou baixou
//   menos. Gravado pela importacao da SSOtica; sai sozinho quando a loja
//   alcanca o app (migration 20261202000010).
// Pendentes primeiro (o mais antigo no topo); resolvidos em outra secao.

type Tipo = "cancelamento" | "acordo" | "pagamento";

const TIPOS: { key: Tipo; label: string; icon: React.ElementType; cor: string }[] = [
  { key: "cancelamento", label: "Cancelamento", icon: Ban, cor: "text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-900/30" },
  { key: "acordo", label: "Acordo", icon: Handshake, cor: "text-amber-800 bg-amber-50 dark:text-amber-200 dark:bg-amber-900/30" },
  { key: "pagamento", label: "Pagamento", icon: Banknote, cor: "text-sky-800 bg-sky-50 dark:text-sky-200 dark:bg-sky-900/30" },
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
  pag?: LinhaDivergenciaPagamento;
}

const SITUACOES_PENDENTES: { key: SituacaoAcordo; label: string }[] = [
  { key: "falta_enviar", label: "Falta enviar" },
  { key: "falta_lancar", label: "Falta lançar" },
  { key: "diferente", label: "Lançado diferente" },
];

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
  const { clientesRegistry, refreshCollections, marcarAcordoEnviadoFinanceiro, estornarPagamento, acordoConfiguracaoPadrao } =
    useCollection();
  // Correcao rapida do pagamento sem baixa (02/12).
  const [estornando, setEstornando] = useState<number | null>(null);
  const [motivoEstorno, setMotivoEstorno] = useState("");
  const [gravandoPag, setGravandoPag] = useState<number | null>(null);
  const [divs, setDivs] = useState<LinhaDivergenciaCancelamento[] | null>(null);
  const [acordos, setAcordos] = useState<AcordoNovo[] | null>(null);
  const [pags, setPags] = useState<LinhaDivergenciaPagamento[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [secao, setSecao] = useState<"pendentes" | "resolvidos">("pendentes");
  // Filtros de marcar varios: guardam o que foi DESMARCADO (vazio = todos).
  const [semTipos, setSemTipos] = useState<Set<string>>(
    () => new Set(tipoInicial ? TIPOS.map((t) => t.key).filter((k) => k !== tipoInicial) : []),
  );
  const [semSituacoes, setSemSituacoes] = useState<Set<string>>(new Set());
  const [busca, setBusca] = useState("");
  const [semPessoas, setSemPessoas] = useState<Set<string>>(new Set());
  const [pagina, setPagina] = useState(1);
  const [reabrindo, setReabrindo] = useState<number | null>(null);
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [marcando, setMarcando] = useState<string | null>(null);
  const [acordoAberto, setAcordoAberto] = useState<string | null>(null);
  // Baixar varios acordos em PDF (30/12).
  const [baixandoPdf, setBaixandoPdf] = useState<{ feitos: number; total: number } | null>(null);
  const { baixarTermos } = useTermosAcordo();
  const ficha = useFichaCliente({ incluirQuitados: true });

  const carregar = useCallback(async () => {
    setErro(null);
    const [d, a, p] = await Promise.allSettled([
      carregarDivergenciasCancelamento(),
      listarAcordosNovos(),
      carregarDivergenciasPagamento(),
    ]);
    if (p.status === "fulfilled") setPags(p.value);
    else {
      // Antes do db push a funcao nao existe: o resto do painel segue.
      const code = (p.reason as { code?: string } | null)?.code;
      if (code !== "PGRST202" && code !== "42883") {
        console.error("Erro ao carregar pagamentos sem baixa:", p.reason);
        setErro(mensagemErroDivergencia(p.reason));
      }
      setPags([]);
    }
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
          desde: acordoEsperaDesde(a),
          valor: a.valorNegociado,
          pendente: acordoPendente(a),
          acordo: a,
        }),
      ),
      ...(pags ?? []).map(
        (l): Item => ({
          key: `p:${l.id_parcela}`,
          tipo: "pagamento",
          documento: l.documento ?? "",
          cliente: l.cliente,
          quem: l.registrado_por ?? "—",
          // Dia do pagamento no app (meio-dia: nao vira a vespera no fuso).
          desde: l.pago_no_app_em ? `${l.pago_no_app_em}T12:00:00` : l.em_aberto_desde,
          valor: l.resolvido_em ? Math.max(0, Number(l.recebido_app) - Number(l.recebido_erp)) : faltaBaixarNaLoja(l),
          // Estornado no app ja sai (o recebido atual alcancou a loja).
          pendente: !l.resolvido_em && faltaBaixarNaLoja(l) > 0,
          pag: l,
        }),
      ),
    ],
    [divs, acordos, pags],
  );

  const pendentes = useMemo(
    () => itens.filter((i) => i.pendente).sort((a, b) => a.desde.localeCompare(b.desde)),
    [itens],
  );
  const resolvidos = useMemo(
    () => itens.filter((i) => !i.pendente).sort((a, b) => b.desde.localeCompare(a.desde)),
    [itens],
  );

  const identificar = useCallback(
    (i: Item) =>
      identificarCliente(
        clientesRegistry.get(i.documento),
        i.cliente ?? (i.documento || "Cliente sem cadastro"),
      ),
    [clientesRegistry],
  );
  const casaBusca = useCallback(
    (i: Item) => {
      const t = busca.trim().toLowerCase();
      if (!t) return true;
      const c = identificar(i);
      return (
        [i.cliente ?? "", c.principal, ...c.outros].some((n) => n.toLowerCase().includes(t)) ||
        c.codigos.some((x) => x.codigo === t) ||
        documentoCombina(i.documento, busca)
      );
    },
    [busca, identificar],
  );
  const listaSecao = secao === "pendentes" ? pendentes : resolvidos;
  // A quantidade de cada opcao segue a busca e o outro filtro.
  const opcoesTipo = useMemo(() => {
    const base = listaSecao.filter((i) => casaBusca(i) && !semPessoas.has(i.quem));
    return TIPOS.map((t) => ({
      id: t.key,
      nome: t.label,
      qtd: base.filter((i) => i.tipo === t.key).length,
    }));
  }, [listaSecao, casaBusca, semPessoas]);
  // Todas as pessoas das duas secoes: a lista nao muda ao trocar de secao.
  const opcoesPessoa = useMemo(() => {
    const qtd = new Map(
      contarPorCobrador(
        listaSecao.filter((i) => casaBusca(i) && !semTipos.has(i.tipo)),
        (i) => i.quem,
      ),
    );
    return Array.from(new Set(itens.map((i) => i.quem)))
      .map((n) => ({ id: n, nome: n === "—" ? "Sem nome registrado" : n, qtd: qtd.get(n) ?? 0 }))
      .sort((a, b) => b.qtd - a.qtd || a.nome.localeCompare(b.nome, "pt-BR"));
  }, [itens, listaSecao, casaBusca, semTipos]);
  const semSituacao = useMemo(
    () =>
      listaSecao.filter(
        (i) => casaBusca(i) && !semTipos.has(i.tipo) && !semPessoas.has(i.quem),
      ),
    [listaSecao, casaBusca, semTipos, semPessoas],
  );
  // Situacao do acordo: so com o tipo Acordo sozinho, nos pendentes.
  const filtraSituacao =
    secao === "pendentes" && TIPOS.every((t) => semTipos.has(t.key) === (t.key !== "acordo"));
  const filtrados = useMemo(
    () =>
      filtraSituacao
        ? semSituacao.filter((i) => !i.acordo || !semSituacoes.has(i.acordo.situacao))
        : semSituacao,
    [semSituacao, filtraSituacao, semSituacoes],
  );
  const temFiltro =
    !!busca.trim() ||
    semTipos.size > 0 ||
    semPessoas.size > 0 ||
    (filtraSituacao && semSituacoes.size > 0);
  const limparFiltros = () => {
    setBusca("");
    setSemTipos(new Set());
    setSemPessoas(new Set());
    setSemSituacoes(new Set());
  };
  const comAcordo = useMemo(() => filtrados.filter((i) => i.acordo), [filtrados]);
  const selecao = useSelecaoLista(comAcordo, (i) => i.key);
  const acordosMarcados = selecao.marcados.flatMap((i) => (i.acordo ? [i.acordo] : []));
  useEffect(() => setPagina(1), [busca, semPessoas, semTipos, secao, semSituacoes, selecao.ativa]);
  // Na selecao so aparecem acordos: pagamento e cancelamento nao tem PDF, e a
  // primeira pagina podia vir so com eles (30/12).
  const visiveis = selecao.ativa ? comAcordo : filtrados;
  const itensExcel = selecao.ativa ? selecao.marcados : filtrados;
  const paginaItens = visiveis.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  /** Excel com todos os itens filtrados (nao so a pagina na tela). */
  const baixarExcel = () =>
    excelAppSistemaLoja(
      itensExcel.map((i) => ({ ...i, cliente: identificar(i) })),
      secao,
    );

  /** Termo de Acordo: 1 = PDF; varios = um .zip com um PDF por acordo. */
  const baixarPdfs = async (lista: AcordoNovo[], daSelecao = false) => {
    if (!lista.length || baixandoPdf) return;
    setErro(null);
    setAviso(null);
    setBaixandoPdf({ feitos: 0, total: lista.length });
    try {
      const falhas = await baixarTermos(
        lista.map((a) => a.id),
        (feitos) => setBaixandoPdf({ feitos, total: lista.length }),
      );
      if (falhas.length)
        setErro(
          `Não foi possível gerar o PDF de: ${lista
            .filter((a) => falhas.includes(a.id))
            .map((a) => a.clienteNome ?? a.clienteDocumento)
            .join(", ")}.`,
        );
      // Continua marcado so o que falhou, para tentar de novo.
      if (daSelecao) {
        if (falhas.length) selecao.manter(falhas.map((id) => `a:${id}`));
        else selecao.sair();
      }
    } catch (e) {
      console.error("Erro ao baixar os acordos:", e);
      setErro("Não foi possível baixar os acordos.");
    } finally {
      setBaixandoPdf(null);
    }
  };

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

  /** WhatsApp do financeiro com o acordo; o 1o envio fica registrado. */
  const mandarAoFinanceiro = async (i: Item, a: AcordoNovo) => {
    const texto = textoAcordoFinanceiro(a, identificar(i), !!a.enviadoFinanceiroEm);
    const numero = acordoConfiguracaoPadrao?.whatsappFinanceiro ?? "";
    let copiado = false;
    if (numero) abrirWhatsApp(numero, texto);
    else {
      try {
        await navigator.clipboard.writeText(texto);
        copiado = true;
      } catch {
        // sem permissao de area de transferencia
      }
      if (!copiado) {
        setErro("Cadastre o WhatsApp do financeiro em Configurações › Acordos.");
        return;
      }
    }
    if (!a.enviadoFinanceiroEm) await marcarEnviado(a);
    if (copiado)
      setAviso(
        "Mensagem copiada: cole na conversa do financeiro. Para abrir direto, cadastre o WhatsApp dele em Configurações › Acordos.",
      );
  };

  const textoPedidoBaixa = (l: LinhaDivergenciaPagamento) =>
    [
      "*Baixa pendente no sistema da loja*",
      `Cliente: ${l.cliente ?? "—"}${l.documento ? ` (${l.documento})` : ""}`,
      `Loja: ${l.nome_da_loja ?? "—"}`,
      `Venda ${l.venda ?? "—"}${l.parcela != null ? `, parcela ${l.parcela}` : ""}`,
      `Recebido pelo app: ${formatCurrency(Number(l.recebido_app_atual))}${
        l.pago_no_app_em ? ` em ${l.pago_no_app_em.split("-").reverse().join("/")}` : ""
      }${l.forma_pagamento ? ` (${l.forma_pagamento}` : ""}${
        l.registrado_por ? `${l.forma_pagamento ? ", " : " ("}${l.registrado_por})` : l.forma_pagamento ? ")" : ""
      }`,
      `Baixado na loja: ${formatCurrency(Number(l.recebido_erp))}${l.status_erp ? ` (${l.status_erp})` : ""}`,
      `*Falta baixar: ${formatCurrency(faltaBaixarNaLoja(l))}*`,
    ].join("\n");

  const pedirBaixa = async (l: LinhaDivergenciaPagamento) => {
    const texto = textoPedidoBaixa(l);
    const numero = acordoConfiguracaoPadrao?.whatsappFinanceiro ?? "";
    if (numero) abrirWhatsApp(numero, texto);
    else {
      try {
        await navigator.clipboard.writeText(texto);
      } catch {
        // sem permissao de area de transferencia: segue so marcando
      }
    }
    setGravandoPag(l.id_parcela);
    setErro(null);
    try {
      await marcarDivergenciaPagamentoEnviada(l.id_parcela);
      setAviso(
        numero
          ? `Pedido de baixa enviado ao financeiro (${l.cliente ?? l.documento}).`
          : "Mensagem copiada: cadastre o WhatsApp do financeiro na configuração do acordo para abrir direto. Marcado como enviado.",
      );
      await carregar();
    } catch (e) {
      setErro(mensagemErroDivergencia(e));
    } finally {
      setGravandoPag(null);
    }
  };

  const confirmarEstorno = async (l: LinhaDivergenciaPagamento) => {
    const valor = estornoRapido(l);
    if (!valor || !l.pagamento_id || !motivoEstorno.trim()) return;
    setGravandoPag(l.id_parcela);
    setErro(null);
    try {
      await estornarPagamento({ pagamentoId: l.pagamento_id, valor, motivo: motivoEstorno.trim() });
      setAviso(`Estorno de ${formatCurrency(valor)} registrado (${l.cliente ?? l.documento}).`);
      setEstornando(null);
      setMotivoEstorno("");
      await Promise.all([carregar(), refreshCollections()]);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível estornar.");
    } finally {
      setGravandoPag(null);
    }
  };

  // ---- cards ----
  const pendCanc = pendentes.filter((i) => i.tipo === "cancelamento");
  const pendCancAtrasados = pendCanc.filter((i) => diasDesde(i.desde) > DIAS_DIVERGENCIA_ATRASADA).length;
  const pendAcordos = pendentes.filter((i) => i.tipo === "acordo");
  const nSituacao = (s: SituacaoAcordo) =>
    pendAcordos.filter((i) => i.acordo?.situacao === s).length;
  const pendLancarAtrasados = pendAcordos.filter(
    (i) => i.acordo?.situacao === "falta_lancar" && diasDesde(i.desde) > DIAS_ACORDO_ATRASADO,
  ).length;
  const resCanc = resolvidos.filter((i) => i.tipo === "cancelamento").length;
  const resAcordos = resolvidos.filter((i) => i.tipo === "acordo").length;
  const pendPags = pendentes.filter((i) => i.tipo === "pagamento");
  const pendPagsAtrasados = pendPags.filter((i) => diasDesde(i.desde) > DIAS_PAGAMENTO_ATRASADO).length;
  const resPags = resolvidos.filter((i) => i.tipo === "pagamento").length;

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
    if (i.pag) {
      const l = i.pag;
      if (l.resolvido_em)
        return (
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400">
            loja baixou em {dataBR(l.resolvido_em)}
          </span>
        );
      if (!i.pendente)
        return (
          <span className="text-[11px] text-emerald-700 dark:text-emerald-400">corrigido no app</span>
        );
      return (
        <span className="flex flex-col items-end gap-0.5">
          {l.enviado_loja_em && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
              <Send className="h-3 w-3" />
              pedido à loja {formatDate(l.enviado_loja_em)}
            </span>
          )}
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            dias > DIAS_PAGAMENTO_ATRASADO
              ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
              : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
          }`}
        >
          sem baixa há {dias} {dias === 1 ? "dia" : "dias"}
        </span>
        </span>
      );
    }
    const a = i.acordo!;
    if (a.status !== "ativo")
      return <span className="text-[11px] text-gray-500">{a.status}</span>;
    if (a.situacao === "lancado")
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-700 dark:text-green-300">
          <CheckCircle2 className="h-3 w-3" />
          lançado{a.sistemas.length ? ` no ${nomesSistemas(a.sistemas)}`.replace("no SSÓtica", "na SSÓtica") : ""}
          {a.lancadoEm ? ` ${formatDate(a.lancadoEm)}` : ""}
        </span>
      );
    if (a.situacao === "sem_conferencia")
      return <span className="text-[11px] text-gray-500">sem conferência automática</span>;
    const vermelho =
      a.situacao === "diferente" ||
      (a.situacao === "falta_lancar" && dias > DIAS_ACORDO_ATRASADO);
    const quanto = `${dias} ${dias === 1 ? "dia" : "dias"}`;
    return (
      <span className="flex flex-col items-end gap-0.5">
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            vermelho
              ? "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300"
              : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-200"
          }`}
        >
          {a.situacao === "falta_enviar"
            ? `falta enviar · ${quanto}`
            : a.situacao === "falta_lancar"
              ? `falta lançar · ${quanto}`
              : "lançado diferente"}
        </span>
        {a.situacao === "falta_lancar" && (
          <span className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
            {a.enviadoFinanceiroEm
              ? `enviado ${diaDoInstante(a.enviadoFinanceiroEm)}`
              : "envio não registrado"}
            {a.sistemasFaltando.length ? ` · ${nomesSistemas(a.sistemasFaltando)}` : ""}
          </span>
        )}
      </span>
    );
  };

  const carregando = divs === null || acordos === null || pags === null;

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-200 dark:border-dark-border p-4 lg:p-5 space-y-4">
      <div>
        <h2 className="text-xl lg:text-2xl font-bold text-gray-900 dark:text-dark-text flex items-center">
          <GitCompareArrows className="h-5 w-5 lg:h-6 lg:w-6 mr-2 text-indigo-600 flex-shrink-0" />
          App × Sistema da loja
        </h2>
        <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
          O que foi feito no app e ainda falta aparecer no sistema da loja:
          venda cancelada que o ERP não cancelou, acordo que o financeiro não
          lançou e pagamento que a loja não baixou.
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
                { label: "Acordos: falta enviar", value: String(nSituacao("falta_enviar")) },
                {
                  label: "Acordos: falta lançar",
                  value:
                    pendLancarAtrasados > 0
                      ? `${nSituacao("falta_lancar")} (${pendLancarAtrasados} há +${DIAS_ACORDO_ATRASADO} dias)`
                      : String(nSituacao("falta_lancar")),
                },
                { label: "Acordos: lançado diferente", value: String(nSituacao("diferente")) },
                {
                  label: "Pagamentos sem baixa",
                  value:
                    pendPagsAtrasados > 0
                      ? `${pendPags.length} (${pendPagsAtrasados} há +${DIAS_PAGAMENTO_ATRASADO} dias)`
                      : String(pendPags.length),
                },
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
                { label: "Acordos", value: String(resAcordos), tone: "green" },
                { label: "Pagamentos (últimos 30 dias)", value: String(resPags), tone: "green" },
              ]}
              compact
              onClick={() => setSecao("resolvidos")}
              hint="Mostrar esta lista"
            />
          </div>

          <div className="space-y-2">
            <CampoBusca valor={busca} onChange={setBusca} placeholder="Buscar por nome, CPF/CNPJ ou código" />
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
              {filtraSituacao && (
                <FiltroMultiplo
                  opcoes={SITUACOES_PENDENTES.map((s) => ({
                    id: s.key,
                    nome: s.label,
                    qtd: semSituacao.filter((i) => i.acordo?.situacao === s.key).length,
                  }))}
                  excluidos={semSituacoes}
                  onChange={setSemSituacoes}
                  textos={{
                    todos: "Todas as situações",
                    nenhum: "Nenhuma situação",
                    plural: "situações",
                  }}
                  pilula={{
                    icone: <Hourglass className="h-3 w-3" />,
                    classe: pilulaMenu(semSituacoes.size > 0),
                  }}
                />
              )}
              <FiltroMultiplo
                opcoes={opcoesPessoa}
                excluidos={semPessoas}
                onChange={setSemPessoas}
                textos={{ todos: "Todas as pessoas", nenhum: "Nenhuma pessoa", plural: "pessoas" }}
                pilula={{
                  icone: <Users className="h-3 w-3" />,
                  classe: pilulaMenu(semPessoas.size > 0),
                }}
              />
              {temFiltro && (
                <BotaoLimparFiltros onClick={limparFiltros} />
              )}
              <div className="ml-auto flex items-center gap-1.5">
              {selecao.ativa ? (
                  <button
                    type="button"
                    onClick={() => void baixarPdfs(acordosMarcados, true)}
                    disabled={!!baixandoPdf || acordosMarcados.length === 0}
                    title={
                      acordosMarcados.length === 0
                        ? "Clique nos acordos da lista para selecionar"
                        : "Baixa os acordos selecionados (vários vêm juntos num arquivo .zip)"
                    }
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-teal-600 px-3 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    {baixandoPdf ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <FileDown className="h-4 w-4" />
                    )}
                    {baixandoPdf
                      ? `Gerando ${baixandoPdf.feitos}/${baixandoPdf.total}`
                      : `Baixar selecionados (${acordosMarcados.length})`}
                  </button>
              ) : (
                comAcordo.length > 0 && (
                  <MenuSelecionar
                    rotulo="Acordos PDF"
                    titulo="Baixar acordos em PDF"
                    icone={
                      baixandoPdf ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <FileDown className="h-4 w-4 text-red-600 dark:text-red-400" />
                      )
                    }
                    total={comAcordo.length}
                    disabled={!!baixandoPdf}
                    onIniciar={selecao.iniciar}
                  />
                )
              )}
              <BotaoExcel
                total={itensExcel.length}
                selecionando={selecao.ativa}
                onClick={baixarExcel}
              />
              {selecao.ativa && (
                <BotaoSairSelecao onClick={selecao.sair} disabled={!!baixandoPdf} />
              )}
              </div>
            </div>
          </div>
          {ficha.falhou && (
            <div className="text-xs text-amber-700 dark:text-amber-400">
              Não foi possível abrir a ficha deste cliente.
            </div>
          )}

          {visiveis.length === 0 ? (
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
                const pg = i.pag;
                const erp = l?.erp ? ERP_LABEL[l.erp] ?? l.erp : "ERP";
                return (
                  <div
                    key={i.key}
                    onClickCapture={selecao.cliqueLinha(i.key, !!baixandoPdf)}
                    className={`px-3 py-3 space-y-1.5 ${selecao.classeLinha(i.key)}`}
                  >
                    <div className="flex items-start gap-2.5">
                    {selecao.ativa && (
                      <MarcaSelecao
                        className="mt-0.5"
                        marcado={selecao.marcado(i.key)}
                        titulo="Marcar para baixar o PDF"
                        onChange={() => selecao.alternar(i.key)}
                      />
                    )}
                    <div className="min-w-0 flex-1 flex flex-col lg:flex-row lg:items-start gap-2 lg:gap-4">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <ClienteIdentificado
                          cliente={identificar(i)}
                          documento={i.documento}
                          selo={seloTipo(i.tipo)}
                          onAbrir={() => ficha.abrir(i.documento)}
                          abrindo={ficha.pendente === i.documento}
                        />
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
                        {pg && (
                          <div className="text-xs text-gray-600 dark:text-dark-text-secondary space-y-0.5">
                            <div>
                              {pg.erp === "ssotica" ? "Venda" : "Título"} {pg.venda ?? "—"}
                              {pg.parcela != null ? ` · parcela ${pg.parcela}` : ""}
                              {pg.nome_da_loja ? ` · ${pg.nome_da_loja}` : ""}
                              {pg.valor_original != null ? ` · valor ${formatCurrency(Number(pg.valor_original))}` : ""}
                            </div>
                            <div>
                              <span className="font-medium text-gray-900 dark:text-dark-text">App:</span>{" "}
                              recebeu {formatCurrency(Number(pg.recebido_app))}
                              {pg.pago_no_app_em ? ` em ${pg.pago_no_app_em.split("-").reverse().join("/")}` : ""}
                              {pg.registrado_por ? ` por ${pg.registrado_por}` : ""}
                              {pg.forma_pagamento ? ` (${pg.forma_pagamento})` : ""}
                            </div>
                            <div>
                              <span className="font-medium text-gray-900 dark:text-dark-text">
                                {ERP_LABEL[pg.erp] ?? pg.erp}:
                              </span>{" "}
                              {pg.resolvido_em ? (
                                <span className="text-emerald-700">baixou em {dataBR(pg.resolvido_em)}</span>
                              ) : (
                                <span className="text-red-700">
                                  {pg.status_erp ?? "sem status"}
                                  {Number(pg.recebido_erp) > 0
                                    ? `, recebido ${formatCurrency(Number(pg.recebido_erp))}`
                                    : ", nada recebido"}{" "}
                                  · conferido {dataHoraBR(pg.conferido_em)}
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                        {a && (
                          <div className="text-xs text-gray-600 dark:text-dark-text-secondary">
                            {a.autorNome}
                            {a.autorTipo && ` · ${USER_TYPE_LABELS[a.autorTipo as UserType] ?? a.autorTipo}`} · feito em{" "}
                            {diaDoInstante(a.criadoEm)} · {a.numeroParcelas}{" "}
                            {a.numeroParcelas === 1 ? "parcela" : "parcelas"} ·{" "}
                            <button
                              onClick={() => setAcordoAberto(a.id)}
                              className="inline-flex items-center gap-1 align-middle font-medium text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              ver acordo
                            </button>
                            <button
                              onClick={() => void baixarPdfs([a])}
                              disabled={!!baixandoPdf}
                              title="Baixar o PDF deste acordo"
                              aria-label="Baixar o PDF deste acordo"
                              className="ml-2 inline-flex items-center align-middle text-blue-700 dark:text-blue-400 hover:text-blue-900 disabled:opacity-50"
                            >
                              <FileDown className="h-4 w-4" />
                            </button>
                            {a.situacao === "diferente" &&
                              a.divergencias.map((d) => (
                                <div key={d} className="text-red-700 dark:text-red-300">
                                  {d}
                                </div>
                              ))}
                          </div>
                        )}
                      </div>
                      <div className="flex lg:flex-col items-center lg:items-end gap-3 lg:gap-1 flex-shrink-0 lg:min-w-[10rem]">
                        <div className="text-sm font-semibold text-gray-900 dark:text-dark-text whitespace-nowrap">
                          {formatCurrency(i.valor)}
                          {l && <span className="ml-1 text-xs font-normal text-gray-500">em aberto</span>}
                          {pg && <span className="ml-1 text-xs font-normal text-gray-500">a baixar</span>}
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
                            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reabrir no app
                          </button>
                        )}
                        {pg && i.pendente && estornando !== pg.id_parcela && (
                          <>
                            <button
                              onClick={() => void pedirBaixa(pg)}
                              disabled={gravandoPag === pg.id_parcela}
                              title="O app está certo: manda ao financeiro o pedido de baixa na loja (WhatsApp) e marca o envio"
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                            >
                              {gravandoPag === pg.id_parcela ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                              {pg.enviado_loja_em ? "Pedir de novo" : "Pedir baixa à loja"}
                            </button>
                            {estornoRapido(pg) > 0 ? (
                              <button
                                onClick={() => {
                                  setEstornando(pg.id_parcela);
                                  setMotivoEstorno(
                                    `Loja recebeu ${formatCurrency(Number(pg.recebido_erp))}: estorno da diferença lançada no app (App × Sistema da loja).`,
                                  );
                                }}
                                title="O app está errado: estorna no app só a diferença, neste pagamento"
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                              >
                                <Undo2 className="h-3.5 w-3.5" />
                                Estornar {formatCurrency(estornoRapido(pg))}
                              </button>
                            ) : (
                              <button
                                onClick={() => ficha.abrir(i.documento)}
                                title="O pagamento não dá para estornar direto daqui (já estornado ou dividido em várias parcelas): corrija pela Ficha › Corrigir pagamento"
                                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg"
                              >
                                <UserRound className="h-3.5 w-3.5" />
                                Abrir ficha
                              </button>
                            )}
                          </>
                        )}
                        {a && i.pendente && a.situacao !== "diferente" && (
                          <button
                            onClick={() => void mandarAoFinanceiro(i, a)}
                            disabled={marcando === a.id}
                            title="Abre o WhatsApp do financeiro com os dados do acordo"
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                          >
                            <Send className="h-3.5 w-3.5" />
                            {a.situacao === "falta_enviar" ? "Enviar" : "Cobrar financeiro"}
                          </button>
                        )}
                        {a && i.pendente && a.situacao === "falta_enviar" && (
                          <button
                            onClick={() => void marcarEnviado(a)}
                            disabled={marcando === a.id}
                            title="Já foi enviado por outro meio: só registra"
                            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-semibold text-gray-700 dark:text-dark-text hover:bg-gray-50 dark:hover:bg-dark-bg disabled:opacity-50"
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
                    </div>

                    {pg && estornando === pg.id_parcela && (
                      <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/10 p-3 space-y-2">
                        <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                          Estornar {formatCurrency(estornoRapido(pg))} do pagamento de{" "}
                          {pg.registrado_por ?? "—"}? A parcela fica com {formatCurrency(Number(pg.recebido_erp))}, igual à loja.
                        </p>
                        <textarea
                          value={motivoEstorno}
                          onChange={(e) => setMotivoEstorno(e.target.value)}
                          rows={2}
                          className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-2.5 py-1.5 text-sm text-gray-900 dark:text-dark-text"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => {
                              setEstornando(null);
                              setMotivoEstorno("");
                            }}
                            className="rounded-lg border border-gray-200 dark:border-dark-border px-3 py-1.5 text-xs font-medium text-gray-700 dark:text-dark-text"
                          >
                            Cancelar
                          </button>
                          <button
                            disabled={!motivoEstorno.trim() || gravandoPag === pg.id_parcela}
                            onClick={() => void confirmarEstorno(pg)}
                            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-40"
                          >
                            {gravandoPag === pg.id_parcela ? "Estornando…" : "Sim, estornar"}
                          </button>
                        </div>
                      </div>
                    )}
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
          <Pagination page={pagina} total={visiveis.length} perPage={POR_PAGINA} onChange={setPagina} />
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
