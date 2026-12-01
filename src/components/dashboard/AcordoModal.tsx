import React, { useEffect, useMemo, useRef, useState } from "react";
import { invalidarHistoricoCliente } from "../../utils/cacheHistoricoCliente";
import QRCode from "qrcode";
import {
  X,
  Save,
  AlertCircle,
  Plus,
  Trash2,
  Copy,
  CheckCircle2,
  QrCode,
  FileDown,
  MessageCircle,
  Hourglass,
  Send,
} from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  formatCurrency,
  formatDate,
  calculateOverdueDays,
} from "../../utils/formatters";
import { todayLocalStr } from "../../config/visitStatus";
import {
  DescontoBase,
  encargoDoTituloAcordo,
  lojasDosTitulos,
  TituloAberto,
  titulosAbertosDoCliente,
} from "../../filters/acordoCalculo";
import { ClientGroup } from "../../types";
import { gerarPixCopiaECola } from "../../utils/pix";
import { resolverCredorAcordo } from "../../utils/credorAcordo";
import { nomeCurtoLoja } from "../../config/lojas";
import {
  nomeJuridicoCliente,
  razaoSocialDistinta,
} from "../../utils/clienteNome";
import { abrirWhatsApp } from "../../utils/whatsapp";
import {
  buscarPedidoDescontoAcordo,
  liberacaoAcordoVigente,
  pedirDescontoAcordo,
  PedidoDescontoAcordo,
} from "../../services/pedidosDesconto";
import {
  gerarTermoAcordoPdf,
  nomeArquivoTermoAcordo,
  gerarResumoAcordoPdf,
  nomeArquivoResumoAcordo,
} from "../../utils/termoAcordo";

interface AcordoModalProps {
  client: ClientGroup;
  onClose: () => void;
  onSuccess: () => void;
  /** Gestor: acordo em nome do cobrador da carteira (null/ausente = de
   * quem esta logado). */
  emNomeDe?: string | null;
  /** Vindo da "Simular acordo" (01/12): abre ja preenchido com a loja, os
   * titulos, o desconto, a entrada e o cronograma simulados. */
  simulacao?: SimulacaoAcordo | null;
}

export interface SimulacaoAcordo {
  loja: string;
  titulos: number[];
  descontoPercentual: number;
  /** Sobre o que o desconto incide (externo: so multa e juros). */
  descontoBase?: DescontoBase;
  /** Tudo foi escolhido na simulacao (01/12, todos os perfis) -- abre direto
   * na forma de pagamento e "Voltar" ali fecha (volta para a simulacao). */
  travada?: boolean;
  /** Desconto acima do maximo de quem simula: abre na etapa do desconto,
   * onde se pede a liberacao ao gestor. */
  pedirLiberacao?: boolean;
  /** Parcela 1 = entrada (hoje); valor em reais. */
  parcelas: { numero: number; valor: number; data: string }[];
}

interface ParcelaDraft {
  numero: number;
  valor: string;
  data: string;
}


type Etapa = 1 | 2 | 3 | 4 | 5;

const ETAPAS: { numero: Etapa; label: string }[] = [
  { numero: 1, label: "Títulos" },
  { numero: 2, label: "Encargos" },
  { numero: 3, label: "Parcelas" },
  { numero: 4, label: "Pagamento" },
  { numero: 5, label: "Entrada" },
];

const FORMAS_PAGAMENTO_PARCELAS = [
  "Boleto",
  "Pix",
  "Dinheiro",
  "Cartão de crédito",
  "Cartão de débito",
  "Transferência",
];

/** Soma dois dias YYYY-MM-DD evitando problema de fuso (ver todayLocalStr). */
const addDaysLocal = (dateStr: string, days: number): string => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
};

const AcordoModal: React.FC<AcordoModalProps> = ({
  client,
  onClose,
  onSuccess,
  emNomeDe,
  simulacao,
}) => {
  const {
    criarAcordo,
    acordoConfiguracaoPadrao,
    cadastroCredor,
    fetchAcordoDetalhe,
    registrarPagamentoAcordo,
    clientesRegistry,
    marcarAcordoEnviadoFinanceiro,
  } = useCollection();
  const { user } = useAuth();

  // Documento juridico (Termo / resumo) sai em nome da razao social do
  // CPF/CNPJ; a tela segue mostrando o nome fantasia.
  const razaoSocialCadastro =
    clientesRegistry.get(client.document)?.razao_social ?? null;
  const nomeDevedor = nomeJuridicoCliente(razaoSocialCadastro, client.client);
  const razaoSocial = razaoSocialDistinta(razaoSocialCadastro, client.client);

  const titulosEmAberto = useMemo<TituloAberto[]>(
    () => titulosAbertosDoCliente(client, calculateOverdueDays),
    [client],
  );

  // Um acordo por loja (item 91, decisão de 24/11): cada loja tem seu Pix e
  // seu CNPJ, então o acordo só junta títulos de uma loja. Cliente com
  // títulos em mais de uma escolhe a loja; abre na de maior saldo.
  const lojasDoCliente = useMemo(
    () => lojasDosTitulos(titulosEmAberto),
    [titulosEmAberto],
  );
  const [lojaAcordo, setLojaAcordo] = useState<string>(
    () => simulacao?.loja ?? lojasDoCliente[0]?.loja ?? "",
  );
  const titulosDaLoja = useMemo(
    () => titulosEmAberto.filter((t) => (t.loja ?? "") === lojaAcordo),
    [titulosEmAberto, lojaAcordo],
  );
  const credor = useMemo(
    () =>
      resolverCredorAcordo(cadastroCredor, lojaAcordo || null),
    [cadastroCredor, lojaAcordo],
  );

  const gruposPorVenda = useMemo(() => {
    const map = new Map<number, { saleLabel: string; titulos: TituloAberto[] }>();
    titulosDaLoja.forEach((t) => {
      const grupo = map.get(t.saleNumber);
      if (grupo) grupo.titulos.push(t);
      else map.set(t.saleNumber, { saleLabel: t.saleLabel, titulos: [t] });
    });
    return Array.from(map.entries()).map(([saleNumber, g]) => ({
      saleNumber,
      ...g,
    }));
  }, [titulosDaLoja]);

  const [selecionados, setSelecionados] = useState<Set<number>>(
    () =>
      new Set(simulacao?.titulos ?? titulosDaLoja.map((t) => t.collectionId)),
  );
  const trocarLojaAcordo = (loja: string) => {
    setLojaAcordo(loja);
    setSelecionados(
      new Set(
        titulosEmAberto
          .filter((t) => (t.loja ?? "") === loja)
          .map((t) => t.collectionId),
      ),
    );
  };
  const [numeroParcelas, setNumeroParcelas] = useState(() =>
    simulacao ? Math.max(simulacao.parcelas.length - 1, 1) : 2,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [aVencerPendentes, setAVencerPendentes] = useState<TituloAberto[]>([]);
  const [step, setStep] = useState<Etapa>(
    simulacao?.pedirLiberacao ? 2 : simulacao?.travada ? 4 : 1,
  );
  const descontoBase: DescontoBase = simulacao?.descontoBase ?? "total";
  // O botao "Criar Acordo" nasce na mesma posicao em que "Continuar" estava:
  // num toque rapido (ghost click/replay de touch em mobile) o clique que
  // avanca a etapa pode "vazar" pro botao novo que aparece no mesmo lugar,
  // criando o acordo sem o cobrador ter revisado as parcelas. Trava o submit
  // por um instante logo depois de entrar na etapa 2 pra absorver isso.
  const [step2Armado, setStep2Armado] = useState(false);

  // Padrao do gestor (Etapa 3a, config/AcordoConfiguracaoPadrao.tsx) como
  // ponto de partida -- editavel pelo cobrador na negociacao (decisao do
  // usuario em 2026-11-04: "deixar um padrao, mas editavel pelo cobrador
  // quando necessario"). Lido uma vez na abertura do modal: o modal e
  // remontado a cada abertura, entao nao precisa reagir a troca do padrao
  // enquanto o cobrador ja esta editando.
  const [multaPercentual, setMultaPercentual] = useState(() =>
    String(acordoConfiguracaoPadrao?.multaPercentual ?? 0),
  );
  const [jurosPercentualAm, setJurosPercentualAm] = useState(() =>
    String(acordoConfiguracaoPadrao?.jurosPercentualAm ?? 0),
  );
  const [descontoPercentual, setDescontoPercentual] = useState(() =>
    String(
      simulacao?.descontoPercentual ??
        acordoConfiguracaoPadrao?.descontoPadraoPercentual ??
        0,
    ),
  );
  const descontoMaximoConfig =
    acordoConfiguracaoPadrao?.descontoMaximoPercentual ?? 0;

  // Desconto acima do maximo (2026-11-24): o cobrador pede a liberacao ao
  // gestor; aprovada (3 dias), o maximo dele para este cliente passa a ser o
  // percentual liberado. O gestor nao tem limite. O criar_acordo confere de
  // novo no banco (migration 20261124000007).
  const isGestor = user?.type === "manager";
  const [pedidoLiberacao, setPedidoLiberacao] =
    useState<PedidoDescontoAcordo | null>(null);
  const [motivoLiberacao, setMotivoLiberacao] = useState("");
  const [enviandoLiberacao, setEnviandoLiberacao] = useState(false);
  const [erroLiberacao, setErroLiberacao] = useState("");
  const [liberacaoEnviada, setLiberacaoEnviada] = useState<number | null>(null);
  useEffect(() => {
    if (isGestor) return;
    let cancelado = false;
    buscarPedidoDescontoAcordo(client.document)
      .then((p) => {
        if (!cancelado) setPedidoLiberacao(p);
      })
      .catch((e) => {
        // Sem a migration aplicada o modal segue com o maximo da configuracao.
        console.error("Erro ao carregar liberação de desconto:", e);
      });
    return () => {
      cancelado = true;
    };
  }, [isGestor, client.document]);
  const percentualLiberado = liberacaoAcordoVigente(pedidoLiberacao);
  const descontoMaximoPercentual = isGestor
    ? Number.POSITIVE_INFINITY
    : Math.max(descontoMaximoConfig, percentualLiberado ?? 0);
  const pedidoLiberacaoEmAnalise = pedidoLiberacao?.decisao === null;
  const diasEntreParcelasPadrao = acordoConfiguracaoPadrao?.diasEntreParcelas ?? 30;
  const [formaPagamentoParcelas, setFormaPagamentoParcelas] = useState(
    FORMAS_PAGAMENTO_PARCELAS[0],
  );
  const [testemunha1Nome, setTestemunha1Nome] = useState("");
  const [testemunha1Cpf, setTestemunha1Cpf] = useState("");
  const [testemunha2Nome, setTestemunha2Nome] = useState("");
  const [testemunha2Cpf, setTestemunha2Cpf] = useState("");

  // Entrada via Pix (1a parcela) -- QR Code/copia-e-cola estatico gerado
  // localmente (decisao do usuario em 2026-11-04: sem gateway de
  // pagamento), confirmacao manual do cobrador antes do acordo ser criado
  // de fato.
  const [pixCopiaECola, setPixCopiaECola] = useState("");
  const [pixQrDataUrl, setPixQrDataUrl] = useState("");
  const [pixCopiado, setPixCopiado] = useState(false);
  const [entradaConfirmada, setEntradaConfirmada] = useState(false);

  const saldoSelecionado = useMemo(
    () =>
      titulosEmAberto
        .filter((t) => selecionados.has(t.collectionId))
        .reduce((sum, t) => sum + t.saldo, 0),
    [titulosEmAberto, selecionados],
  );

  /**
   * Multa/juros/desconto POR TITULO, proporcional aos dias de atraso de
   * cada um -- confirmado batendo com o modelo de Termo de Acordo do
   * usuario (multa % flat + juros simples % a.m. * dias/30). Titulo ainda
   * nao vencido (diasAtraso <= 0) nao acumula multa nem juros -- so entra
   * pelo saldo cheio. Estes valores sao o que vai congelado em
   * acordo_titulos (migration 20261104000003), nunca recalculados depois.
   */
  const titulosComEncargo = useMemo(() => {
    const multa = Number(multaPercentual) || 0;
    const juros = Number(jurosPercentualAm) || 0;
    const desconto = Number(descontoPercentual) || 0;
    return titulosEmAberto
      .filter((t) => selecionados.has(t.collectionId))
      .map((t) => ({
        ...t,
        ...encargoDoTituloAcordo(
          t.saldo,
          t.diasAtraso,
          multa,
          juros,
          desconto,
          descontoBase,
        ),
      }));
  }, [
    titulosEmAberto,
    selecionados,
    multaPercentual,
    jurosPercentualAm,
    descontoPercentual,
    descontoBase,
  ]);

  const totalNegociado = useMemo(
    () => titulosComEncargo.reduce((sum, t) => sum + t.totalFinal, 0),
    [titulosComEncargo],
  );

  const descontoDigitado = Number(descontoPercentual) || 0;
  // Externo com desconto so nos encargos: ate 50% e liberdade dele (01/12).
  const descontoExcede =
    descontoBase === "encargos" && user?.type === "collector"
      ? descontoDigitado > 50.001
      : descontoDigitado > descontoMaximoPercentual + 0.001;
  /** Saldo + multa + juros dos titulos marcados (sem o desconto). */
  const totalSemDesconto = useMemo(
    () =>
      titulosComEncargo.reduce(
        (sum, t) => sum + t.saldo + t.multaValor + t.jurosValor,
        0,
      ),
    [titulosComEncargo],
  );

  const enviarPedidoLiberacao = async () => {
    setErroLiberacao("");
    if (!motivoLiberacao.trim()) {
      setErroLiberacao("Explique ao gestor por que o desconto.");
      return;
    }
    if (!(descontoDigitado > 0 && descontoDigitado < 100)) {
      setErroLiberacao("Informe um desconto entre 0% e 100%.");
      return;
    }
    setEnviandoLiberacao(true);
    try {
      await pedirDescontoAcordo({
        documento: client.document,
        titulos: titulosComEncargo.map((t) => t.collectionId),
        percentual: descontoDigitado,
        valorBruto: Math.round(totalSemDesconto * 100) / 100,
        motivo: motivoLiberacao,
      });
      setError("");
      setLiberacaoEnviada(descontoDigitado);
    } catch (e) {
      setErroLiberacao(
        e instanceof Error ? e.message : "Falha ao enviar o pedido.",
      );
    } finally {
      setEnviandoLiberacao(false);
    }
  };

  // "numeroInicial" rotula a parcela (#2, #3... quando vem depois da
  // entrada, que e sempre #1); "offsetIntervalo" conta quantos intervalos
  // de diasEntreParcelasPadrao se passaram desde hoje pra vencimento --
  // sao coisas diferentes. A entrada ocupa o rotulo #1 mas NAO deve ocupar
  // um intervalo de vencimento (ela e paga hoje, via Pix) -- por isso as
  // demais parcelas recebem offsetIntervalo=1 pra 1a demais vencer em 1
  // intervalo (nao 2). Ver bug relatado: 1a parcela nascia 2 meses na
  // frente em vez de 1 porque o vencimento usava o rotulo (2) como se
  // fosse o intervalo.
  const gerarParcelas = (
    saldo: number,
    n: number,
    numeroInicial = 1,
    offsetIntervalo = numeroInicial,
  ): ParcelaDraft[] => {
    if (n < 1 || saldo <= 0) return [];
    const valorBase = Math.floor((saldo / n) * 100) / 100;
    const draft: ParcelaDraft[] = [];
    let acumulado = 0;
    for (let i = 0; i < n; i++) {
      const isLast = i === n - 1;
      const valor = isLast
        ? Math.round((saldo - acumulado) * 100) / 100
        : valorBase;
      acumulado += valor;
      draft.push({
        numero: numeroInicial + i,
        valor: valor.toFixed(2),
        data: addDaysLocal(
          todayLocalStr(),
          diasEntreParcelasPadrao * (offsetIntervalo + i),
        ),
      });
    }
    return draft;
  };

  // Entrada: campo proprio (nao mais derivado de parcelas[0]) -- e SEMPRE
  // uma linha a parte (parcela "numero 1"), paga HOJE via Pix na criacao,
  // nunca uma das N parcelas do cronograma (as "demais"). O valor da
  // entrada desconta do total ANTES de dividir -- a reducao fica espalhada
  // igualmente entre as N demais (igual um desconto aplicado no inicio da
  // conta). Em todo caso, entrada + soma das demais == total negociado.
  const [valorEntradaInput, setValorEntradaInput] = useState<string>(() => {
    if (simulacao?.parcelas[0]) return simulacao.parcelas[0].valor.toFixed(2);
    const base = gerarParcelas(totalNegociado, numeroParcelas);
    return base[0]?.valor ?? "0.00";
  });
  const valorEntrada = Math.max(0, parseFloat(valorEntradaInput) || 0);

  const montarParcelasComEntrada = (
    entrada: number,
    nParcelasInput: number,
  ): ParcelaDraft[] => {
    const entradaParcela: ParcelaDraft = {
      numero: 1,
      valor: Math.max(0, entrada).toFixed(2),
      data: todayLocalStr(),
    };
    const restante = Math.round((totalNegociado - entrada) * 100) / 100;
    return [entradaParcela, ...gerarParcelas(restante, nParcelasInput, 2, 1)];
  };

  // Parcelas sao geradas automaticamente a partir da entrada + total
  // negociado (saldo + multa + juros - desconto) — sem botao manual.
  // parcelasDirty marca que o usuario editou algo a mao (nas parcelas
  // depois da entrada); se a selecao de titulos, os encargos, a entrada ou
  // o numero de parcelas mudarem depois disso, as parcelas sao
  // recalculadas (nunca ficam desatualizadas) mas avisamos em vez de
  // descartar silenciosamente a edicao.
  const [parcelas, setParcelas] = useState<ParcelaDraft[]>(() =>
    simulacao
      ? simulacao.parcelas.map((p) => ({
          numero: p.numero,
          valor: p.valor.toFixed(2),
          data: p.data,
        }))
      : montarParcelasComEntrada(parseFloat(valorEntradaInput) || 0, numeroParcelas),
  );
  const [parcelasDirty, setParcelasDirty] = useState(false);
  const [recalcNotice, setRecalcNotice] = useState(false);
  const [mostrarTodasParcelas, setMostrarTodasParcelas] = useState(false);
  // "Data da 1a parcela" se refere a 1a das DEMAIS (parcelas[1]) -- a
  // entrada (parcelas[0]) e paga hoje via Pix, nao faz parte desse
  // espacamento.
  const [dataPrimeiraParcela, setDataPrimeiraParcela] = useState(
    () =>
      parcelas[1]?.data ?? addDaysLocal(todayLocalStr(), diasEntreParcelasPadrao),
  );
  // Ultimos valores que geraram as parcelas: so recalcula quando um deles
  // MUDA de fato (01/12: com "isFirstRender", o StrictMode rodava o efeito
  // duas vezes na abertura e jogava fora o cronograma vindo da simulacao).
  const baseParcelasRef = useRef({ totalNegociado, numeroParcelas, valorEntrada });
  const PARCELAS_VISIVEIS = 3;

  useEffect(() => {
    const base = baseParcelasRef.current;
    if (
      Math.abs(base.totalNegociado - totalNegociado) < 0.005 &&
      base.numeroParcelas === numeroParcelas &&
      Math.abs(base.valorEntrada - valorEntrada) < 0.005
    ) {
      return;
    }
    baseParcelasRef.current = { totalNegociado, numeroParcelas, valorEntrada };
    const novasParcelas = montarParcelasComEntrada(valorEntrada, numeroParcelas);
    setParcelas(novasParcelas);
    setDataPrimeiraParcela(
      novasParcelas[1]?.data ?? addDaysLocal(todayLocalStr(), diasEntreParcelasPadrao),
    );
    setRecalcNotice(parcelasDirty);
    setParcelasDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalNegociado, numeroParcelas, valorEntrada]);

  /** Recalcula as datas de todas as parcelas a partir da data escolhida pro
   * cobrador, mantendo o espacamento padrao entre elas — evita digitar
   * data por data quando só a data-base muda. */
  const aplicarDataBase = () => {
    if (!dataPrimeiraParcela) return;
    setParcelas((prev) =>
      prev.map((p, i) =>
        i === 0
          ? p
          : {
              ...p,
              data: addDaysLocal(
                dataPrimeiraParcela,
                diasEntreParcelasPadrao * (i - 1),
              ),
            },
      ),
    );
    setParcelasDirty(true);
    setRecalcNotice(false);
  };

  const toggleTitulo = (collectionId: number) => {
    setSelecionados((prev) => {
      const next = new Set(prev);
      if (next.has(collectionId)) next.delete(collectionId);
      else next.add(collectionId);
      return next;
    });
  };

  // Parcela 0 (entrada) nao se edita aqui -- o valor dela vem do campo
  // "Valor de entrada" acima, que já dispara o recalculo das demais.
  const updateParcela = (index: number, field: "valor" | "data", value: string) => {
    if (index === 0) return;
    setParcelas((prev) =>
      prev.map((p, i) => (i === index ? { ...p, [field]: value } : p)),
    );
    setParcelasDirty(true);
    setRecalcNotice(false);
  };

  const removerParcela = (index: number) => {
    if (index === 0) return;
    setParcelas((prev) =>
      prev.filter((_, i) => i !== index).map((p, i) => ({ ...p, numero: i + 1 })),
    );
    setParcelasDirty(true);
    setRecalcNotice(false);
  };

  const adicionarParcela = () => {
    setParcelas((prev) => {
      const last = prev[prev.length - 1];
      return [
        ...prev,
        {
          numero: prev.length + 1,
          valor: "0.00",
          data: last
            ? addDaysLocal(last.data, diasEntreParcelasPadrao)
            : addDaysLocal(todayLocalStr(), diasEntreParcelasPadrao),
        },
      ];
    });
    setParcelasDirty(true);
    setRecalcNotice(false);
  };

  const totalParcelas = useMemo(
    () => parcelas.reduce((sum, p) => sum + (parseFloat(p.valor) || 0), 0),
    [parcelas],
  );
  const totalBate = Math.abs(totalParcelas - totalNegociado) <= 0.01;

  // A entrada (parcelas[0]) ja tem campo proprio (caixa "Entrada" acima) --
  // nunca repete na lista "Demais parcelas". O valor/soma por tras continua
  // intacto (parcelas completo, incluindo a entrada, e o que vai pro
  // totalParcelas/criarAcordo).
  const demaisIndices = parcelas.map((_, i) => i).slice(1);

  // Depois de criar (cobrador, 01/12): tela "Acordo criado" que lembra de
  // mandar ao financeiro -- WhatsApp com o resumo, Termo para compartilhar
  // e "ja enviei". O gestor ve os acordos novos em Correcoes.
  const [criado, setCriado] = useState<{
    acordoId: string;
    resumo: string;
    pdf: Blob | null;
    nomePdf: string;
  } | null>(null);
  const [enviado, setEnviado] = useState(false);
  const [erroEnvio, setErroEnvio] = useState("");
  const whatsappFinanceiro = acordoConfiguracaoPadrao?.whatsappFinanceiro ?? "";
  const marcarEnviado = async () => {
    if (!criado) return;
    setErroEnvio("");
    try {
      await marcarAcordoEnviadoFinanceiro(criado.acordoId);
      setEnviado(true);
    } catch (e) {
      console.error("Erro ao marcar acordo como enviado:", e);
      setErroEnvio("Não foi possível registrar o envio. Tente de novo.");
    }
  };
  const enviarWhatsAppFinanceiro = () => {
    if (!criado) return;
    abrirWhatsApp(whatsappFinanceiro, criado.resumo);
    void marcarEnviado();
  };
  const podeCompartilharPdf =
    !!criado?.pdf &&
    typeof navigator !== "undefined" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({
      files: [new File([criado.pdf], criado.nomePdf, { type: "application/pdf" })],
    });
  const compartilharTermo = async () => {
    if (!criado?.pdf) return;
    try {
      await navigator.share({
        files: [new File([criado.pdf], criado.nomePdf, { type: "application/pdf" })],
        title: "Termo de Acordo",
        text: criado.resumo,
      });
      void marcarEnviado();
    } catch (e) {
      // Cancelar o compartilhamento tambem cai aqui: nao e erro.
      console.warn("Compartilhamento do Termo nao concluido:", e);
    }
  };

  const doCreateAcordo = async () => {
    setLoading(true);
    try {
      const acordo = await criarAcordo({
        clientDocument: client.document,
        titulos: titulosComEncargo.map((t) => ({
          collectionId: t.collectionId,
          saldoNoMomento: t.saldo,
          diasAtrasoNoMomento: t.diasAtraso,
          multaValor: t.multaValor,
          jurosValor: t.jurosValor,
          descontoValor: t.descontoValor,
        })),
        parcelas: parcelas.map((p) => ({
          numero: p.numero,
          valorParcela: parseFloat(p.valor),
          dataVencimento: p.data,
        })),
        multaPercentualAplicado: Number(multaPercentual) || 0,
        jurosPercentualAmAplicado: Number(jurosPercentualAm) || 0,
        descontoPercentualAplicado: Number(descontoPercentual) || 0,
        descontoBase,
        formaPagamentoParcelas,
        testemunha1Nome: testemunha1Nome.trim(),
        testemunha1Cpf: testemunha1Cpf.trim(),
        testemunha2Nome: testemunha2Nome.trim(),
        testemunha2Cpf: testemunha2Cpf.trim(),
        emNomeDe,
      });

      // Entrada (1a parcela) ja foi confirmada via Pix pelo cobrador antes
      // deste submit (gate da etapa 3) -- registra o pagamento pra ela
      // nascer paga, sem exigir um segundo passo manual no detalhe do
      // acordo. Nao interrompe o fluxo se falhar: o acordo em si ja foi
      // criado, o cobrador pode registrar o pagamento da 1a parcela pelo
      // detalhe do acordo depois.
      let pdfBlob: Blob | null = null;
      let parcelasCriadas: { numero: number; valor: number; data: string }[] =
        parcelas.map((p) => ({
          numero: p.numero,
          valor: parseFloat(p.valor) || 0,
          data: p.data,
        }));
      try {
        const detalhe = await fetchAcordoDetalhe(acordo.id);
        parcelasCriadas = detalhe.parcelas.map((p) => ({
          numero: p.numero,
          valor: p.valorParcela,
          data: p.dataVencimento,
        }));
        const parcelaEntrada = detalhe.parcelas.find((p) => p.numero === 1);
        if (parcelaEntrada) {
          await registrarPagamentoAcordo({
            acordoParcelaId: parcelaEntrada.id,
            valorPago: valorEntrada,
            dataPagamento: todayLocalStr(),
            notes: "Entrada via Pix confirmada manualmente pelo cobrador na criação do acordo.",
          });
        }

        // Termo de Acordo (PDF) -- gerado a partir dos mesmos dados
        // congelados (Etapa 3c). Nao interrompe o fluxo se falhar: o
        // cobrador ainda pode baixar depois pelo detalhe do acordo.
        const endereco = [
          [client.address, client.number].filter(Boolean).join(", "),
          client.complemento,
          client.neighborhood,
          client.cep ? `CEP: ${client.cep}` : "",
          [client.city, client.state].filter(Boolean).join("/"),
        ]
          .filter(Boolean)
          .join(", ");
        const pdf = await gerarTermoAcordoPdf({
          acordo,
          titulos: detalhe.titulos,
          parcelas: detalhe.parcelas,
          empresa: credor,
          devedor: {
            nome: nomeDevedor,
            documento: client.document,
            endereco: endereco || "endereço não informado",
          },
        });
        pdf.save(nomeArquivoTermoAcordo(acordo));
        pdfBlob = pdf.output("blob");
      } catch (posCriacaoErr) {
        console.error(
          "Acordo criado, mas falhou um passo posterior (pagamento da entrada ou Termo de Acordo):",
          posCriacaoErr,
        );
      }

      invalidarHistoricoCliente(client.document);
      if (isGestor) {
        onSuccess();
        return;
      }
      const demaisCriadas = parcelasCriadas.filter((p) => p.numero !== 1);
      const resumo = [
        `*Acordo novo* – ${client.client}`,
        `CPF/CNPJ: ${client.document}`,
        lojaAcordo ? `Loja: ${lojaAcordo}` : "",
        `Cobrador: ${user?.name ?? ""}`,
        `Total negociado: ${formatCurrency(totalNegociado)}`,
        Number(descontoPercentual) > 0
          ? `Desconto: ${Number(descontoPercentual)}% ${descontoBase === "encargos" ? "na multa e juros" : "no total"}`
          : "",
        `Entrada paga hoje (Pix): ${formatCurrency(valorEntrada)}`,
        `${demaisCriadas.length} parcela(s) – ${formaPagamentoParcelas}:`,
        ...demaisCriadas.map(
          (p) => `  ${p.numero - 1}ª ${formatDate(p.data)} – ${formatCurrency(p.valor)}`,
        ),
      ]
        .filter(Boolean)
        .join("\n");
      setCriado({
        acordoId: acordo.id,
        resumo,
        pdf: pdfBlob,
        nomePdf: nomeArquivoTermoAcordo(acordo),
      });
    } catch (err) {
      console.error("Erro ao criar acordo:", err);
      setError(
        "Falha ao criar acordo: " +
          (err instanceof Error ? err.message : "erro desconhecido"),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleContinuar = () => {
    setError("");
    if (selecionados.size === 0) {
      setError("Selecione ao menos um título.");
      return;
    }
    setStep(2);
  };

  const handleVoltar = () => {
    setError("");
    if (simulacao?.travada && step <= 4) {
      onClose();
      return;
    }
    setStep((s) => (s > 1 ? ((s - 1) as Etapa) : 1));
  };

  // Protecao contra "ghost click"/replay de touch no mobile: o botao final
  // ("Criar Acordo") nasce na mesma posicao em que o botao da etapa
  // anterior estava -- trava o submit por um instante ao entrar na ultima
  // etapa (5, confirmacao da entrada) pra absorver isso.
  useEffect(() => {
    if (step !== 5) {
      setStep2Armado(false);
      return;
    }
    setStep2Armado(false);
    const timer = setTimeout(() => setStep2Armado(true), 400);
    return () => clearTimeout(timer);
  }, [step]);

  /** Valida a etapa 2 (multa/juros/desconto) e avanca pra parcelas. */
  const handleAvancarEncargos = () => {
    setError("");
    if (descontoExcede) {
      setError(
        `O desconto (${descontoDigitado}%) passa do máximo permitido (${descontoMaximoPercentual}%). Ajuste ou peça a liberação ao gestor logo abaixo.`,
      );
      return;
    }
    setStep(3);
  };

  /** Valida a etapa 3 (entrada/parcelas) e avanca pra forma de pagamento. */
  const handleAvancarParcelas = () => {
    setError("");

    if (parcelas.length === 0) {
      setError("Monte ao menos uma parcela.");
      return;
    }
    for (const p of parcelas) {
      if (!p.data || !(parseFloat(p.valor) > 0)) {
        setError("Toda parcela precisa de valor positivo e data.");
        return;
      }
    }
    if (!totalBate) {
      setError(
        `A soma das parcelas (${formatCurrency(totalParcelas)}) não bate com o total negociado (${formatCurrency(totalNegociado)} = saldo + multa + juros − desconto). Ajuste os valores antes de continuar.`,
      );
      return;
    }

    setStep(4);
  };

  /** Valida a etapa 4 (forma de pagamento/testemunhas) e avanca pra
   * confirmacao da entrada -- ou pede confirmacao de titulos a vencer
   * antes, igual o fluxo anterior fazia no submit final. */
  const handleAvancarPagamento = () => {
    setError("");

    if (!formaPagamentoParcelas) {
      setError("Escolha a forma de pagamento das parcelas.");
      return;
    }

    const aVencer = titulosEmAberto.filter(
      (t) => selecionados.has(t.collectionId) && !t.vencido,
    );
    if (aVencer.length > 0) {
      setAVencerPendentes(aVencer);
      return;
    }

    setStep(5);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (step !== 5 || !step2Armado) return;
    if (!entradaConfirmada) {
      setError("Confirme o recebimento do Pix da entrada antes de criar o acordo.");
      return;
    }

    doCreateAcordo();
  };

  const confirmarComAVencer = () => {
    setAVencerPendentes([]);
    setStep(5);
  };

  // Gera o QR Code/copia-e-cola da entrada ao entrar na etapa 5 (ou se o
  // valor da 1a parcela mudar depois de voltar e ajustar algo). Payload
  // 100% local (ver src/utils/pix.ts) -- sem chamada de rede.
  useEffect(() => {
    if (step !== 5) return;
    setEntradaConfirmada(false);
    if (!credor.empresaChavePix || valorEntrada <= 0) {
      setPixCopiaECola("");
      setPixQrDataUrl("");
      return;
    }
    const payload = gerarPixCopiaECola({
      chave: credor.empresaChavePix,
      nomeRecebedor: credor.empresaNome || "",
      cidadeRecebedor: credor.empresaEndereco || "",
      valor: valorEntrada,
      txid: client.document,
    });
    setPixCopiaECola(payload);
    QRCode.toDataURL(payload, { margin: 1, width: 220 })
      .then(setPixQrDataUrl)
      .catch((err) => {
        console.error("Erro ao gerar QR Code Pix:", err);
        setPixQrDataUrl("");
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, valorEntrada]);

  const copiarPix = async () => {
    try {
      await navigator.clipboard.writeText(pixCopiaECola);
      setPixCopiado(true);
      setTimeout(() => setPixCopiado(false), 2000);
    } catch (err) {
      console.error("Erro ao copiar código Pix:", err);
    }
  };

  // "Mini-acordo": PDF curto do RASCUNHO (acordo ainda nao existe nesta
  // etapa) pra mandar pro cliente antes/durante a cobranca da entrada --
  // nao substitui o Termo de Acordo oficial, que so sai depois de criado.
  const [gerandoResumoPdf, setGerandoResumoPdf] = useState(false);

  const handleSalvarResumoPdf = async () => {
    setGerandoResumoPdf(true);
    try {
      const pdf = await gerarResumoAcordoPdf({
        devedor: { nome: nomeDevedor, documento: client.document },
        empresa: credor,
        totalNegociado,
        parcelas: parcelas.map((p) => ({
          numero: p.numero,
          valor: parseFloat(p.valor) || 0,
          data: p.data,
        })),
        formaPagamentoParcelas,
        pixCopiaECola,
      });
      pdf.save(nomeArquivoResumoAcordo(client.client));
    } catch (err) {
      console.error("Erro ao gerar PDF do resumo do acordo:", err);
      setError("Falha ao gerar o PDF do resumo. Tente novamente.");
    } finally {
      setGerandoResumoPdf(false);
    }
  };

  const handleEnviarWhatsApp = () => {
    const phone = (client.mobile || client.phone || "").replace(/\D/g, "");
    if (!phone) {
      setError("Este cliente não tem telefone cadastrado.");
      return;
    }
    const linhasParcelas = parcelas
      .map(
        (p) =>
          `${p.numero}/${parcelas.length}${p.numero === 1 ? " (entrada)" : ""} — ${formatCurrency(parseFloat(p.valor) || 0)} — venc. ${formatDate(p.data)}`,
      )
      .join("\n");
    const mensagem =
      `Olá ${client.client}, aqui está o resumo do acordo combinado${user?.name ? ` com ${user.name}` : ""}:\n\n` +
      `Total negociado: ${formatCurrency(totalNegociado)}\n` +
      `Parcelas:\n${linhasParcelas}\n\n` +
      (pixCopiaECola
        ? `Pix para pagar a entrada (${formatCurrency(valorEntrada)}):\n${pixCopiaECola}`
        : `A entrada (${formatCurrency(valorEntrada)}) será combinada diretamente.`);
    abrirWhatsApp(phone, mensagem);
  };

  if (criado) {
    return (
      <div className="fixed inset-0 bg-black/50 flex items-stretch sm:items-center justify-center sm:p-4 z-[100]">
        <div className="bg-white dark:bg-dark-bg sm:rounded-2xl w-full sm:max-w-md shadow-2xl border border-gray-200 dark:border-dark-border flex flex-col h-[100dvh] sm:h-auto">
          <div className="flex-1 overflow-y-auto px-5 py-6 space-y-5">
            <div className="flex flex-col items-center text-center gap-2">
              <CheckCircle2 className="h-12 w-12 text-green-600" />
              <h3 className="text-lg font-bold text-gray-900 dark:text-dark-text">
                Acordo criado
              </h3>
              <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                {client.client} · {formatCurrency(totalNegociado)}
              </p>
            </div>

            <div
              className={`rounded-xl border px-4 py-3 text-sm ${
                enviado
                  ? "border-green-200 bg-green-50 text-green-800 dark:border-green-800/40 dark:bg-green-900/20 dark:text-green-200"
                  : "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-800/40 dark:bg-amber-900/20 dark:text-amber-100"
              }`}
            >
              {enviado ? (
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4" />
                  Envio ao financeiro registrado.
                </span>
              ) : (
                <>
                  <div className="font-semibold">Falta enviar ao financeiro</div>
                  <div className="mt-0.5">
                    O financeiro lança o acordo no sistema da loja. Mande o
                    resumo e o Termo agora.
                  </div>
                </>
              )}
            </div>

            <div className="space-y-2">
              {whatsappFinanceiro ? (
                <button
                  type="button"
                  onClick={enviarWhatsAppFinanceiro}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-green-600 text-white font-semibold hover:bg-green-700"
                >
                  <MessageCircle className="h-5 w-5" />
                  Enviar ao financeiro pelo WhatsApp
                </button>
              ) : (
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  O gestor ainda não cadastrou o WhatsApp do financeiro
                  (Configurações › Acordos). Use o Termo abaixo.
                </p>
              )}
              {podeCompartilharPdf && (
                <button
                  type="button"
                  onClick={() => void compartilharTermo()}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 dark:border-dark-border text-gray-800 dark:text-dark-text font-semibold hover:bg-gray-50 dark:hover:bg-dark-bg-secondary"
                >
                  <FileDown className="h-5 w-5" />
                  Compartilhar o Termo (PDF)
                </button>
              )}
              {!enviado && (
                <button
                  type="button"
                  onClick={() => void marcarEnviado()}
                  className="w-full py-2 text-sm font-medium text-gray-600 dark:text-dark-text-secondary hover:text-gray-900"
                >
                  Já enviei por outro meio
                </button>
              )}
              {erroEnvio && <p className="text-xs text-red-600">{erroEnvio}</p>}
            </div>
          </div>
          <div className="border-t border-gray-100 dark:border-dark-border px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={onSuccess}
              className="w-full h-11 rounded-xl bg-gray-900 dark:bg-indigo-600 text-white font-semibold"
            >
              {enviado ? "Concluir" : "Fazer isso depois"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[100]">
      <div className="bg-white dark:bg-dark-bg rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden border border-gray-200 dark:border-dark-border animate-in fade-in zoom-in duration-200 max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-gray-100 dark:border-dark-border flex items-center justify-between bg-gray-50 dark:bg-dark-bg-secondary shrink-0">
          <div>
            <h3 className="flex flex-wrap items-center gap-2 font-bold text-gray-900 dark:text-dark-text">
              Novo Acordo
              {/* Separar de vez da simulacao (usuario, 01/12). */}
              <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                Acordo de verdade · será gravado
              </span>
            </h3>
            <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
              {client.client}
              {client.apelido && (
                <span className="text-blue-600 dark:text-blue-400 ml-1">
                  ({client.apelido})
                </span>
              )}
              {" — "}
              {client.document}
            </p>
            {razaoSocial && (
              <p className="text-xs text-gray-600 dark:text-dark-text-secondary">
                Razão social: {razaoSocial}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-gray-200 dark:hover:bg-dark-bg-tertiary rounded-full transition-colors"
          >
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 min-h-0"
        >
        <div className="p-6 space-y-5 overflow-y-auto minimal-scrollbar flex-1 min-h-0">
          <div className="flex items-center gap-1.5">
            {ETAPAS.map(({ numero, label }, idx) => (
              <React.Fragment key={numero}>
                {idx > 0 && (
                  <span className="flex-1 h-px bg-gray-200 dark:bg-dark-border" />
                )}
                <span
                  className={`flex items-center gap-1 text-[11px] font-bold shrink-0 ${step === numero ? "text-indigo-600" : "text-gray-400"}`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] shrink-0 ${step === numero ? "bg-indigo-600 text-white" : "bg-gray-100 dark:bg-dark-bg-tertiary text-gray-400"}`}
                  >
                    {numero}
                  </span>
                  <span className="hidden sm:inline">{label}</span>
                </span>
              </React.Fragment>
            ))}
          </div>

          {liberacaoEnviada != null && (
            <div className="p-4 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 rounded-xl space-y-1">
              <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Pedido de {liberacaoEnviada}% enviado ao gestor
              </p>
              <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                Quando ele aprovar, abra o acordo deste cliente de novo: o
                desconto liberado já vem disponível (vale 3 dias).
              </p>
            </div>
          )}

          {liberacaoEnviada == null && error && (
            <div className="p-3 bg-red-50 border border-red-100 text-red-600 text-sm rounded-xl flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          {liberacaoEnviada == null && step === 1 && (
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-400">
                Títulos em aberto ({titulosDaLoja.length})
              </label>
              {lojasDoCliente.length > 1 && (
                <div className="space-y-1.5">
                  <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                    Este cliente deve em {lojasDoCliente.length} lojas. O acordo é
                    feito por loja, cada uma com o seu Pix.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {lojasDoCliente.map((l) => (
                      <button
                        key={l.loja}
                        type="button"
                        onClick={() => trocarLojaAcordo(l.loja)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors ${
                          lojaAcordo === l.loja
                            ? "bg-indigo-600 border-indigo-600 text-white"
                            : "bg-white dark:bg-dark-bg-secondary border-gray-200 dark:border-dark-border text-gray-600 dark:text-dark-text-secondary hover:border-indigo-300"
                        }`}
                      >
                        {l.loja ? nomeCurtoLoja(l.loja) : "Sem loja"} ·{" "}
                        {formatCurrency(l.saldo)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="border border-gray-200 dark:border-dark-border rounded-xl max-h-[26rem] overflow-y-auto minimal-scrollbar">
                {titulosDaLoja.length === 0 && (
                  <p className="p-3 text-sm text-gray-400">
                    Este cliente não tem título em aberto.
                  </p>
                )}
                {gruposPorVenda.map((grupo) => (
                  <div
                    key={grupo.saleNumber}
                    className="border-b border-gray-100 dark:border-dark-border last:border-b-0"
                  >
                    <p className="px-3 py-1.5 text-[11px] font-bold text-gray-400 bg-gray-50 dark:bg-dark-bg-secondary uppercase tracking-wide">
                      {grupo.saleLabel}
                    </p>
                    <div className="divide-y divide-gray-100 dark:divide-dark-border">
                      {grupo.titulos.map((t) => (
                        <label
                          key={t.collectionId}
                          className="flex items-center justify-between gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-gray-50 dark:hover:bg-dark-bg-secondary"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={selecionados.has(t.collectionId)}
                              onChange={() => toggleTitulo(t.collectionId)}
                            />
                            <span className="truncate text-gray-700 dark:text-dark-text-secondary">
                              Título {t.collectionId} — venc.{" "}
                              {formatDate(t.vencimento)}
                            </span>
                            <span
                              className={`shrink-0 text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                                t.vencido
                                  ? "bg-red-50 text-red-600"
                                  : "bg-blue-50 text-blue-600"
                              }`}
                            >
                              {t.vencido ? "Vencido" : "A vencer"}
                            </span>
                          </div>
                          <span className="font-bold text-gray-900 dark:text-dark-text shrink-0">
                            {formatCurrency(t.saldo)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-sm text-right font-bold text-indigo-600">
                Saldo selecionado: {formatCurrency(saldoSelecionado)}
              </p>
            </div>
          )}

          {liberacaoEnviada == null && step === 2 && (
            <>
              <div className="space-y-2 p-3 bg-gray-50 dark:bg-dark-bg-tertiary rounded-xl border border-gray-100 dark:border-dark-border">
                <label className="text-xs font-bold text-gray-400">
                  Multa, juros e desconto
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-gray-400">Multa (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={multaPercentual}
                      onChange={(e) => setMultaPercentual(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-400">Juros (% a.m.)</label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={jurosPercentualAm}
                      onChange={(e) => setJurosPercentualAm(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-400">
                      {isGestor
                        ? "Desconto (%)"
                        : `Desconto (%) — máx. ${descontoMaximoPercentual}%`}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      max={isGestor ? undefined : descontoMaximoPercentual}
                      value={descontoPercentual}
                      onChange={(e) => setDescontoPercentual(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-gray-400">
                    Saldo selecionado: {formatCurrency(saldoSelecionado)}
                  </span>
                  <span className="font-bold text-indigo-600">
                    Total negociado: {formatCurrency(totalNegociado)}
                  </span>
                </div>
              </div>

              {!isGestor && percentualLiberado != null && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-sm rounded-xl flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    O gestor liberou até {percentualLiberado}% de desconto para
                    este cliente (válido até{" "}
                    {formatDate(pedidoLiberacao?.valido_ate ?? null)}).
                    {pedidoLiberacao?.resposta &&
                      ` “${pedidoLiberacao.resposta}”`}
                  </span>
                </div>
              )}

              {!isGestor &&
                descontoExcede &&
                (pedidoLiberacaoEmAnalise ? (
                  <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/40 text-amber-800 dark:text-amber-300 text-sm rounded-xl flex items-center gap-2">
                    <Hourglass className="w-4 h-4 shrink-0" />
                    <span>
                      Você já pediu {pedidoLiberacao?.percentual_pedido}% ao
                      gestor e o pedido está em análise. Quando ele aprovar,
                      abra o acordo de novo.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-2 p-3 rounded-xl border border-indigo-100 dark:border-dark-border bg-indigo-50/60 dark:bg-dark-bg-tertiary">
                    <p className="text-sm font-bold text-gray-800 dark:text-dark-text">
                      Pedir liberação de {descontoDigitado}% ao gestor
                    </p>
                    <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                      Total sem desconto {formatCurrency(totalSemDesconto)} →
                      negociado {formatCurrency(totalNegociado)}. O gestor
                      aprova este percentual ou um menor; a liberação vale 3
                      dias.
                    </p>
                    {pedidoLiberacao?.decisao === "recusado" && (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        Último pedido ({pedidoLiberacao.percentual_pedido}%)
                        recusado: “{pedidoLiberacao.resposta}”
                      </p>
                    )}
                    <textarea
                      value={motivoLiberacao}
                      onChange={(e) => setMotivoLiberacao(e.target.value)}
                      rows={2}
                      placeholder="Por que este desconto? (ex.: cliente paga a entrada hoje com este desconto)"
                      className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                    />
                    {erroLiberacao && (
                      <p className="text-xs text-red-600 dark:text-red-400">
                        {erroLiberacao}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => void enviarPedidoLiberacao()}
                      disabled={enviandoLiberacao}
                      className="w-full sm:w-auto px-4 py-2 bg-indigo-600 text-white text-sm font-bold rounded-lg hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      <Send className="w-4 h-4" />
                      {enviandoLiberacao
                        ? "Enviando…"
                        : "Enviar pedido ao gestor"}
                    </button>
                  </div>
                ))}
            </>
          )}

          {liberacaoEnviada == null && step === 3 && (
            <>
              <div className="space-y-2 p-3 bg-indigo-50 dark:bg-dark-bg-tertiary rounded-xl border border-indigo-100 dark:border-dark-border">
                <label className="text-xs font-bold text-gray-400">
                  Entrada (via Pix hoje, separada das parcelas abaixo)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={valorEntradaInput}
                  onChange={(e) => setValorEntradaInput(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-white focus:ring-2 focus:ring-indigo-200 outline-none transition-all text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                />
                <p className="text-xs text-indigo-600">
                  O valor da entrada é descontado do total negociado antes de
                  dividir — todas as parcelas abaixo nascem reduzidas
                  igualmente.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-400">
                  Número de parcelas (sem contar a entrada)
                </label>
                <input
                  type="number"
                  min={1}
                  value={numeroParcelas}
                  onChange={(e) => setNumeroParcelas(Number(e.target.value))}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-indigo-200 outline-none transition-all dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                />
              </div>

              {demaisIndices.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-gray-400">
                      Demais parcelas (ajuste livremente)
                    </label>
                    <button
                      type="button"
                      onClick={adicionarParcela}
                      className="text-xs font-bold text-indigo-600 flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> adicionar
                    </button>
                  </div>
                  {recalcNotice && (
                    <p className="text-xs text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                      Seleção mudou — parcelas recalculadas, revise os valores.
                    </p>
                  )}
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <label className="text-[10px] font-bold text-gray-400">
                        Data da 1ª parcela
                      </label>
                      <input
                        type="date"
                        value={dataPrimeiraParcela}
                        onChange={(e) => setDataPrimeiraParcela(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={aplicarDataBase}
                      className="px-3 py-2 border border-transparent bg-gray-100 dark:bg-dark-bg-tertiary text-gray-700 dark:text-dark-text text-sm font-bold rounded-lg hover:bg-gray-200 dark:hover:bg-dark-border shrink-0"
                    >
                      Recalcular datas
                    </button>
                  </div>
                  <div className="space-y-2">
                    {(mostrarTodasParcelas
                      ? demaisIndices
                      : demaisIndices.slice(0, PARCELAS_VISIVEIS)
                    ).map((realIndex, posicao) => {
                      const p = parcelas[realIndex];
                      return (
                        <div key={realIndex} className="flex items-center gap-2">
                          <span className="text-xs text-gray-400 w-6 shrink-0">
                            #{posicao + 1}
                          </span>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={p.valor}
                            onChange={(e) =>
                              updateParcela(realIndex, "valor", e.target.value)
                            }
                            className="flex-1 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                          />
                          <input
                            type="date"
                            value={p.data}
                            min={todayLocalStr()}
                            onChange={(e) =>
                              updateParcela(realIndex, "data", e.target.value)
                            }
                            className="flex-1 px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                          />
                          <button
                            type="button"
                            onClick={() => removerParcela(realIndex)}
                            className="p-2 text-red-400 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {demaisIndices.length > PARCELAS_VISIVEIS && (
                    <button
                      type="button"
                      onClick={() => setMostrarTodasParcelas((v) => !v)}
                      className="text-xs font-bold text-indigo-600 hover:text-indigo-700"
                    >
                      {mostrarTodasParcelas
                        ? "Mostrar menos"
                        : `Mostrar mais (${demaisIndices.length - PARCELAS_VISIVEIS})`}
                    </button>
                  )}
                  <p
                    className={`text-sm text-right font-bold ${totalBate ? "text-gray-900 dark:text-dark-text" : "text-red-600"}`}
                  >
                    {`Entrada (${formatCurrency(valorEntrada)}) + demais parcelas (${formatCurrency(totalParcelas - valorEntrada)}) = ${formatCurrency(totalParcelas)}`}
                    {!totalBate && " — não bate com o total negociado"}
                  </p>
                </div>
              )}
            </>
          )}

          {liberacaoEnviada == null && step === 4 && (
            <>
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-400">
                  Forma de pagamento das demais parcelas
                </label>
                <select
                  value={formaPagamentoParcelas}
                  onChange={(e) => setFormaPagamentoParcelas(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-xl border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                >
                  {FORMAS_PAGAMENTO_PARCELAS.map((forma) => (
                    <option key={forma} value={forma}>
                      {forma}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold text-gray-400">
                  Testemunhas (opcional)
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Testemunha 1 — nome completo"
                    value={testemunha1Nome}
                    onChange={(e) => setTestemunha1Nome(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                  />
                  <input
                    type="text"
                    placeholder="CPF"
                    value={testemunha1Cpf}
                    onChange={(e) => setTestemunha1Cpf(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                  />
                  <input
                    type="text"
                    placeholder="Testemunha 2 — nome completo"
                    value={testemunha2Nome}
                    onChange={(e) => setTestemunha2Nome(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                  />
                  <input
                    type="text"
                    placeholder="CPF"
                    value={testemunha2Cpf}
                    onChange={(e) => setTestemunha2Cpf(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-gray-200 bg-gray-50 text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                  />
                </div>
              </div>
            </>
          )}

          {liberacaoEnviada == null && step === 5 && (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                A entrada de <strong>{formatCurrency(valorEntrada)}</strong> precisa
                ser paga via Pix antes do acordo ser criado. Mostre o QR Code ou
                envie o código copia-e-cola para o cliente e confirme o
                recebimento abaixo.
              </p>

              {!credor.empresaChavePix ? (
                <div className="p-3 bg-amber-50 border border-amber-100 text-amber-700 text-sm rounded-xl flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  Nenhuma chave Pix cadastrada. Peça para o gestor configurar em
                  "Config. de Acordos".
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 p-4 bg-gray-50 dark:bg-dark-bg-tertiary rounded-xl border border-gray-100 dark:border-dark-border">
                  <div className="w-full flex items-center gap-2 text-xs text-gray-500 dark:text-dark-text-secondary">
                    {credor.logoUrl && (
                      <img
                        src={credor.logoUrl}
                        alt=""
                        className="h-6 max-w-[6rem] object-contain"
                      />
                    )}
                    <span className="min-w-0">
                      Pix para{" "}
                      <strong className="text-gray-700 dark:text-dark-text">
                        {credor.empresaNome || "—"}
                      </strong>
                    </span>
                  </div>
                  {pixQrDataUrl ? (
                    <img
                      src={pixQrDataUrl}
                      alt="QR Code Pix da entrada"
                      className="w-48 h-48 rounded-lg bg-white p-2"
                    />
                  ) : (
                    <div className="w-48 h-48 flex items-center justify-center text-gray-300">
                      <QrCode className="w-10 h-10" />
                    </div>
                  )}
                  <div className="w-full flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={pixCopiaECola}
                      className="flex-1 px-3 py-2 rounded-lg border border-gray-200 bg-white text-xs text-gray-500 dark:bg-dark-bg-secondary dark:border-dark-border"
                    />
                    <button
                      type="button"
                      onClick={copiarPix}
                      className="shrink-0 px-3 py-2 bg-gray-100 dark:bg-dark-bg-secondary text-gray-700 dark:text-dark-text text-xs font-bold rounded-lg hover:bg-gray-200 flex items-center gap-1"
                    >
                      {pixCopiado ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {pixCopiado ? "Copiado" : "Copiar"}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSalvarResumoPdf}
                  disabled={gerandoResumoPdf}
                  className="flex-1 px-3 py-2.5 border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text text-sm font-bold rounded-xl hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  <FileDown className="w-4 h-4" />
                  {gerandoResumoPdf ? "Gerando..." : "Salvar PDF"}
                </button>
                <button
                  type="button"
                  onClick={handleEnviarWhatsApp}
                  className="flex-1 px-3 py-2.5 border border-gray-200 dark:border-dark-border text-gray-700 dark:text-dark-text text-sm font-bold rounded-xl hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary transition-all flex items-center justify-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  Enviar por WhatsApp
                </button>
              </div>
              <p className="text-[11px] text-gray-400 -mt-2">
                O resumo em PDF é informativo (mini-acordo) — o Termo de
                Acordo oficial é gerado depois de criar o acordo. O WhatsApp
                envia um texto com o resumo e o código Pix; o PDF não vai
                anexado automaticamente.
              </p>

              <label className="flex items-start gap-3 p-3 bg-green-50 dark:bg-dark-bg-tertiary border border-green-100 dark:border-dark-border rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={entradaConfirmada}
                  onChange={(e) => setEntradaConfirmada(e.target.checked)}
                />
                <span className="text-sm text-gray-700 dark:text-dark-text-secondary">
                  Confirmo que recebi o pagamento da entrada (
                  {formatCurrency(valorEntrada)}) via Pix.
                </span>
              </label>
            </div>
          )}
        </div>

        <div className="p-6 pt-4 border-t border-gray-100 dark:border-dark-border flex gap-3 shrink-0">
          {liberacaoEnviada != null ? (
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-all"
            >
              Fechar
            </button>
          ) : step === 1 ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-3 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50 transition-all dark:border-dark-border dark:text-dark-text-secondary"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleContinuar}
                disabled={selecionados.size === 0}
                className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:opacity-50"
              >
                Continuar
              </button>
            </>
          ) : step !== 5 ? (
            <>
              <button
                type="button"
                onClick={handleVoltar}
                className="flex-1 px-4 py-3 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50 transition-all dark:border-dark-border dark:text-dark-text-secondary"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={
                  step === 2
                    ? handleAvancarEncargos
                    : step === 3
                      ? handleAvancarParcelas
                      : handleAvancarPagamento
                }
                disabled={step === 3 && parcelas.length === 0}
                className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:opacity-50"
              >
                Continuar
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleVoltar}
                className="flex-1 px-4 py-3 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50 transition-all dark:border-dark-border dark:text-dark-text-secondary"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={loading || !step2Armado || !entradaConfirmada}
                className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loading ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    Criar Acordo
                  </>
                )}
              </button>
            </>
          )}
        </div>
        </form>
      </div>

      {aVencerPendentes.length > 0 && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[110]">
          <div className="bg-white dark:bg-dark-bg rounded-2xl w-full max-w-md shadow-2xl p-6 space-y-4 border border-gray-200 dark:border-dark-border">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <h4 className="font-bold text-gray-900 dark:text-dark-text">
                  Incluir títulos que ainda não venceram?
                </h4>
                <p className="text-sm text-gray-500 dark:text-dark-text-secondary mt-1">
                  Este cliente tem {aVencerPendentes.length} título
                  {aVencerPendentes.length > 1 ? "s" : ""} que ainda não{" "}
                  {aVencerPendentes.length > 1
                    ? "estão vencidos"
                    : "está vencido"}{" "}
                  e {aVencerPendentes.length > 1 ? "serão" : "será"} incluído
                  {aVencerPendentes.length > 1 ? "s" : ""} neste acordo:
                </p>
              </div>
            </div>
            <ul className="text-sm space-y-1 max-h-32 overflow-y-auto minimal-scrollbar pl-8">
              {aVencerPendentes.map((t) => (
                <li
                  key={t.collectionId}
                  className="text-gray-600 dark:text-dark-text-secondary"
                >
                  Título {t.collectionId} — venc. {formatDate(t.vencimento)} —{" "}
                  {formatCurrency(t.saldo)}
                </li>
              ))}
            </ul>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setAVencerPendentes([])}
                className="flex-1 px-4 py-2.5 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50 transition-all dark:border-dark-border dark:text-dark-text-secondary"
              >
                Revisar seleção
              </button>
              <button
                type="button"
                onClick={confirmarComAVencer}
                className="flex-1 px-4 py-2.5 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 transition-all"
              >
                Confirmar e continuar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AcordoModal;
