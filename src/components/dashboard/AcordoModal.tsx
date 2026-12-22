import React, { useEffect, useMemo, useRef, useState } from "react";
import ListaRolavel from "../common/ListaRolavel";
import OutraQuantidadeParcelas from "../common/OutraQuantidadeParcelas";
import JanelaSobreModal from "../common/JanelaSobreModal";
import ConfirmarDataPagamento from "../common/ConfirmarDataPagamento";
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
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import AvisoOutroAcordo from "./AvisoOutroAcordo";
import { useAcordosAtivosDoCliente } from "../../hooks/useAcordosAtivosDoCliente";
import { useCollection } from "../../contexts/CollectionContext";
import { useAuth } from "../../contexts/AuthContext";
import {
  formatCurrency,
  formatDate,
  calculateOverdueDays,
} from "../../utils/formatters";
import { todayLocalStr } from "../../config/visitStatus";
import {
  dataDaParcela,
  descontoMaximoDoPerfil,
  DESCONTOS_EXTERNO,
  DescontoBase,
  dividirEmParcelas,
  encargoDoTituloAcordo,
  lerValorDigitado,
  lojasDosTitulos,
  opcoesDeDesconto,
  PARCELA_MINIMA,
  aplicarAcrescimo,
  regraAcrescimoDoPadrao,
  MAX_PARCELAS_PADRAO,
  Periodicidade,
  PERIODICIDADE_PLURAL,
  PERIODICIDADES,
  periodicidadeDoIntervalo,
  percentualDoAcordo,
  limitarDuasCasas,
  primeiraDataSugerida,
  TituloAberto,
  titulosAbertosDoCliente,
  vendasDosTitulos,
  repartirValorFechado,
  separarAcrescimoGestor,
  taxaMensalEquivalente,
  parcelasDeValorFixo,
  MAX_PARCELAS_VALOR_FIXO,
  MAX_PARCELAS_LISTA,
  dataLimitePrazo,
  dataDePagamentoValida,
  DIAS_RETROATIVOS_PAGAMENTO,
  primeiraDataDePagamento,
  mesesDoPrazo,
  parcelasNoPrazo,
  quantidadeNaFrequencia,
  descontoDasTaxas,
} from "../../filters/acordoCalculo";
import { ClientGroup } from "../../types";
import { gerarPixCopiaECola } from "../../utils/pix";
import { resolverCredorAcordo } from "../../utils/credorAcordo";
import {
  nomeJuridicoCliente,
  razaoSocialDistinta,
} from "../../utils/clienteNome";
import { abrirWhatsApp } from "../../utils/whatsapp";
import EnviarPdfWhatsApp, { BaixarPdf } from "../common/EnviarPdfWhatsApp";
import SeletorData from "../common/SeletorData";
import {
  buscarPedidoDescontoAcordo,
  liberacaoAcordoVigente,
  pedirDescontoAcordo,
  PedidoDescontoAcordo,
} from "../../services/pedidosDesconto";
import {
  buscarPedidoPrazoAcordo,
  pedirPrazoAcordo,
  PedidoPrazoAcordo,
  prazoLiberadoVigente,
} from "../../services/pedidosPrazoAcordo";
import {
  gerarTermoAcordoPdf,
  nomeArquivoTermoAcordo,
  gerarResumoAcordoPdf,
  nomeArquivoResumoAcordo,
} from "../../utils/termoAcordo";
import AvisoTopo from "../common/AvisoTopo";
import EscolhaCreditoAcordo from "./EscolhaCreditoAcordo";
import { MarcaSelecao } from "../common/KitListaGestor";
import EscolhaTitulosAcordo from "./EscolhaTitulosAcordo";
import AvisoTitulosAVencer from "./AvisoTitulosAVencer";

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
  /** Titulos a vencer ja confirmados na simulacao: nao pergunta de novo. */
  aVencerConfirmados?: number[];
  /** A 1a data foi escolhida na simulacao: trocar a frequencia nao muda. */
  dataEditada?: boolean;
  descontoPercentual: number;
  /** Sobre o que o desconto incide (desde 07/12 sempre multa e juros). */
  descontoBase?: DescontoBase;
  /** Diario/Semanal/Quinzenal/Mensal escolhido na simulacao. */
  periodicidade?: Periodicidade;
  /** Tudo foi escolhido na simulacao (01/12, todos os perfis) -- abre direto
   * na forma de pagamento e "Voltar" ali fecha (volta para a simulacao). */
  travada?: boolean;
  /** Desconto acima do maximo de quem simula: abre na etapa do desconto,
   * onde se pede a liberacao ao gestor. */
  pedirLiberacao?: boolean;
  /** Valor fixo da parcela escolhido na simulacao (21/12/2026). */
  parcelaFixa?: number;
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
    users,
  } = useCollection();
  const { user } = useAuth();

  // Documento juridico (Termo / resumo) sai em nome da razao social do
  // CPF/CNPJ; a tela segue mostrando o nome fantasia.
  const razaoSocialCadastro =
    clientesRegistry.get(client.document)?.razao_social ?? null;
  const nomeDevedor = nomeJuridicoCliente(razaoSocialCadastro, client.client);
  const razaoSocial = razaoSocialDistinta(razaoSocialCadastro, client.client);

  // Acordo por venda (17/12): titulo que ja esta em outro acordo ativo nao
  // entra (o criar_acordo recusaria); o aviso diz que este e mais um acordo.
  const outrosAcordos = useAcordosAtivosDoCliente(client);
  const titulosEmAberto = useMemo<TituloAberto[]>(
    () =>
      titulosAbertosDoCliente(client, calculateOverdueDays).filter(
        (t) => !outrosAcordos.titulosEmAcordo?.has(t.collectionId),
      ),
    [client, outrosAcordos.titulosEmAcordo],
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

  // Acordo por venda (17/12): cada venda em bloco proprio, com o nome dela
  // ("Venda 1150") e o circulo que marca a venda inteira.
  const gruposPorVenda = useMemo(
    () => vendasDosTitulos(titulosDaLoja),
    [titulosDaLoja],
  );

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
  /** Titulos a vencer ja confirmados: so pergunta de novo se entrar outro. */
  const [aVencerConfirmados, setAVencerConfirmados] = useState<Set<number>>(
    () => new Set(simulacao?.aVencerConfirmados),
  );
  const [step, setStep] = useState<Etapa>(
    simulacao?.pedirLiberacao
      ? 2
      : simulacao?.travada
        ? 4
        : // Titulos e desconto ja saem decididos da simulacao: abre nas
          // parcelas (22/12, usuario). "Voltar" ainda leva as etapas 2 e 1.
          simulacao
          ? 3
          : 1,
  );
  // Desconto so em multa e juros para todos os perfis (07/12, migration
  // 20261207000005 recusa 'total' em acordo novo) -- exceto o valor fechado
  // pelo gestor (15/12), ver descontoBase mais abaixo.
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
  const [multaDigitada, setMultaPercentual] = useState(() =>
    String(acordoConfiguracaoPadrao?.multaPercentual ?? 0),
  );
  const [jurosDigitado, setJurosPercentualAm] = useState(() =>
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
  // Multa e juros: so o gestor muda (22/12, usuario). O cobrador baixava as
  // taxas e dava desconto sem liberacao; o criar_acordo recusa tambem
  // (migration 20261222000003).
  const multaPercentual = isGestor
    ? multaDigitada
    : String(acordoConfiguracaoPadrao?.multaPercentual ?? 0);
  const jurosPercentualAm = isGestor
    ? jurosDigitado
    : String(acordoConfiguracaoPadrao?.jurosPercentualAm ?? 0);
  // Valor fechado (15/12, so gestor): ele digita o total do acordo e a
  // diferenca para a divida vira desconto (pode passar da multa e dos juros).
  // O valor e o final: sem acrescimo de parcelamento por cima.
  const [valorFechadoInput, setValorFechadoInput] = useState("");
  const valorFechado = isGestor ? lerValorDigitado(valorFechadoInput) : 0;
  const modoFechado = valorFechado > 0;
  const descontoBase: DescontoBase = modoFechado ? "fechado" : "encargos";
  // Parcela de valor fixo: todas iguais, a ultima com o resto. Gestor desde
  // 15/12; todos os cobradores desde 21/12/2026 (o prazo, nao a quantidade,
  // e o limite deles).
  const [parcelaFixaInput, setParcelaFixaInput] = useState(() =>
    simulacao?.parcelaFixa ? simulacao.parcelaFixa.toFixed(2).replace(".", ",") : "",
  );
  const parcelaFixaDigitada = lerValorDigitado(parcelaFixaInput);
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
  const descontoExterno = user?.type === "collector";
  const descontoMaximoPercentual = descontoMaximoDoPerfil({
    gestor: isGestor,
    externo: descontoExterno,
    configuracao: descontoMaximoConfig,
    liberado: percentualLiberado,
  });
  const pedidoLiberacaoEmAnalise = pedidoLiberacao?.decisao === null;

  // Prazo do acordo (21/12/2026): o limite do cobrador e a ultima parcela
  // ate hoje + N meses (max_parcelas da configuracao virou meses). Passou,
  // pede ao gestor -- mesmo molde da liberacao de desconto acima.
  const [pedidoPrazo, setPedidoPrazo] = useState<PedidoPrazoAcordo | null>(null);
  const [pedirPrazoAberto, setPedirPrazoAberto] = useState(false);
  const [motivoPrazo, setMotivoPrazo] = useState("");
  const [enviandoPrazo, setEnviandoPrazo] = useState(false);
  const [erroPrazo, setErroPrazo] = useState("");
  const [prazoEnviado, setPrazoEnviado] = useState<number | null>(null);
  useEffect(() => {
    if (isGestor) return;
    let cancelado = false;
    buscarPedidoPrazoAcordo(client.document)
      .then((p) => {
        if (!cancelado) setPedidoPrazo(p);
      })
      .catch((e) => {
        // Sem a migration aplicada o modal segue com o prazo da configuracao.
        console.error("Erro ao carregar liberação de prazo:", e);
      });
    return () => {
      cancelado = true;
    };
  }, [isGestor, client.document]);
  const mesesLiberados = prazoLiberadoVigente(pedidoPrazo);
  const pedidoPrazoEmAnalise = pedidoPrazo?.decisao === null;
  // Algum pedido ao gestor acabou de ser enviado: o modal mostra so o aviso.
  const pedidoEnviado = liberacaoEnviada != null || prazoEnviado != null;
  const diasEntreParcelasPadrao = acordoConfiguracaoPadrao?.diasEntreParcelas ?? 30;
  // Acrescimo de parcelamento e limite de parcelas (07/12): padrao do gestor.
  // Valor fechado ou parcela fixa do gestor (15/12): o valor que ele define e
  // o que o cliente paga, sem acrescimo de parcelamento por cima.
  // Parcela fixa do cobrador (21/12) segue com o acrescimo: o banco so isenta
  // o gestor (v_sem_acrescimo no criar_acordo).
  const gestorDefineValor = modoFechado || (isGestor && parcelaFixaDigitada > 0);
  const regraAcrescimo = useMemo(() => {
    const r = regraAcrescimoDoPadrao(acordoConfiguracaoPadrao);
    return gestorDefineValor ? { ...r, multaPercentual: 0, jurosPercentualAm: 0 } : r;
  }, [acordoConfiguracaoPadrao, gestorDefineValor]);
  // Prazo maximo em MESES (21/12/2026; a coluna max_parcelas mudou de
  // sentido -- ver migration 20261221000005). Liberacao do gestor estende.
  const prazoMesesCfg = acordoConfiguracaoPadrao?.maxParcelas ?? MAX_PARCELAS_PADRAO;
  const prazoMeses = Math.max(prazoMesesCfg, mesesLiberados ?? 0);
  const [testemunhasAbertas, setTestemunhasAbertas] = useState(false);
  // Nada marcado de inicio (22/12, usuario): o Boleto ja vinha escolhido e
  // passava sem ninguem conferir. Ate escolher, o PDF diz "a combinar".
  const [formaPagamentoParcelas, setFormaPagamentoParcelas] = useState("");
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
  // Item 129 (09/12): gestor fazendo acordo em nome do cobrador da carteira
  // escolhe para quem conta a entrada -- o cobrador ou ele mesmo. Nada vem
  // marcado (decisão do usuário: escolha consciente). Acordo no nome do
  // próprio gestor: conta para ele, sem pergunta.
  const escolheCreditoEntrada =
    isGestor && !!emNomeDe && emNomeDe !== user?.id;
  const nomeResponsavelAcordo = escolheCreditoEntrada
    ? (users.find((u) => u.id === emNomeDe)?.name ?? "Cobrador da carteira")
    : "";
  const [creditoEntrada, setCreditoEntrada] = useState<string | null>(null);
  const creditoEntradaPendente = escolheCreditoEntrada && !creditoEntrada;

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
    const marcados = titulosEmAberto.filter((t) => selecionados.has(t.collectionId));
    if (modoFechado) {
      // Valor fechado (15/12): multa e juros normais; o desconto de cada
      // titulo sai da diferenca para o valor digitado.
      const brutos = marcados.map((t) => {
        const e = encargoDoTituloAcordo(t.saldo, t.diasAtraso, multa, juros, 0, "encargos");
        return { t, e, bruto: e.totalFinal };
      });
      const descontos = repartirValorFechado(
        brutos.map((b) => b.bruto),
        valorFechado,
      );
      if (descontos) {
        return brutos.map(({ t, e, bruto }, i) => ({
          ...t,
          multaValor: e.multaValor,
          jurosValor: e.jurosValor,
          descontoValor: descontos[i],
          totalFinal: Math.round((bruto - descontos[i]) * 100) / 100,
        }));
      }
      // Valor acima da divida: segue sem desconto (o aviso aparece na tela).
      return brutos.map(({ t, e }) => ({ ...t, ...e }));
    }
    return marcados.map((t) => ({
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
    modoFechado,
    valorFechado,
  ]);

  /** Total dos titulos (saldo + multa + juros - desconto). Sem o acrescimo
   * do gestor -- `totalNegociado`, abaixo, e o que as parcelas somam. */
  const totalDosTitulos = useMemo(
    () => titulosComEncargo.reduce((sum, t) => sum + t.totalFinal, 0),
    [titulosComEncargo],
  );

  const descontoDigitado = Number(descontoPercentual) || 0;
  // Desconto em botoes (01/12, igual a simulacao) + "Outro" digitado --
  // acima do maximo aparece o pedido de liberacao. O externo entrou na mesma
  // regra em 22/12/2026 (ate 50% segue livre para ele).
  const opcoesDescontoAcordo = descontoExterno
    ? DESCONTOS_EXTERNO
    : opcoesDeDesconto(descontoMaximoPercentual);
  const [descontoOutroAberto, setDescontoOutroAberto] = useState(false);
  const descontoOutro =
    descontoOutroAberto ||
    !opcoesDescontoAcordo.some((d) => Math.abs(d - descontoDigitado) < 0.001);
  const descontoExcede = descontoDigitado > descontoMaximoPercentual + 0.001;
  /** Saldo + multa + juros dos titulos marcados (sem o desconto). */
  const totalSemDesconto = useMemo(
    () =>
      titulosComEncargo.reduce(
        (sum, t) => sum + t.saldo + t.multaValor + t.jurosValor,
        0,
      ),
    [titulosComEncargo],
  );
  const descontoTotalAcordo = titulosComEncargo.reduce((s, t) => s + t.descontoValor, 0);
  // Acrescimo do gestor (21/12/2026): valor fechado ACIMA da divida (ex.:
  // divida 17.000, acordo 17.500). A diferenca vai nas parcelas depois da
  // entrada, separada (acordo_parcelas.acrescimo_gestor), e conta como
  // encargo no pagamento. Os titulos ficam sem desconto e sem mudanca.
  const acrescimoGestor =
    modoFechado && valorFechado > totalSemDesconto + 0.005
      ? Math.round((valorFechado - totalSemDesconto) * 100) / 100
      : 0;
  /** O que as parcelas somam: titulos + acrescimo do gestor. */
  const totalNegociado = Math.round((totalDosTitulos + acrescimoGestor) * 100) / 100;
  // Percentual gravado no acordo: no valor fechado, o desconto efetivo sobre
  // o total (so informativo -- o banco confere o desconto titulo a titulo).
  const percentualAplicado = modoFechado
    ? totalSemDesconto > 0
      ? percentualDoAcordo((descontoTotalAcordo / totalSemDesconto) * 100)
      : 0
    : percentualDoAcordo(Number(descontoPercentual));

  // Cobrador digita a multa e os juros que o cliente aceita (22/12,
  // usuario): vira o desconto equivalente e segue o mesmo pedido ao gestor.
  // Mexeu nos titulos ou no desconto, as taxas digitadas saem.
  const [taxasPedidas, setTaxasPedidas] = useState<{
    multa: string;
    juros: string;
  } | null>(null);
  useEffect(() => setTaxasPedidas(null), [selecionados]);
  const pedirTaxas = (t: { multa: string; juros: string }) => {
    setTaxasPedidas(t);
    const pct = descontoDasTaxas(
      titulosComEncargo,
      { multa: Number(multaPercentual) || 0, juros: Number(jurosPercentualAm) || 0 },
      { multa: lerValorDigitado(t.multa), juros: lerValorDigitado(t.juros) },
    );
    setDescontoPercentual(String(pct));
    setDescontoOutroAberto(pct > 0);
  };
  // Cobrador nao cobra mais que a regra: avisa e trava, em vez de ignorar
  // calado (22/12, usuario digitou 60 e 80 e nada mudava).
  const taxasAcimaDaRegra =
    taxasPedidas != null &&
    !(descontoDigitado > 0) &&
    (lerValorDigitado(taxasPedidas.multa) > (Number(multaPercentual) || 0) ||
      lerValorDigitado(taxasPedidas.juros) > (Number(jurosPercentualAm) || 0));
  const semEncargo = !titulosComEncargo.some(
    (t) => t.multaValor + t.jurosValor > 0,
  );
  const textoTaxasPedidas = taxasPedidas
    ? `multa ${taxasPedidas.multa || "0"}% e juros ${taxasPedidas.juros || "0"}% ao mês`
    : "";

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
        motivo: textoTaxasPedidas
          ? `Pediu ${textoTaxasPedidas}. ${motivoLiberacao.trim()}`
          : motivoLiberacao,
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

  // Pedido de prazo ao gestor (21/12/2026): o retrato do que foi montado
  // (meses, ultima parcela, quantidade, valor) vai junto para ele decidir.
  const enviarPedidoPrazo = async () => {
    setErroPrazo("");
    if (!motivoPrazo.trim()) {
      setErroPrazo("Explique ao gestor por que o prazo maior.");
      return;
    }
    if (!ultimaParcela?.data || mesesPedido < 1) {
      setErroPrazo("Monte as parcelas antes de pedir.");
      return;
    }
    setEnviandoPrazo(true);
    try {
      await pedirPrazoAcordo({
        documento: client.document,
        meses: mesesPedido,
        ultimaParcela: ultimaParcela.data,
        numeroParcelas: nDemais,
        valorNegociado: totalComAcrescimo,
        motivo: motivoPrazo,
      });
      setPedidoPrazo({
        id: "",
        decisao: null,
        meses_pedido: mesesPedido,
        meses_aprovado: null,
        valido_ate: null,
        resposta: null,
        usado: false,
        created_at: new Date().toISOString(),
      });
      setPedirPrazoAberto(false);
      setError("");
      setPrazoEnviado(mesesPedido);
    } catch (e) {
      setErroPrazo(e instanceof Error ? e.message : "Falha ao enviar o pedido.");
    } finally {
      setEnviandoPrazo(false);
    }
  };

  // Datas das parcelas (01/12, igual a simulacao): Diario/Semanal/
  // Quinzenal/Mensal + data da 1a das DEMAIS (a entrada e hoje, via Pix).
  // Comeca no que veio da simulacao ou no "Dias entre parcelas" do padrao.
  // Trocar a periodicidade ou a data so re-data as parcelas (os valores,
  // inclusive os editados a mao, ficam).
  const hoje = todayLocalStr();
  const [periodicidade, setPeriodicidade] = useState<Periodicidade>(
    () => simulacao?.periodicidade ?? periodicidadeDoIntervalo(diasEntreParcelasPadrao),
  );
  const [dataPrimeiraParcela, setDataPrimeiraParcela] = useState(
    () =>
      simulacao?.parcelas[1]?.data ??
      primeiraDataSugerida(
        hoje,
        simulacao?.periodicidade ?? periodicidadeDoIntervalo(diasEntreParcelasPadrao),
      ),
  );
  const [dataEditada, setDataEditada] = useState(
    () => simulacao?.dataEditada ?? false,
  );

  // Dia em que o cliente pagou a entrada (22/12, usuario): o Pix pode ter
  // caido antes de o acordo ser feito. Muda so o PAGAMENTO (Recebido,
  // historico); vencimento, prazo e juros seguem contando de hoje. Vale para
  // todos os perfis, inclusive o externo (usuario, 22/12).
  const [dataEntrada, setDataEntrada] = useState(hoje);
  const dataEntradaValida = dataDePagamentoValida(dataEntrada, hoje);
  const entradaOutroDia = dataEntrada !== hoje;
  const [confirmarDataAberto, setConfirmarDataAberto] = useState(false);
  /** Mesmo campo na etapa 3 e na janela "Parcelas do acordo". */
  const campoDataEntrada = (
    <SeletorData
      campo
      valor={dataEntrada}
      min={primeiraDataDePagamento(hoje)}
      max={hoje}
      titulo={`Dia em que o cliente pagou (até ${DIAS_RETROATIVOS_PAGAMENTO} dias atrás)`}
      ariaLabel="Dia em que o cliente pagou a entrada"
      onChange={(d) => {
        if (!d || d === dataEntrada) return;
        setDataEntrada(d);
        setEntradaConfirmada(false);
      }}
    />
  );

  // Entrada: campo proprio -- e SEMPRE uma linha a parte (parcela "numero
  // 1"), paga HOJE via Pix na criacao, nunca uma das N parcelas do
  // cronograma (as "demais"). O valor da entrada desconta do total ANTES de
  // dividir. Em todo caso, entrada + soma das demais == total negociado.
  const entradaParteIgual = (n: number) =>
    dividirEmParcelas(totalNegociado, n + 1)[0] ?? 0;
  // Entrada comeca vazia (usuario, 21/12/2026, igual a simulacao): e o campo
  // que se digita. Vinda da simulacao, ja vem com o valor de la.
  const [valorEntradaInput, setValorEntradaInput] = useState<string>(() => {
    const v = simulacao?.parcelas[0]?.valor;
    return v != null ? v.toFixed(2).replace(".", ",") : "";
  });
  const valorEntrada = lerValorDigitado(valorEntradaInput);
  // Parcela fixa do gestor (15/12): a quantidade sai da conta; acima do teto
  // (erro de digitacao, ex.: R$ 5) fica valendo o plano escolhido.
  const valoresParcelaFixa = parcelasDeValorFixo(
    Math.round((totalNegociado - valorEntrada) * 100) / 100,
    parcelaFixaDigitada,
  );
  const parcelaFixaExcede = valoresParcelaFixa.length > MAX_PARCELAS_VALOR_FIXO;
  const parcelaFixa = parcelaFixaExcede ? 0 : parcelaFixaDigitada;

  const montarParcelasComEntrada = (
    entrada: number,
    nParcelasInput: number,
    primeira: string = dataPrimeiraParcela,
    per: Periodicidade = periodicidade,
  ): ParcelaDraft[] => {
    const restante = Math.round((totalNegociado - entrada) * 100) / 100;
    const valores =
      parcelaFixa > 0
        ? parcelasDeValorFixo(restante, parcelaFixa)
        : dividirEmParcelas(restante, nParcelasInput);
    const demais = valores.map((valor, i) => ({
      numero: i + 2,
      valor: valor.toFixed(2),
      data: dataDaParcela(primeira, i, per),
    }));
    return [
      { numero: 1, valor: Math.max(0, entrada).toFixed(2), data: hoje },
      ...demais,
    ];
  };

  // Parcelas sao geradas automaticamente a partir da entrada + total
  // negociado (saldo + multa + juros - desconto). parcelasDirty marca que o
  // usuario editou algo a mao; se a selecao, os encargos, a entrada ou o
  // numero de parcelas mudarem depois disso, as parcelas sao recalculadas
  // (nunca ficam desatualizadas) e avisamos em vez de descartar calado.
  const [parcelas, setParcelas] = useState<ParcelaDraft[]>(() =>
    simulacao
      ? simulacao.parcelas.map((p) => ({
          numero: p.numero,
          valor: p.valor.toFixed(2),
          data: p.data,
        }))
      : montarParcelasComEntrada(
          lerValorDigitado(valorEntradaInput),
          numeroParcelas,
          dataPrimeiraParcela,
          periodicidade,
        ),
  );
  const [parcelasDirty, setParcelasDirty] = useState(false);
  const [recalcNotice, setRecalcNotice] = useState(false);
  const [editarParcelas, setEditarParcelas] = useState(false);
  // Pedido de liberacao de desconto: janela por cima do modal (03/12).
  const [pedirLiberacaoAberto, setPedirLiberacaoAberto] = useState(false);
  // Ultimos valores que geraram as parcelas: so recalcula quando um deles
  // MUDA de fato (01/12: com "isFirstRender", o StrictMode rodava o efeito
  // duas vezes na abertura e jogava fora o cronograma vindo da simulacao).
  const baseParcelasRef = useRef({ totalNegociado, numeroParcelas, valorEntrada, parcelaFixa });

  useEffect(() => {
    const base = baseParcelasRef.current;
    if (
      Math.abs(base.totalNegociado - totalNegociado) < 0.005 &&
      base.numeroParcelas === numeroParcelas &&
      Math.abs(base.valorEntrada - valorEntrada) < 0.005 &&
      Math.abs(base.parcelaFixa - parcelaFixa) < 0.005
    ) {
      return;
    }
    baseParcelasRef.current = { totalNegociado, numeroParcelas, valorEntrada, parcelaFixa };
    setParcelas(montarParcelasComEntrada(valorEntrada, numeroParcelas));
    setRecalcNotice(parcelasDirty);
    setParcelasDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalNegociado, numeroParcelas, valorEntrada, parcelaFixa]);

  // Parcela fixa: a quantidade acompanha a conta (lista de planos, resumo).
  useEffect(() => {
    if (parcelaFixa > 0 && valoresParcelaFixa.length > 0 && valoresParcelaFixa.length !== numeroParcelas) {
      setNumeroParcelas(valoresParcelaFixa.length);
    }
  }, [parcelaFixa, valoresParcelaFixa.length, numeroParcelas]);

  /** Re-data as demais parcelas (valores ficam) a partir da 1a data e da
   * periodicidade -- substitui o "Recalcular datas", que usava sempre o
   * intervalo do padrao (uma simulacao semanal virava mensal). */
  const redatar = (primeira: string, per: Periodicidade) => {
    setParcelas((prev) =>
      prev.map((p, i) =>
        i === 0 ? p : { ...p, data: dataDaParcela(primeira, i - 1, per) },
      ),
    );
  };
  const escolherPeriodicidade = (per: Periodicidade) => {
    setPeriodicidade(per);
    const primeira = dataEditada ? dataPrimeiraParcela : primeiraDataSugerida(hoje, per);
    setDataPrimeiraParcela(primeira);
    redatar(primeira, per);
    // Valor fixo: a quantidade sai do valor. Editada a mao: nao mexe.
    if (parcelaFixa > 0 || parcelasDirty) return;
    setNumeroParcelas(
      quantidadeNaFrequencia(
        numeroParcelas,
        primeira,
        per,
        dataLimitePrazo(hoje, prazoMeses),
      ),
    );
  };
  // "Limpar alteracoes" da etapa 3 (21/12/2026, usuario): volta ao padrao
  // -- entrada vazia, sem valor fixo, frequencia e 1a data do padrao, 2
  // parcelas. Titulos e encargos (etapas 1 e 2) ficam como estao.
  const periodicidadePadrao = periodicidadeDoIntervalo(diasEntreParcelasPadrao);
  const etapa3Alterada =
    valorEntradaInput.trim() !== "" ||
    parcelaFixaInput.trim() !== "" ||
    periodicidade !== periodicidadePadrao ||
    dataEditada ||
    numeroParcelas !== 2 ||
    parcelasDirty;
  const limparEtapa3 = () => {
    const primeira = primeiraDataSugerida(hoje, periodicidadePadrao);
    setValorEntradaInput("");
    setParcelaFixaInput("");
    setPeriodicidade(periodicidadePadrao);
    setDataPrimeiraParcela(primeira);
    setDataEditada(false);
    setNumeroParcelas(2);
    setParcelas(montarParcelasComEntrada(0, 2, primeira, periodicidadePadrao));
    setParcelasDirty(false);
    setRecalcNotice(false);
    setError("");
  };
  const escolherPrimeiraData = (d: string) => {
    if (!d) return;
    setDataPrimeiraParcela(d);
    setDataEditada(true);
    redatar(d, periodicidade);
  };

  // Planos prontos (como na simulacao): parcela de pelo menos
  // PARCELA_MINIMA, no maximo o limite do gestor (24 fora a entrada,
  // 07/12); lista com rolagem propria. O numero que
  // ja estava (ex.: veio da simulacao) entra mesmo fora da faixa.
  const restoPlanos = Math.max(totalNegociado - valorEntrada, 0);
  // Prazo (21/12/2026): os planos vao ate onde a ultima parcela cabe no
  // prazo (12 meses = 12 mensais, ~26 quinzenais, ~52 semanais...).
  const dataLimite = dataLimitePrazo(hoje, prazoMeses);
  const maxPlanos = Math.max(
    1,
    Math.min(
      MAX_PARCELAS_LISTA,
      Math.floor(restoPlanos / PARCELA_MINIMA),
      parcelasNoPrazo(dataPrimeiraParcela, periodicidade, dataLimite),
    ),
  );
  const planos = useMemo(() => {
    const ns = Array.from({ length: maxPlanos }, (_, k) => k + 1);
    // A quantidade que ja estava (simulacao, gestor a mao) entra mesmo fora
    // da faixa; passando do prazo, o cobrador pede ao gestor.
    if (numeroParcelas > maxPlanos && (numeroParcelas <= MAX_PARCELAS_LISTA || isGestor)) ns.push(numeroParcelas);
    return ns.map((n) => {
      const valores = dividirEmParcelas(restoPlanos, n);
      const ac = aplicarAcrescimo(
        [
          { numero: 1, valor: 0, data: hoje },
          ...valores.map((v, k) => ({
            numero: k + 2,
            valor: v,
            data: dataDaParcela(dataPrimeiraParcela, k, periodicidade),
          })),
        ],
        regraAcrescimo,
      );
      return {
        n,
        valor: valores[0] ?? 0,
        acrescimo: Math.round(ac.reduce((s, p) => s + p.multa + p.juros, 0) * 100) / 100,
        ultima: dataDaParcela(dataPrimeiraParcela, n - 1, periodicidade),
      };
    });
  }, [maxPlanos, isGestor, numeroParcelas, restoPlanos, dataPrimeiraParcela, periodicidade, hoje, regraAcrescimo]);
  const planoMarcadoRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    // So a lista rola: o scrollIntoView rolava a tela toda no celular e
    // escondia o total e a entrada (22/12).
    const item = planoMarcadoRef.current;
    const lista = item?.closest("ul");
    if (step !== 3 || !item || !lista) return;
    const i = item.getBoundingClientRect();
    const l = lista.getBoundingClientRect();
    if (i.top < l.top) lista.scrollTop -= l.top - i.top;
    else if (i.bottom > l.bottom) lista.scrollTop += i.bottom - l.bottom;
  }, [step, numeroParcelas]);

  const vendasMarcadas = gruposPorVenda.filter((v) =>
    v.titulos.some((t) => selecionados.has(t.collectionId)),
  ).length;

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
            ? dataDaParcela(last.data, 1, periodicidade)
            : primeiraDataSugerida(hoje, periodicidade),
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

  // O que o cliente paga (07/12): os valores editados acima sao a BASE (a
  // soma bate com o total negociado); plano longo (corte do gestor) tem o
  // acrescimo de parcelamento. O criar_acordo refaz esta conta.
  // Acrescimo do gestor (21/12/2026): os valores ja somam o valor fechado;
  // aqui cada parcela depois da entrada separa base + acrescimo. null = a
  // entrada passou da divida e as parcelas nao comportam o acrescimo.
  const parcelasSeparadas = useMemo(() => {
    const comParcelamento = aplicarAcrescimo(
      parcelas.map((p) => ({
        numero: p.numero,
        valor: parseFloat(p.valor) || 0,
        data: p.data,
      })),
      regraAcrescimo,
    );
    return separarAcrescimoGestor(comParcelamento, acrescimoGestor);
  }, [parcelas, regraAcrescimo, acrescimoGestor]);
  const acrescimoGestorNaoCabe = parcelasSeparadas === null;
  const parcelasFinais = useMemo(
    () =>
      parcelasSeparadas ??
      aplicarAcrescimo(
        parcelas.map((p) => ({
          numero: p.numero,
          valor: parseFloat(p.valor) || 0,
          data: p.data,
        })),
        regraAcrescimo,
      ),
    [parcelasSeparadas, parcelas, regraAcrescimo],
  );
  const taxaAcrescimoGestor =
    acrescimoGestor > 0 ? taxaMensalEquivalente(parcelasFinais, hoje) : null;
  const textoAcrescimoGestor =
    acrescimoGestor > 0
      ? `${formatCurrency(acrescimoGestor)} de acréscimo do gestor${
          taxaAcrescimoGestor != null
            ? ` (≈ ${taxaAcrescimoGestor.toFixed(2).replace(".", ",")}% ao mês sobre o parcelado)`
            : ""
        }`
      : "";
  const acrescimoTotal =
    Math.round(parcelasFinais.reduce((s, p) => s + p.multa + p.juros, 0) * 100) / 100;
  const totalComAcrescimo = Math.round((totalNegociado + acrescimoTotal) * 100) / 100;

  // A entrada (parcelas[0]) ja tem campo proprio (caixa "Entrada" acima) --
  // nunca repete na lista "Demais parcelas". O valor/soma por tras continua
  // intacto (parcelas completo, incluindo a entrada, e o que vai pro
  // totalParcelas/criarAcordo).
  const demaisIndices = parcelas.map((_, i) => i).slice(1);

  // Resumo no rodape de todas as etapas (01/12, igual a simulacao): o
  // cobrador nunca perde de vista o que esta fechando.
  const valoresDemais = parcelasFinais.slice(1).map((p) => p.valor);
  const nDemais = valoresDemais.length;
  // A de data mais distante, nao a ultima linha: editando a mao, uma do meio
  // podia passar do prazo sem a tela avisar (22/12).
  const ultimaParcela = parcelas
    .slice(1)
    .reduce((m, p) => (p.data > m.data ? p : m), parcelas[parcelas.length - 1]);
  // Ultima parcela depois do prazo (cobrador): pede ao gestor. O banco
  // confere de novo no criar_acordo.
  const prazoExcede =
    !isGestor && !!ultimaParcela?.data && nDemais > 0 && ultimaParcela.data > dataLimite;
  const mesesPedido = ultimaParcela?.data ? mesesDoPrazo(hoje, ultimaParcela.data) : 0;
  const textoProposta = useMemo(() => {
    if (nDemais === 0) return "";
    const iguais = valoresDemais.every((v) => Math.abs(v - valoresDemais[0]) < 0.005);
    const linhas = [
      `Proposta de acordo – ${client.client}`,
      `Total: ${formatCurrency(totalComAcrescimo)}`,
      acrescimoTotal > 0
        ? `Inclui ${formatCurrency(acrescimoTotal)} de multa e juros do parcelamento (plano de ${regraAcrescimo.aPartirParcela} parcelas ou mais).`
        : "",
      acrescimoGestor > 0
        ? `Inclui ${formatCurrency(acrescimoGestor)} de juros do parcelamento.`
        : "",
      `Entrada ${entradaOutroDia ? `paga em ${formatDate(dataEntrada)}` : "hoje"}: ${formatCurrency(valorEntrada)}`,
      iguais
        ? `+ ${nDemais > 1 ? `${nDemais} parcelas ${PERIODICIDADE_PLURAL[periodicidade]}` : "1 parcela"} de ${formatCurrency(valoresDemais[0])}`
        : `+ ${nDemais} parcelas (de ${formatCurrency(Math.min(...valoresDemais))} a ${formatCurrency(Math.max(...valoresDemais))})`,
      `1ª parcela em ${formatDate(parcelas[1]?.data ?? null)}${nDemais > 1 ? `, última em ${formatDate(ultimaParcela?.data ?? null)}` : ""}.`,
      `Valores válidos para hoje (${formatDate(hoje)}).`,
    ];
    return linhas.filter(Boolean).join("\n");
  }, [nDemais, valoresDemais, client.client, totalComAcrescimo, acrescimoTotal, acrescimoGestor, regraAcrescimo.aPartirParcela, valorEntrada, periodicidade, parcelas, ultimaParcela, hoje, entradaOutroDia, dataEntrada]);
  const telefoneCliente = (client.mobile || client.phone || "").replace(/\D/g, "");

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
  const baixarTermo = () => {
    if (!criado?.pdf) return;
    const url = URL.createObjectURL(criado.pdf);
    const a = document.createElement("a");
    a.href = url;
    a.download = criado.nomePdf;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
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
        parcelas: parcelasFinais.map((p) => ({
          numero: p.numero,
          valorParcela: p.valor,
          valorBase: p.base,
          acrescimoGestor: p.gestor ?? 0,
          dataVencimento: p.data,
        })),
        multaPercentualAplicado: Number(multaPercentual) || 0,
        jurosPercentualAmAplicado: Number(jurosPercentualAm) || 0,
        descontoPercentualAplicado: percentualAplicado,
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
        parcelasFinais.map((p) => ({
          numero: p.numero,
          valor: p.valor,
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
            dataPagamento: dataEntrada,
            notes: "Entrada via Pix confirmada manualmente pelo cobrador na criação do acordo.",
            creditoPara: escolheCreditoEntrada ? creditoEntrada : null,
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
        `Total negociado: ${formatCurrency(totalComAcrescimo)}`,
        Number(descontoPercentual) > 0
          ? `Desconto: ${Number(descontoPercentual)}% na multa e juros`
          : "",
        acrescimoTotal > 0
          ? `Multa e juros do parcelamento (plano de ${regraAcrescimo.aPartirParcela}+ parcelas): ${formatCurrency(acrescimoTotal)}`
          : "",
        `Entrada paga ${entradaOutroDia ? `em ${formatDate(dataEntrada)}` : "hoje"} (Pix): ${formatCurrency(valorEntrada)}`,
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

  const temVencidoSelecionado = titulosEmAberto.some(
    (t) => selecionados.has(t.collectionId) && t.vencido,
  );
  /** Abre o aviso se ha titulo a vencer ainda nao confirmado. */
  const perguntarAVencer = (): boolean => {
    const aVencer = titulosEmAberto.filter(
      (t) => selecionados.has(t.collectionId) && !t.vencido,
    );
    if (aVencer.every((t) => aVencerConfirmados.has(t.collectionId))) return false;
    setAVencerPendentes(aVencer);
    return true;
  };

  const handleContinuar = () => {
    setError("");
    if (selecionados.size === 0) {
      setError("Selecione ao menos um título.");
      return;
    }
    // O aviso vem aqui, na escolha dos titulos (22/12, usuario).
    if (perguntarAVencer()) return;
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

  // "Tem certeza?" do acrescimo do gestor (21/12/2026, usuario): evita que
  // um valor digitado errado (um zero a mais) passe para as parcelas.
  const [confirmarAcrescimoAberto, setConfirmarAcrescimoAberto] = useState(false);

  /** Valida a etapa 2 (multa/juros/desconto) e avanca pra parcelas. */
  const handleAvancarEncargos = (acrescimoConfirmado = false) => {
    setError("");
        if (descontoExcede) {
      setError(
        `O desconto (${descontoDigitado}%) passa do máximo permitido (${descontoMaximoPercentual}%). Ajuste ou peça a liberação ao gestor logo abaixo.`,
      );
      return;
    }
    if (acrescimoGestor > 0 && !acrescimoConfirmado) {
      setConfirmarAcrescimoAberto(true);
      return;
    }
    setConfirmarAcrescimoAberto(false);
    setStep(3);
  };

  /** Valida a etapa 3 (entrada/parcelas) e avanca pra forma de pagamento. */
  const handleAvancarParcelas = () => {
    setError("");

    if (parcelas.length === 0) {
      setError("Monte ao menos uma parcela.");
      return;
    }
    // Entrada e a parcela 1 e o banco recusa parcela sem valor (21/12/2026:
    // apagar a entrada dava a mensagem generica abaixo).
    if (!(valorEntrada > 0)) {
      setError("Digite a entrada de hoje (Pix): o acordo começa com ela.");
      return;
    }
    if (valorEntrada >= totalNegociado) {
      setError(
        `A entrada (${formatCurrency(valorEntrada)}) precisa ser menor que o total (${formatCurrency(totalNegociado)}). Para quitar tudo de uma vez, use Receber pagamento.`,
      );
      return;
    }
    if (acrescimoGestorNaoCabe) {
      setError(
        `O acréscimo do gestor (${formatCurrency(acrescimoGestor)}) vai nas parcelas depois da entrada: a entrada precisa ser menor que a dívida (${formatCurrency(totalDosTitulos)}).`,
      );
      return;
    }
    for (const p of parcelas) {
      if (!p.data || !(parseFloat(p.valor) > 0)) {
        setError(
          `A parcela ${p.numero} está ${!p.data ? "sem data" : "sem valor"}. Abra "Ver e editar" e corrija.`,
        );
        return;
      }
    }
    // Prazo (21/12/2026): vale so para os cobradores; o banco confere.
    if (prazoExcede) {
      setError(
        `A última parcela (${formatDate(ultimaParcela.data)}) passa do prazo de ${prazoMeses} meses (até ${formatDate(dataLimite)}). Aumente o valor da parcela, mude a frequência ou peça o prazo ao gestor.`,
      );
      return;
    }
    if (parcelaFixaExcede) {
      setError(
        `Com parcela de ${formatCurrency(parcelaFixaDigitada)} seriam ${valoresParcelaFixa.length} parcelas (máximo ${MAX_PARCELAS_VALOR_FIXO}). Aumente o valor da parcela ou apague o campo.`,
      );
      return;
    }
    if (!totalBate) {
      setError(
        `A soma das parcelas (${formatCurrency(totalParcelas)}) não bate com o total negociado (${formatCurrency(totalNegociado)} = saldo + multa + juros − desconto${acrescimoGestor > 0 ? " + acréscimo do gestor" : ""}). Ajuste os valores antes de continuar.`,
      );
      return;
    }

    setStep(4);
  };

  /** Valida a etapa 4 (forma de pagamento/testemunhas) e avanca pra
   * confirmacao da entrada -- ou pede confirmacao de titulos a vencer
   * antes, se a etapa 1 foi pulada. */
  /** O que falta para o Continuar da etapa (21/12/2026, usuario: o botao fica
   * cinza enquanto falta algo). null = pode seguir. Os handlers seguem
   * conferindo e dizem o que fazer. */
  const faltaParaContinuar = (ignorarPrazo = false): string | null => {
    if (step === 2 && taxasAcimaDaRegra) return "A multa ou os juros estão acima da regra.";
    if (step === 2) {
      if (descontoExcede) return "O desconto passa do máximo permitido.";
      return null;
    }
    if (step === 3) {
      if (parcelas.length === 0) return "Monte ao menos uma parcela.";
      if (!(valorEntrada > 0)) return "Digite a entrada de hoje.";
      if (valorEntrada >= totalNegociado) return "A entrada precisa ser menor que o total.";
      if (acrescimoGestorNaoCabe) return "A entrada precisa ser menor que a dívida.";
      if (parcelas.some((p) => !p.data || !(parseFloat(p.valor) > 0)))
        return "Alguma parcela está sem valor ou sem data.";
      if (parcelaFixaExcede) return "O valor de cada parcela dá parcelas demais.";
      if (!totalBate) return "A soma das parcelas não bate com o total.";
      if (prazoExcede && !ignorarPrazo)
        return "A última parcela passa do prazo: aguarde a resposta do gestor.";
      return null;
    }
    if (step === 4 && !formaPagamentoParcelas) return "Escolha a forma de pagamento das parcelas.";
    return null;
  };
  const faltaContinuar = faltaParaContinuar();
  // Pedir prazo ao gestor: o resto do plano precisa estar completo (entrada).
  const faltaParaPedirPrazo = faltaParaContinuar(true);

  const handleAvancarPagamento = () => {
    setError("");

    if (!formaPagamentoParcelas) {
      setError("Escolha a forma de pagamento das parcelas.");
      return;
    }

    // Quem veio da simulacao direto nas etapas 2 ou 3 (pedir desconto ou
    // prazo) nao passou pelo aviso da etapa 1.
    if (perguntarAVencer()) return;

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
    if (creditoEntradaPendente) {
      setError("Escolha para quem conta a entrada.");
      return;
    }
    if (!dataEntradaValida) {
      setError(
        `A data em que o cliente pagou precisa ser de até ${DIAS_RETROATIVOS_PAGAMENTO} dias atrás, sem data futura.`,
      );
      return;
    }
    if (entradaOutroDia) {
      setConfirmarDataAberto(true);
      return;
    }

    doCreateAcordo();
  };

  const confirmarComAVencer = () => {
    setAVencerConfirmados(new Set(aVencerPendentes.map((t) => t.collectionId)));
    setAVencerPendentes([]);
    setStep(step === 1 ? 2 : 5);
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
  // PDF da proposta (padrao 07/12: Simulacao, Extrato e Acordo).
  const gerarPdfProposta = async () => {
    const pdf = await gerarResumoAcordoPdf({
      devedor: { nome: nomeDevedor, documento: client.document },
      empresa: credor,
      totalNegociado: totalComAcrescimo,
      parcelas: parcelasFinais.map((p) => ({
        numero: p.numero,
        valor: p.valor,
        data: p.data,
      })),
      formaPagamentoParcelas,
      pixCopiaECola,
    });
    return { blob: pdf.output("blob"), nomeArquivo: nomeArquivoResumoAcordo(client.client) };
  };

  /** Texto que vai junto do PDF no WhatsApp (etapa da entrada, com Pix). */
  const mensagemResumoAcordo = () => {
    const linhasParcelas = parcelasFinais
      .map(
        (p) =>
          `${p.numero}/${parcelasFinais.length}${p.numero === 1 ? " (entrada)" : ""} — ${formatCurrency(p.valor)} — venc. ${formatDate(p.data)}`,
      )
      .join("\n");
    const mensagem =
      `Olá ${client.client}, aqui está o resumo do acordo combinado${user?.name ? ` com ${user.name}` : ""}:\n\n` +
      `Total negociado: ${formatCurrency(totalComAcrescimo)}\n` +
      `Parcelas:\n${linhasParcelas}\n\n` +
      (pixCopiaECola
        ? `Pix para pagar a entrada (${formatCurrency(valorEntrada)}):\n${pixCopiaECola}`
        : `A entrada (${formatCurrency(valorEntrada)}) será combinada diretamente.`);
    return mensagem;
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
                {client.client} · {formatCurrency(totalComAcrescimo)}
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
                  (Configurações › Acordos).{" "}
                  {criado.pdf
                    ? "Mande o Termo abaixo."
                    : "Gere o Termo na ficha do cliente."}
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
              {/* Computador nao compartilha arquivo: sem isto o texto dizia
                  "use o Termo abaixo" e nao havia botao (22/12). */}
              {criado.pdf && !podeCompartilharPdf && (
                <button
                  type="button"
                  onClick={baixarTermo}
                  className="w-full h-12 inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 dark:border-dark-border text-gray-800 dark:text-dark-text font-semibold hover:bg-gray-50 dark:hover:bg-dark-bg-secondary"
                >
                  <FileDown className="h-5 w-5" />
                  Baixar o Termo (PDF)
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
    <div className="fixed inset-0 bg-black/50 flex items-stretch sm:items-center justify-center sm:p-4 z-[100]">
      <div className="relative bg-white dark:bg-dark-bg sm:rounded-2xl w-full sm:max-w-4xl shadow-2xl overflow-hidden border border-gray-200 dark:border-dark-border animate-in fade-in zoom-in duration-200 h-[100dvh] sm:h-[min(90vh,44rem)] flex flex-col">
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
                  <span className={step === numero ? "" : "hidden sm:inline"}>
                    {label}
                  </span>
                </span>
              </React.Fragment>
            ))}
          </div>

          {liberacaoEnviada != null && (
            <div className="p-4 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 rounded-xl space-y-1">
              <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Pedido de {String(liberacaoEnviada).replace(".", ",")}% enviado ao gestor
              </p>
              <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                Quando ele aprovar, abra o acordo deste cliente de novo: o
                desconto liberado já vem disponível (vale 3 dias).
              </p>
            </div>
          )}
          {prazoEnviado != null && (
            <div className="p-4 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 rounded-xl space-y-1">
              <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Pedido de prazo de {prazoEnviado} meses enviado ao gestor
              </p>
              <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                Quando ele aprovar, abra o acordo deste cliente de novo: o
                prazo liberado já vem disponível (vale 3 dias).
              </p>
            </div>
          )}

          {/* Erro desce do topo (toast, 03/12): nao empurra o formulario. */}
          <AvisoTopo mensagem={!pedidoEnviado ? error : ""} onFechar={() => setError("")} />

          {!pedidoEnviado && (step === 1 || step === 4) && (
            <AvisoOutroAcordo
              quantidade={outrosAcordos.acordos.length}
              vendas={outrosAcordos.vendasEmAcordo}
            />
          )}
          {!pedidoEnviado && step === 1 && (
            <EscolhaTitulosAcordo
              lojas={lojasDoCliente}
              loja={lojaAcordo}
              onTrocarLoja={trocarLojaAcordo}
              titulos={titulosDaLoja}
              vendas={gruposPorVenda}
              selecionados={selecionados}
              onSelecionar={setSelecionados}
            />
          )}

          {!pedidoEnviado && step === 2 && (
            <div className="space-y-5 sm:space-y-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:items-stretch">
              {/* 2 colunas no computador (03/12): esquerda = a conta (valor,
                  multa e juros, desconto, total); direita = o que o cobrador
                  ajusta (percentuais e desconto). Cada lado numa caixa. */}
              <dl className="rounded-2xl border border-gray-100 bg-gray-50 p-4 dark:border-dark-border dark:bg-dark-bg-secondary flex flex-col gap-2 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-gray-600 dark:text-dark-text-secondary">Títulos</dt>
                  <dd className="tabular-nums text-gray-900 dark:text-dark-text">
                    {formatCurrency(saldoSelecionado)}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-gray-600 dark:text-dark-text-secondary">+ Multa e juros</dt>
                  <dd className="tabular-nums text-gray-900 dark:text-dark-text">
                    {formatCurrency(
                      titulosComEncargo.reduce((s, t) => s + t.multaValor + t.jurosValor, 0),
                    )}
                  </dd>
                </div>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-gray-600 dark:text-dark-text-secondary">− Desconto</dt>
                  {titulosComEncargo.some((t) => t.descontoValor > 0) ? (
                    <dd className="tabular-nums font-medium text-green-700 dark:text-green-400">
                      {formatCurrency(
                        titulosComEncargo.reduce((s, t) => s + t.descontoValor, 0),
                      )}
                    </dd>
                  ) : (
                    <dd className="text-gray-400">sem desconto</dd>
                  )}
                </div>
                <div className="mt-auto border-t border-gray-200 pt-2 dark:border-dark-border">
                  <dt className="text-xs font-semibold text-gray-500 dark:text-dark-text-secondary">
                    Total do acordo
                  </dt>
                  <dd className="text-3xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text">
                    {formatCurrency(totalNegociado)}
                  </dd>
                </div>
              </dl>

              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4 dark:border-dark-border dark:bg-dark-bg-secondary space-y-4">
              {isGestor && (
                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <label
                      htmlFor="acordo-valor-fechado"
                      className="text-sm font-semibold text-gray-800 dark:text-dark-text"
                    >
                      Fechar em (R$)
                    </label>
                    {modoFechado && (
                      <button
                        type="button"
                        onClick={() => setValorFechadoInput("")}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-700"
                      >
                        usar desconto em %
                      </button>
                    )}
                  </div>
                  <div className="relative mt-1.5">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-lg text-gray-400">
                      R$
                    </span>
                    <input
                      id="acordo-valor-fechado"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="valor combinado com o cliente"
                      value={valorFechadoInput}
                      onChange={(e) => setValorFechadoInput(e.target.value)}
                      className={`w-full pl-10 pr-3 py-3 rounded-xl border bg-white text-xl font-semibold tabular-nums outline-none focus:ring-2 dark:bg-dark-bg-secondary dark:text-dark-text ${
                        acrescimoGestor > 0
                          ? "border-amber-300 focus:ring-amber-200"
                          : "border-gray-200 focus:ring-indigo-200 dark:border-dark-border"
                      }`}
                    />
                  </div>
                  {acrescimoGestor > 0 ? (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                      Acima da dívida ({formatCurrency(totalSemDesconto)}): acréscimo do gestor de{" "}
                      {formatCurrency(acrescimoGestor)} (+{((acrescimoGestor / totalSemDesconto) * 100).toFixed(2).replace(".", ",")}%),
                      repartido nas parcelas depois da entrada. Conta como juros. Sem acréscimo de parcelamento.
                    </p>
                  ) : modoFechado ? (
                    <p className="mt-1 text-xs text-green-700 dark:text-green-400">
                      Desconto de {formatCurrency(descontoTotalAcordo)} ({percentualAplicado.toFixed(2).replace(".", ",")}% da dívida)
                      {descontoTotalAcordo >
                        titulosComEncargo.reduce((s, t) => s + t.multaValor + t.jurosValor, 0) + 0.005 &&
                        " · passa da multa e dos juros"}
                      . Sem acréscimo de parcelamento.
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
                      Opcional. Abaixo da dívida, a diferença vira desconto; acima, acréscimo nas parcelas.
                    </p>
                  )}
                </div>
              )}
              {isGestor ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    Multa (%)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    onWheel={(e) => e.currentTarget.blur()}
                    value={multaPercentual}
                    onChange={(e) => setMultaPercentual(e.target.value)}
                    className="mt-1.5 w-full px-3 py-2.5 rounded-xl border border-gray-200 bg-white text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    Juros (% a.m.)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    onWheel={(e) => e.currentTarget.blur()}
                    value={jurosPercentualAm}
                    onChange={(e) => setJurosPercentualAm(e.target.value)}
                    className="mt-1.5 w-full px-3 py-2.5 rounded-xl border border-gray-200 bg-white text-sm dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                  />
                </div>
              </div>
              ) : (
                <div>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        ["multa", "Multa (%)", multaPercentual],
                        ["juros", "Juros (% a.m.)", jurosPercentualAm],
                      ] as const
                    ).map(([campo, rotulo, regra]) => (
                      <div key={campo}>
                        <label
                          htmlFor={`acordo-taxa-${campo}`}
                          className="text-sm font-semibold text-gray-800 dark:text-dark-text"
                        >
                          {rotulo}
                        </label>
                        <input
                          id={`acordo-taxa-${campo}`}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          disabled={semEncargo}
                          value={taxasPedidas?.[campo] ?? regra.replace(".", ",")}
                          onChange={(e) =>
                            pedirTaxas({
                              multa: multaPercentual.replace(".", ","),
                              juros: jurosPercentualAm.replace(".", ","),
                              ...taxasPedidas,
                              [campo]: limitarDuasCasas(e.target.value),
                            })
                          }
                          aria-invalid={taxasAcimaDaRegra}
                          className={`mt-1.5 w-full px-3 py-2.5 rounded-xl border bg-white text-sm disabled:opacity-60 dark:bg-dark-bg-secondary dark:text-dark-text ${
                            taxasAcimaDaRegra
                              ? "border-red-400"
                              : "border-gray-200 dark:border-dark-border"
                          }`}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-3">
                    <p
                      className={`min-w-0 text-xs ${taxasAcimaDaRegra ? "text-red-600 dark:text-red-400" : "text-gray-500 dark:text-dark-text-secondary"}`}
                    >
                      {!taxasPedidas ? (
                        `Regra: ${multaPercentual.replace(".", ",")}% e ${jurosPercentualAm.replace(".", ",")}% ao mês. Para baixar, digite a taxa.`
                      ) : descontoDigitado > 0 ? (
                        <>
                          Equivale a{" "}
                          <strong className="text-gray-900 dark:text-dark-text">
                            {String(descontoDigitado).replace(".", ",")}% de desconto
                          </strong>{" "}
                          na multa e juros.
                        </>
                      ) : (
                        taxasAcimaDaRegra
                          ? `Acima da regra (${multaPercentual.replace(".", ",")}% e ${jurosPercentualAm.replace(".", ",")}% ao mês). Aqui só dá para baixar a taxa.`
                          : "Igual à regra do acordo."
                      )}
                    </p>
                    {taxasPedidas && (
                      <button
                        type="button"
                        onClick={() => {
                          setTaxasPedidas(null);
                          setDescontoPercentual("0");
                          setDescontoOutroAberto(false);
                        }}
                        className="shrink-0 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-300"
                      >
                        Voltar à regra
                      </button>
                    )}
                  </div>
                </div>
              )}
              {!modoFechado && (
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    Desconto na multa e juros
                  </span>
                  <span className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                    {isGestor
                      ? "sem limite"
                      : descontoMaximoPercentual <= 0
                        ? "só com autorização"
                        : `até ${descontoMaximoPercentual}%`}
                  </span>
                </div>
                <div
                  className="mt-1.5 grid gap-1 rounded-xl border border-gray-200 bg-gray-100 dark:border-dark-border dark:bg-dark-bg-tertiary p-1"
                  style={{
                    gridTemplateColumns: `repeat(${opcoesDescontoAcordo.length + 1}, minmax(0, 1fr))`,
                  }}
                >
                  {opcoesDescontoAcordo.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setTaxasPedidas(null);
                        setDescontoPercentual(String(d));
                        setDescontoOutroAberto(false);
                      }}
                      className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                        !descontoOutro && Math.abs(descontoDigitado - d) < 0.001
                          ? "bg-white dark:bg-dark-bg-secondary text-green-700 dark:text-green-400 shadow-sm"
                          : "text-gray-600 dark:text-dark-text-secondary"
                      }`}
                    >
                      {d === 0 ? "Sem" : `${String(d).replace(".", ",")}%`}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setDescontoOutroAberto(true)}
                    className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                      descontoOutro
                        ? "bg-white dark:bg-dark-bg-secondary text-green-700 dark:text-green-400 shadow-sm"
                        : "text-gray-600 dark:text-dark-text-secondary"
                    }`}
                  >
                    {!isGestor && descontoMaximoPercentual <= 0 ? "Pedir desconto" : "Outro"}
                  </button>
                </div>
                {descontoOutro && (
                  <div className="relative mt-1.5">
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-label="Desconto em %"
                      value={descontoPercentual}
                      onChange={(e) => {
                        setTaxasPedidas(null);
                        setDescontoPercentual(
                          limitarDuasCasas(e.target.value.replace(",", ".")),
                        );
                      }}
                      className="w-full pl-3 pr-8 py-2.5 rounded-xl border border-gray-200 bg-white text-base font-semibold tabular-nums dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">
                      %
                    </span>
                  </div>
                )}
              </div>
              )}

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

              {!isGestor && descontoExcede && pedidoLiberacaoEmAnalise && (
                  <div className="p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/40 text-amber-800 dark:text-amber-300 text-sm rounded-xl flex items-center gap-2">
                    <Hourglass className="w-4 h-4 shrink-0" />
                    <span>
                      Você já pediu {pedidoLiberacao?.percentual_pedido}% ao
                      gestor e o pedido está em análise. Quando ele aprovar,
                      abra o acordo de novo.
                    </span>
                  </div>
              )}
              </div>
            </div>
          )}

          {!pedidoEnviado && step === 3 && (
            <div className="space-y-4 md:grid md:grid-cols-2 md:gap-4 md:space-y-0 md:items-start">
              {/* Hierarquia (22/12, usuario): o total e o numero principal;
                  embaixo, um bloco para cada assunto -- entrada, datas e
                  como paga o resto --, com o mesmo titulo e o mesmo campo. */}
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1 md:col-span-2">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <div className="text-sm font-medium text-gray-500 dark:text-dark-text-secondary">Total do acordo</div>
                  <div className="text-3xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text">
                    {formatCurrency(totalComAcrescimo)}
                  </div>
                </div>
                {etapa3Alterada && (
                  <button
                    type="button"
                    onClick={limparEtapa3}
                    title="Volta entrada, frequência, data e parcelas ao padrão"
                    className="pb-1 text-xs font-medium text-gray-500 hover:text-indigo-600 hover:underline dark:text-dark-text-secondary"
                  >
                    Limpar alterações
                  </button>
                )}
              </div>
              {/* 2 colunas no computador (usuario, 01/12) */}
              <div className="space-y-4">
              {/* Entrada: campo grande em R$ (01/12, como na simulacao) */}
              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    Entrada (Pix)
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setValorEntradaInput(
                        (parcelaFixa > 0
                          ? Math.min(parcelaFixa, totalNegociado)
                          : entradaParteIgual(numeroParcelas)
                        )
                          .toFixed(2)
                          .replace(".", ","),
                      )
                    }
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-300"
                  >
                    {parcelaFixa > 0 ? "igual à parcela" : "usar parte igual"}
                  </button>
                </div>
                {/* Valor e dia na mesma linha: a data e so da entrada. */}
                <div className="mt-2 grid grid-cols-2 gap-3">
                <div className="min-w-0">
                <label htmlFor="acordo-entrada" className="block text-xs font-medium text-gray-500 dark:text-dark-text-secondary">
                  Valor
                </label>
                <div className="relative mt-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    R$
                  </span>
                  <input
                    id="acordo-entrada"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0,00"
                    value={valorEntradaInput}
                    onChange={(e) => setValorEntradaInput(e.target.value)}
                    className="h-12 w-full pl-10 pr-3 rounded-xl border border-gray-200 bg-white text-lg font-semibold tabular-nums focus:ring-2 focus:ring-indigo-200 outline-none dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                  />
                </div>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary">Cliente pagou em</div>
                  <div className="mt-1 [&>button]:h-12 [&>button]:bg-white dark:[&>button]:bg-dark-bg-secondary max-sm:[&_span_span]:hidden">{campoDataEntrada}</div>
                </div>
                </div>
                {totalNegociado > 0 &&
                valorEntradaInput.trim() !== "" &&
                !(valorEntrada > 0 && valorEntrada < totalNegociado) && (
                  <p className="mt-2 text-xs text-red-600">
                    A entrada precisa ser maior que zero e menor que o total.
                  </p>
                )}
              </div>

              {/* Datas + parcelas (editar a mao continua possivel) */}
              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    Datas das parcelas
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditarParcelas(true)}
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-300"
                  >
                    {nDemais > 1 ? `Ver e editar as ${nDemais}` : "Ver e editar"}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary">1ª parcela em</div>
                    <div className="mt-1 [&>button]:h-12 [&>button]:bg-white dark:[&>button]:bg-dark-bg-secondary max-sm:[&_span_span]:hidden">
                      <SeletorData
                        campo
                        valor={dataPrimeiraParcela}
                        min={hoje}
                        titulo="Data da 1ª parcela"
                        ariaLabel="Mudar a data da 1ª parcela"
                        destaques={parcelas.slice(1).map((p) => p.data)}
                        onChange={escolherPrimeiraData}
                      />
                    </div>
                  </div>
                  {nDemais > 1 && (
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary">Última em</div>
                      <div className="mt-1 flex h-12 items-center text-sm tabular-nums text-gray-900 dark:text-dark-text">
                        {formatDate(ultimaParcela?.data ?? null)}
                      </div>
                    </div>
                  )}
                </div>
              </div>
              {!totalBate && (
                <p className="text-sm font-bold text-red-600">
                  Entrada ({formatCurrency(valorEntrada)}) + parcelas (
                  {formatCurrency(totalParcelas - valorEntrada)}) ={" "}
                  {formatCurrency(totalParcelas)} — não bate com o total de{" "}
                  {formatCurrency(totalNegociado)}.
                </p>
              )}
              </div>
              {/* Como paga o resto: periodicidade + planos com rolagem */}
              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    Como paga o resto
                  </div>
                  {valorEntrada > 0 && valorEntrada < totalComAcrescimo && (
                    <strong className="text-sm tabular-nums text-gray-900 dark:text-dark-text">
                      {formatCurrency(totalComAcrescimo - valorEntrada)}
                    </strong>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1 rounded-xl border border-gray-200 bg-gray-100 dark:border-dark-border dark:bg-dark-bg-tertiary p-1">
                  {PERIODICIDADES.map((p) => (
                    <button
                      key={p.valor}
                      type="button"
                      onClick={() => escolherPeriodicidade(p.valor)}
                      className={`rounded-lg py-2.5 md:py-2 text-sm font-medium transition-colors ${
                        periodicidade === p.valor
                          ? "bg-white dark:bg-dark-bg-secondary text-gray-900 dark:text-dark-text shadow-sm"
                          : "text-gray-600 dark:text-dark-text-secondary"
                      }`}
                    >
                      {p.rotulo}
                    </button>
                  ))}
                </div>
                {/* Parcela de valor fixo: todas iguais, a ultima com o resto
                    -- no lugar da lista de planos. Gestor (15/12) e todos os
                    cobradores (21/12/2026). */}
                {(
                  <div className="mt-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 flex-col items-start">
                        <label
                        htmlFor="acordo-parcela-fixa"
                        className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary"
                      >
                        Ou valor fixo por parcela
                      </label>
                        {parcelaFixaInput && (
                        <button
                          type="button"
                          onClick={() => setParcelaFixaInput("")}
                          className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-300"
                        >
                          voltar aos planos
                        </button>
                        )}
                      </div>
                      <div className="relative w-40 shrink-0">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                        R$
                      </span>
                      <input
                        id="acordo-parcela-fixa"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="opcional"
                        value={parcelaFixaInput}
                        onChange={(e) => setParcelaFixaInput(e.target.value)}
                        className="w-full pl-10 pr-3 py-2 rounded-xl border border-gray-200 bg-white text-sm font-semibold placeholder:font-normal tabular-nums outline-none focus:ring-2 focus:ring-indigo-200 dark:bg-dark-bg-secondary dark:border-dark-border dark:text-dark-text"
                      />
                    </div>
                    </div>
                    {parcelaFixaExcede && (
                      <p className="mt-1 text-xs text-red-600">
                        Daria {valoresParcelaFixa.length} parcelas (máximo {MAX_PARCELAS_VALOR_FIXO}). Aumente o valor.
                      </p>
                    )}
                  </div>
                )}
                {parcelaFixa > 0 ? (
                  <div className="mt-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-sm dark:border-indigo-900/40 dark:bg-indigo-900/20">
                    {(() => {
                      const n = valoresParcelaFixa.length;
                      const ultima = valoresParcelaFixa[n - 1] ?? 0;
                      const quebrada = Math.abs(ultima - parcelaFixa) >= 0.005;
                      const iguais = quebrada ? n - 1 : n;
                      return (
                        <>
                          <strong className="block tabular-nums text-gray-900 dark:text-dark-text">
                            {iguais > 0 && `${iguais}× ${formatCurrency(parcelaFixa)}`}
                            {quebrada && `${iguais > 0 ? " + " : ""}1× ${formatCurrency(ultima)}`}
                          </strong>
                          <span className="text-xs text-gray-600 dark:text-dark-text-secondary">
                            {n} parcela{n > 1 ? "s" : ""} · última em {formatDate(ultimaParcela?.data ?? null)}
                          </span>
                          {/* Aviso, nao trava (decisao do usuario, 21/12). */}
                          {quebrada && iguais > 0 && (
                            <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-400">
                              A última parcela fica menor ({formatCurrency(ultima)}): é o que sobra da divisão.
                            </span>
                          )}
                        </>
                      );
                    })()}
                  </div>
                ) : (
                <>
                <div className="mt-2 rounded-xl border border-gray-200 bg-white dark:border-dark-border dark:bg-dark-bg-secondary overflow-hidden">
                  {/* Lista no padrao do Receber pagamento (03/12): linhas baixas com
                      divisoria, altura fixa e seta de "tem mais" no lugar do aviso. */}
                  <ListaRolavel className="divide-y divide-gray-100 dark:divide-dark-border max-h-[38vh] md:max-h-[9.5rem]">
                    {planos.map((pl) => {
                      const on = pl.n === numeroParcelas;
                      return (
                        <li key={pl.n}>
                          <button
                            ref={on ? planoMarcadoRef : undefined}
                            type="button"
                            onClick={() => setNumeroParcelas(pl.n)}
                            aria-pressed={on}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 md:py-2 text-left text-sm transition-colors ${
                              on
                                ? "bg-indigo-50 dark:bg-indigo-900/20"
                                : "hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                            }`}
                          >
                            <span
                              className={`h-4 w-4 shrink-0 rounded-full border-2 ${on ? "border-indigo-600 bg-indigo-600 ring-2 ring-white ring-inset dark:ring-dark-bg" : "border-gray-300 dark:border-dark-border"}`}
                            />
                            <span className="flex-1 min-w-0">
                              <strong className="block tabular-nums text-gray-900 dark:text-dark-text">
                                {pl.n}× {formatCurrency(pl.valor)}
                              </strong>
                              {/* Acrescimo do parcelamento embaixo do valor (07/12). */}
                              {pl.acrescimo > 0 && (
                                <span className="block text-[11px] leading-tight text-amber-700 dark:text-amber-400">
                                  + {formatCurrency(pl.acrescimo)} de multa e juros do parcelamento
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                              até {formatDate(pl.ultima)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ListaRolavel>
                </div>
                <p className="mt-1.5 text-[11px] text-gray-500 dark:text-dark-text-secondary">
                  Parcela mínima de {formatCurrency(PARCELA_MINIMA)} · prazo de até {prazoMeses} meses (última até {formatDate(dataLimite)}).
                  {regraAcrescimo.multaPercentual + regraAcrescimo.jurosPercentualAm > 0 &&
                    ` Plano de ${regraAcrescimo.aPartirParcela} parcelas ou mais tem multa e juros do parcelamento em todas.`}
                </p>
                {/* Todos escolhem (21/12/2026): o cobrador com a parcela
                    minima; passou do prazo, pede os meses ao gestor. */}
                <div className="mt-1.5">
                  <OutraQuantidadeParcelas
                    atual={numeroParcelas}
                    limitePadrao={maxPlanos}
                    onEscolher={setNumeroParcelas}
                    gestor={isGestor}
                    restante={restoPlanos}
                    parcelaMinima={PARCELA_MINIMA}
                  />
                </div>
                </>
                )}
                {acrescimoTotal > 0 && (
                  <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                    + {formatCurrency(acrescimoTotal)} de multa e juros do parcelamento · total{" "}
                    {formatCurrency(totalComAcrescimo)}
                  </p>
                )}
                {acrescimoGestor > 0 && (
                  <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                    Inclui {textoAcrescimoGestor} nas parcelas depois da entrada · total{" "}
                    {formatCurrency(totalComAcrescimo)}
                  </p>
                )}
                {/* Prazo (21/12/2026): liberado, em analise ou passou. */}
                {!isGestor && mesesLiberados != null && (
                  <div className="mt-2 p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-100 dark:border-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-sm rounded-xl flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      O gestor liberou prazo de até {mesesLiberados} meses para
                      este cliente (válido até{" "}
                      {formatDate(pedidoPrazo?.valido_ate ?? null)}).
                      {pedidoPrazo?.resposta && ` “${pedidoPrazo.resposta}”`}
                    </span>
                  </div>
                )}
                {prazoExcede && pedidoPrazoEmAnalise && (
                  <div className="mt-2 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-100 dark:border-amber-900/40 text-amber-800 dark:text-amber-300 text-sm rounded-xl flex items-center gap-2">
                    <Hourglass className="w-4 h-4 shrink-0" />
                    <span>
                      Você já pediu {pedidoPrazo?.meses_pedido} meses ao gestor e
                      o pedido está em análise. Quando ele aprovar, abra o
                      acordo de novo.
                    </span>
                  </div>
                )}
                {prazoExcede && !pedidoPrazoEmAnalise && (
                  <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
                    A última parcela ({formatDate(ultimaParcela?.data ?? null)})
                    passa do prazo de {prazoMeses} meses. Aumente o valor, mude a
                    frequência ou peça {mesesPedido} meses ao gestor.
                  </p>
                )}
              </div>

            </div>
          )}

          {!pedidoEnviado && step === 4 && (
            // Mesmo desenho das etapas 3 e 5 (22/12, usuario). A escolha da
            // forma e o assunto; testemunha e rara e fica recolhida.
            <div className="space-y-4 md:grid md:grid-cols-2 md:gap-4 md:space-y-0 md:items-start">
              <div className="flex flex-wrap items-baseline gap-x-3 md:col-span-2">
                <div className="text-sm font-medium text-gray-500 dark:text-dark-text-secondary">
                  A receber nas parcelas
                </div>
                <div className="text-3xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text">
                  {formatCurrency(Math.max(totalComAcrescimo - valorEntrada, 0))}
                </div>
              </div>

              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
                <div
                  id="forma-parcelas-titulo"
                  className="text-sm font-semibold text-gray-800 dark:text-dark-text"
                >
                  Como o cliente vai pagar as parcelas?
                </div>
                <div
                  role="group"
                  aria-labelledby="forma-parcelas-titulo"
                  className="mt-2 grid grid-cols-2 gap-2"
                >
                  {FORMAS_PAGAMENTO_PARCELAS.map((forma) => {
                    const on = formaPagamentoParcelas === forma;
                    return (
                      <div
                        key={forma}
                        onClick={() => setFormaPagamentoParcelas(forma)}
                        className={`flex min-h-[2.75rem] cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm text-gray-900 transition-colors dark:text-dark-text ${
                          on
                            ? "border-teal-500 bg-teal-50 font-semibold dark:bg-dark-bg"
                            : "border-gray-200 bg-white hover:border-teal-500 dark:border-dark-border dark:bg-dark-bg"
                        }`}
                      >
                        <MarcaSelecao
                          marcado={on}
                          onChange={() => setFormaPagamentoParcelas(forma)}
                          titulo={forma}
                        />
                        {forma}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
                <div className="flex items-baseline justify-between gap-2">
                  <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    Testemunhas{" "}
                    <span className="font-normal text-gray-500 dark:text-dark-text-secondary">
                      (opcional)
                    </span>
                  </div>
                  {!testemunhasAbertas && (
                    <button
                      type="button"
                      onClick={() => setTestemunhasAbertas(true)}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-300"
                    >
                      + Adicionar
                    </button>
                  )}
                </div>
                {testemunhasAbertas ? (
                  <div className="mt-2 space-y-3">
                    {[
                      {
                        n: 1,
                        nome: testemunha1Nome,
                        setNome: setTestemunha1Nome,
                        cpf: testemunha1Cpf,
                        setCpf: setTestemunha1Cpf,
                      },
                      {
                        n: 2,
                        nome: testemunha2Nome,
                        setNome: setTestemunha2Nome,
                        cpf: testemunha2Cpf,
                        setCpf: setTestemunha2Cpf,
                      },
                    ].map((t) => (
                      <div key={t.n}>
                        <div className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary">
                          Testemunha {t.n}
                        </div>
                        <div className="mt-1 grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-2">
                          <input
                            type="text"
                            autoComplete="off"
                            placeholder="Nome completo"
                            aria-label={`Nome da testemunha ${t.n}`}
                            value={t.nome}
                            onChange={(e) => t.setNome(e.target.value)}
                            className="h-11 min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-indigo-200 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
                          />
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            placeholder="CPF"
                            aria-label={`CPF da testemunha ${t.n}`}
                            value={t.cpf}
                            onChange={(e) => t.setCpf(e.target.value)}
                            className="h-11 min-w-0 rounded-xl border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none focus:ring-2 focus:ring-indigo-200 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-gray-500 dark:text-dark-text-secondary">
                    Só se alguém for assinar o Termo junto com o cliente.
                  </p>
                )}
              </div>
            </div>
          )}

          {!pedidoEnviado && step === 5 && (
            // Mesmo desenho da etapa Parcelas (22/12, usuario): o valor a
            // receber no topo e um bloco para cada passo.
            <div className="space-y-4 md:grid md:grid-cols-2 md:gap-4 md:space-y-0 md:items-start">
              <div className="md:col-span-2">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <div className="text-sm font-medium text-gray-500 dark:text-dark-text-secondary">
                    Entrada a receber
                  </div>
                  <div className="text-3xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text">
                    {formatCurrency(valorEntrada)}
                  </div>
                </div>
                <p className="mt-0.5 text-xs text-gray-500 dark:text-dark-text-secondary">
                  O acordo só é criado depois que o Pix da entrada cair.
                </p>
              </div>

              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
                <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                  1. Cliente paga o Pix
                </div>
                {!credor.empresaChavePix ? (
                  <div className="mt-2 flex items-center gap-2 rounded-xl border border-amber-100 bg-amber-50 p-3 text-sm text-amber-700 dark:border-amber-900 dark:bg-dark-bg dark:text-amber-300">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    Nenhuma chave Pix cadastrada. Peça para o gestor configurar
                    em "Config. de Acordos".
                  </div>
                ) : (
                  <>
                    <div className="mt-2 flex items-center gap-4">
                      {pixQrDataUrl ? (
                        <img
                          src={pixQrDataUrl}
                          alt="QR Code Pix da entrada"
                          className="h-36 w-36 shrink-0 rounded-xl border border-gray-200 bg-white p-1.5 dark:border-dark-border"
                        />
                      ) : (
                        <div className="flex h-36 w-36 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-white text-gray-300 dark:border-dark-border">
                          <QrCode className="h-10 w-10" />
                        </div>
                      )}
                      <div className="min-w-0">
                        {credor.logoUrl && (
                          <img
                            src={credor.logoUrl}
                            alt=""
                            className="mb-2 h-6 max-w-[6rem] object-contain"
                          />
                        )}
                        <div className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary">Pix para</div>
                        <div className="break-words text-sm font-semibold text-gray-900 dark:text-dark-text">
                          {credor.empresaNome || "—"}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 text-xs font-medium text-gray-500 dark:text-dark-text-secondary">Código copia e cola</div>
                    <div className="mt-1 flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        aria-label="Código Pix copia e cola"
                        value={pixCopiaECola}
                        className="h-10 min-w-0 flex-1 truncate rounded-xl border border-gray-200 bg-white px-3 text-xs text-gray-500 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text-secondary"
                      />
                      <button
                        type="button"
                        onClick={copiarPix}
                        className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:bg-dark-bg dark:text-dark-text dark:hover:bg-dark-bg-tertiary"
                      >
                        {pixCopiado ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-green-600" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {pixCopiado ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                  </>
                )}
                {/* Unico lugar do PDF/WhatsApp nesta etapa (o rodape repetia,
                    e o texto de la nao levava o codigo Pix). */}
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-200 pt-3 dark:border-dark-border">
                  <EnviarPdfWhatsApp
                    gerar={gerarPdfProposta}
                    telefone={telefoneCliente}
                    texto={mensagemResumoAcordo()}
                    rotulo={pixCopiaECola ? "Enviar resumo e Pix" : "Enviar resumo"}
                  />
                  <BaixarPdf gerar={gerarPdfProposta} />
                </div>
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
                  <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                    2. Confirme o recebimento
                  </div>
                  <div className="mt-2 text-xs font-medium text-gray-500 dark:text-dark-text-secondary">Cliente pagou em</div>
                  <div className="mt-1 [&>button]:h-12 [&>button]:bg-white dark:[&>button]:bg-dark-bg">
                    {campoDataEntrada}
                  </div>
                  <div
                    onClick={() => setEntradaConfirmada((v) => !v)}
                    className={`mt-3 flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${
                      entradaConfirmada
                        ? "border-teal-500 bg-teal-50 dark:bg-dark-bg"
                        : "border-gray-200 bg-white hover:border-teal-500 dark:border-dark-border dark:bg-dark-bg"
                    }`}
                  >
                    <MarcaSelecao
                      marcado={entradaConfirmada}
                      onChange={() => setEntradaConfirmada((v) => !v)}
                      titulo="Confirmar que a entrada foi recebida"
                    />
                    <span className="text-sm text-gray-800 dark:text-dark-text">
                      Recebi <strong>{formatCurrency(valorEntrada)}</strong> via Pix
                      {entradaOutroDia ? (
                        <>
                          {" "}em <strong>{formatDate(dataEntrada)}</strong>
                        </>
                      ) : (
                        " hoje"
                      )}
                    </span>
                  </div>
                </div>

                  {escolheCreditoEntrada && (
                    <EscolhaCreditoAcordo
                      titulo={`A entrada de ${formatCurrency(valorEntrada)} conta para:`}
                      escolhido={creditoEntrada}
                      onEscolher={setCreditoEntrada}
                      opcoes={[
                        {
                          id: emNomeDe ?? "",
                          nome: nomeResponsavelAcordo,
                          dica: "Cobrador da carteira — entra no desempenho e na meta dele",
                        },
                        {
                          id: user?.id ?? "",
                          nome: `Eu (${user?.name ?? "gestor"})`,
                          dica: "Fica no seu nome",
                        },
                      ]}
                    />
                  )}
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  O Termo de Acordo para o cliente é gerado depois de criar.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-5 border-t border-gray-100 dark:border-dark-border shrink-0 space-y-2.5 relative z-10 bg-white dark:bg-dark-bg shadow-[0_-6px_16px_-10px_rgba(0,0,0,0.12)] dark:shadow-[0_-6px_16px_-10px_rgba(0,0,0,0.5)]">
          {/* Resumo nas etapas (01/12, como na simulacao). Na 2 nao: o total
              ja esta na caixa da conta, em destaque (03/12). */}
          {!pedidoEnviado && step !== 2 && (
            // Altura minima = a dos botoes PDF/WhatsApp: sem eles (etapas 1 e
            // 5) a linha encolhia e o rodape saia do lugar (22/12).
            <div className="flex min-h-[1.75rem] items-center justify-between gap-3 text-sm text-gray-800 dark:text-dark-text">
              <div className="min-w-0">
                {step === 1 ? (
                  <>
                    {gruposPorVenda.length > 1 && (
                      <>
                        {vendasMarcadas} de {gruposPorVenda.length} vendas ·{" "}
                      </>
                    )}
                    {selecionados.size}{" "}
                    {selecionados.size === 1 ? "parcela" : "parcelas"} ·{" "}
                    <strong className="tabular-nums">
                      {formatCurrency(saldoSelecionado)}
                    </strong>
                  </>
                ) : step === 3 && !(valorEntrada > 0) ? (
                  <span className="text-gray-500">
                    Digite a entrada de hoje para ver o plano.
                  </span>
                ) : nDemais === 0 ? (
                  <>
                    Total do acordo{" "}
                    <strong className="tabular-nums">
                      {formatCurrency(totalNegociado)}
                    </strong>
                  </>
                ) : (
                  <>
                    <strong className="tabular-nums">
                      {formatCurrency(valorEntrada)}
                    </strong>{" "}
                    {entradaOutroDia ? `em ${formatDate(dataEntrada)}` : "hoje"} +{" "}
                    <strong className="tabular-nums">
                      {nDemais}× {formatCurrency(valoresDemais[0] ?? 0)}
                    </strong>{" "}
                    <span className="text-gray-500">
                      {nDemais > 1 ? PERIODICIDADE_PLURAL[periodicidade] : ""}
                    </span>
                    {acrescimoTotal > 0 && (
                      <span className="block text-xs text-amber-700 dark:text-amber-400">
                        + {formatCurrency(acrescimoTotal)} de multa e juros do parcelamento · total{" "}
                        {formatCurrency(totalComAcrescimo)}
                      </span>
                    )}
                    {acrescimoGestor > 0 && (
                      <span className="block text-xs text-amber-700 dark:text-amber-400">
                        Inclui {formatCurrency(acrescimoGestor)} de acréscimo do gestor · total{" "}
                        {formatCurrency(totalComAcrescimo)}
                      </span>
                    )}
                  </>
                )}
              </div>
              {/* Padrao PDF (07/12, igual Simulacao e Extrato). */}
              {step >= 3 && step !== 5 && textoProposta && (
                <div className="flex shrink-0 items-center gap-1.5">
                  <BaixarPdf gerar={gerarPdfProposta} />
                  <EnviarPdfWhatsApp
                    gerar={gerarPdfProposta}
                    telefone={telefoneCliente}
                    texto={textoProposta}
                  />
                </div>
              )}
            </div>
          )}
          <div className="flex gap-3">
          {pedidoEnviado ? (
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
                title={selecionados.size === 0 ? "Marque ao menos uma parcela" : undefined}
                className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none disabled:cursor-not-allowed dark:disabled:bg-gray-700 dark:disabled:text-gray-400"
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
              {step === 2 &&
              !isGestor &&
              descontoExcede &&
              !pedidoLiberacaoEmAnalise ? (
                // Desconto acima do limite (03/12): o Continuar vira o pedido
                // ao gestor -- um cartao no meio da tela mudava a altura.
                <button
                  type="button"
                  onClick={() => setPedirLiberacaoAberto(true)}
                  title={`${descontoDigitado}% passa do seu limite. O gestor pode liberar.`}
                  className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all flex items-center justify-center gap-2"
                >
                  <Send className="w-4 h-4" />
                  Pedir {String(descontoDigitado).replace(".", ",")}% ao gestor
                </button>
              ) : step === 3 && prazoExcede && !pedidoPrazoEmAnalise ? (
                // Prazo acima do limite (21/12/2026): mesmo padrao do desconto.
                <button
                  type="button"
                  onClick={() => setPedirPrazoAberto(true)}
                  disabled={faltaParaPedirPrazo != null}
                  title={
                    faltaParaPedirPrazo ??
                    `A última parcela passa de ${prazoMeses} meses. O gestor pode liberar.`
                  }
                  className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all flex items-center justify-center gap-2 disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none disabled:cursor-not-allowed dark:disabled:bg-gray-700 dark:disabled:text-gray-400"
                >
                  <Send className="w-4 h-4" />
                  Pedir {mesesPedido} meses ao gestor
                </button>
              ) : (
              <button
                type="button"
                onClick={
                  step === 2
                    ? () => handleAvancarEncargos()
                    : step === 3
                      ? handleAvancarParcelas
                      : handleAvancarPagamento
                }
                disabled={faltaContinuar != null}
                title={faltaContinuar ?? undefined}
                className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none disabled:cursor-not-allowed dark:disabled:bg-gray-700 dark:disabled:text-gray-400"
              >
                Continuar
              </button>
              )}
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
                disabled={
                  loading ||
                  !step2Armado ||
                  !entradaConfirmada ||
                  creditoEntradaPendente
                }
                className="flex-1 px-4 py-3 bg-indigo-600 text-white font-bold rounded-xl hover:bg-indigo-700 shadow-lg shadow-indigo-200 dark:shadow-none transition-all disabled:bg-gray-300 disabled:text-gray-500 disabled:shadow-none disabled:cursor-not-allowed dark:disabled:bg-gray-700 dark:disabled:text-gray-400 flex items-center justify-center gap-2"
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
        </div>
          {confirmarDataAberto && step === 5 && (
            <ConfirmarDataPagamento
              oQue="da entrada"
              valor={valorEntrada}
              data={dataEntrada}
              hoje={hoje}
              onCorrigir={() => {
                setConfirmarDataAberto(false);
                setStep(3);
              }}
              onConfirmar={() => {
                setConfirmarDataAberto(false);
                void doCreateAcordo();
              }}
            />
          )}
          {/* Pedir liberacao de desconto: janela por cima do modal (03/12). */}
          {confirmarAcrescimoAberto && step === 2 && acrescimoGestor > 0 && (
            <JanelaSobreModal tituloId="confirmar-acrescimo-titulo">
              <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-2xl dark:bg-dark-bg-secondary">
                <h3
                  id="confirmar-acrescimo-titulo"
                  className="flex items-center gap-2 text-base font-semibold text-gray-900 dark:text-dark-text"
                >
                  <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" />
                  Fechar acima da dívida?
                </h3>
                <dl className="space-y-1.5 rounded-xl bg-gray-50 p-3 text-sm dark:bg-dark-bg">
                  <div className="flex justify-between gap-3">
                    <dt className="text-gray-600 dark:text-dark-text-secondary">Dívida com multa e juros</dt>
                    <dd className="tabular-nums text-gray-900 dark:text-dark-text">
                      {formatCurrency(totalSemDesconto)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-amber-700 dark:text-amber-400">Acréscimo do gestor</dt>
                    <dd className="tabular-nums font-semibold text-amber-700 dark:text-amber-400">
                      + {formatCurrency(acrescimoGestor)} (
                      {((acrescimoGestor / totalSemDesconto) * 100).toFixed(2).replace(".", ",")}%)
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-t border-gray-200 pt-1.5 dark:border-dark-border">
                    <dt className="font-semibold text-gray-900 dark:text-dark-text">Valor do acordo</dt>
                    <dd className="tabular-nums text-base font-bold text-gray-900 dark:text-dark-text">
                      {formatCurrency(valorFechado)}
                    </dd>
                  </div>
                </dl>
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  O acréscimo vai nas parcelas depois da entrada e conta como juros.
                </p>
                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => setConfirmarAcrescimoAberto(false)}
                    className="flex-1 px-4 py-3 border border-gray-200 text-gray-600 font-bold rounded-xl hover:bg-gray-50 transition-all dark:border-dark-border dark:text-dark-text-secondary"
                  >
                    Corrigir valor
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAvancarEncargos(true)}
                    className="flex-1 px-4 py-3 bg-amber-600 text-white font-bold rounded-xl hover:bg-amber-700 transition-all"
                  >
                    Sim, {formatCurrency(valorFechado)}
                  </button>
                </div>
              </div>
            </JanelaSobreModal>
          )}
          {pedirLiberacaoAberto &&
            !pedidoEnviado &&
            step === 2 &&
            !isGestor &&
            descontoExcede &&
            !pedidoLiberacaoEmAnalise && (
            <JanelaSobreModal tituloId="pedir-liberacao-titulo">
              <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-dark-bg-secondary">
                <div className="flex items-start justify-between gap-3">
                  <h3
                    id="pedir-liberacao-titulo"
                    className="text-base font-semibold text-gray-900 dark:text-dark-text"
                  >
                    Pedir liberação de {String(descontoDigitado).replace(".", ",")}% ao gestor
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPedirLiberacaoAberto(false)}
                    aria-label="Fechar"
                    className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-dark-bg-tertiary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                  Total sem desconto {formatCurrency(totalSemDesconto)} →
                  negociado{" "}
                  <strong className="text-gray-900 dark:text-dark-text">
                    {formatCurrency(totalNegociado)}
                  </strong>
                  .
                </p>
                {textoTaxasPedidas && (
                  <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                    Taxas pedidas:{" "}
                    <strong className="text-gray-900 dark:text-dark-text">
                      {textoTaxasPedidas}
                    </strong>
                    .
                  </p>
                )}
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  O gestor aprova este percentual ou um menor; a liberação vale
                  3 dias.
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
                  rows={3}
                  autoFocus
                  placeholder="Por que este desconto? (ex.: cliente paga a entrada hoje com este desconto)"
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm dark:bg-dark-bg dark:border-dark-border dark:text-dark-text"
                />
                {erroLiberacao && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {erroLiberacao}
                  </p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPedirLiberacaoAberto(false)}
                    className="px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => void enviarPedidoLiberacao()}
                    disabled={enviandoLiberacao}
                    className="flex-1 px-4 py-2.5 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Send className="w-4 h-4" />
                    {enviandoLiberacao ? "Enviando…" : "Enviar pedido ao gestor"}
                  </button>
                </div>
              </div>
            </JanelaSobreModal>
          )}
          {/* Pedir prazo ao gestor (21/12/2026): mesma janela do desconto. */}
          {pedirPrazoAberto &&
            !pedidoEnviado &&
            step === 3 &&
            prazoExcede &&
            !pedidoPrazoEmAnalise && (
            <JanelaSobreModal tituloId="pedir-prazo-titulo">
              <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-dark-bg-secondary">
                <div className="flex items-start justify-between gap-3">
                  <h3
                    id="pedir-prazo-titulo"
                    className="text-base font-semibold text-gray-900 dark:text-dark-text"
                  >
                    Pedir prazo de {mesesPedido} meses ao gestor
                  </h3>
                  <button
                    type="button"
                    onClick={() => setPedirPrazoAberto(false)}
                    aria-label="Fechar"
                    className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-dark-bg-tertiary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-sm text-gray-600 dark:text-dark-text-secondary">
                  {nDemais} parcela{nDemais > 1 ? "s" : ""}{" "}
                  {nDemais > 1 ? PERIODICIDADE_PLURAL[periodicidade] : ""}, a
                  última em{" "}
                  <strong className="text-gray-900 dark:text-dark-text">
                    {formatDate(ultimaParcela?.data ?? null)}
                  </strong>{" "}
                  · total {formatCurrency(totalComAcrescimo)}. O seu limite é de{" "}
                  {prazoMesesCfg} meses.
                </p>
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  O gestor aprova este prazo ou um menor; a liberação vale 3
                  dias.
                </p>
                {pedidoPrazo?.decisao === "recusado" && (
                  <p className="text-xs text-red-600 dark:text-red-400">
                    Último pedido ({pedidoPrazo.meses_pedido} meses) recusado: “
                    {pedidoPrazo.resposta}”
                  </p>
                )}
                <textarea
                  value={motivoPrazo}
                  onChange={(e) => setMotivoPrazo(e.target.value)}
                  rows={3}
                  autoFocus
                  placeholder="Por que este prazo? (ex.: cliente só consegue pagar R$ 113 por mês)"
                  className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-white text-sm dark:bg-dark-bg dark:border-dark-border dark:text-dark-text"
                />
                {erroPrazo && (
                  <p className="text-xs text-red-600 dark:text-red-400">{erroPrazo}</p>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPedirPrazoAberto(false)}
                    className="px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text-secondary dark:hover:bg-dark-bg-tertiary"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => void enviarPedidoPrazo()}
                    disabled={enviandoPrazo}
                    className="flex-1 px-4 py-2.5 bg-indigo-600 text-white text-sm font-semibold rounded-xl hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <Send className="w-4 h-4" />
                    {enviandoPrazo ? "Enviando…" : "Enviar pedido ao gestor"}
                  </button>
                </div>
              </div>
            </JanelaSobreModal>
          )}
          {/* Editar as parcelas: janela por cima do proprio modal, no padrao
              do Receber pagamento (03/12). Abrir a lista no lugar fazia o
              modal crescer. */}
          {editarParcelas && step === 3 && (
            <JanelaSobreModal tituloId="editar-parcelas-titulo">
              <div className="flex max-h-full w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl dark:bg-dark-bg-secondary">
                <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-dark-border">
                  <h3
                    id="editar-parcelas-titulo"
                    className="text-base font-semibold text-gray-900 dark:text-dark-text"
                  >
                    Parcelas do acordo
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditarParcelas(false)}
                    aria-label="Fechar"
                    className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-dark-bg-tertiary"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-2 overflow-y-auto p-4">
                  {recalcNotice && (
                    <p className="text-xs text-amber-600 bg-amber-50 border border-amber-100 rounded-lg px-3 py-2">
                      Seleção mudou — parcelas recalculadas, revise os valores.
                    </p>
                  )}
                  {/* A entrada aparece junto (22/12, usuario); o valor dela
                      se muda no campo da etapa. */}
                  <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2 dark:border-indigo-900 dark:bg-dark-bg">
                    <div className="w-[9.25rem] shrink-0">
                      <div className="text-xs font-semibold text-gray-600 dark:text-dark-text-secondary">
                        Entrada (Pix)
                      </div>
                      <div className="font-semibold tabular-nums text-gray-900 dark:text-dark-text">
                        {formatCurrency(valorEntrada)}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-0.5 text-xs text-gray-600 dark:text-dark-text-secondary">
                        Cliente pagou em
                      </div>
                      {campoDataEntrada}
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-200 dark:border-dark-border overflow-hidden">
                    <ListaRolavel className="divide-y divide-gray-100 dark:divide-dark-border max-h-[45vh] md:max-h-[20rem]">
                      {demaisIndices.map((realIndex, posicao) => {
                        const p = parcelas[realIndex];
                        return (
                          <li
                            key={realIndex}
                            className="flex items-center gap-2 px-3 py-1.5"
                          >
                            <span className="w-7 shrink-0 text-xs tabular-nums text-gray-400">
                              {posicao + 1}ª
                            </span>
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              onWheel={(e) => e.currentTarget.blur()}
                              value={p.valor}
                              onChange={(e) =>
                                updateParcela(realIndex, "valor", e.target.value)
                              }
                              aria-label={`Valor da parcela ${posicao + 1}`}
                              className="w-28 shrink-0 px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 text-sm tabular-nums dark:bg-dark-bg dark:border-dark-border dark:text-dark-text"
                            />
                            {(parcelasFinais[realIndex]?.multa ?? 0) +
                              (parcelasFinais[realIndex]?.juros ?? 0) >
                              0 && (
                              <span
                                className="shrink-0 text-[11px] tabular-nums text-amber-700 dark:text-amber-400"
                                title="Multa e juros do parcelamento"
                              >
                                +{" "}
                                {formatCurrency(
                                  (parcelasFinais[realIndex]?.multa ?? 0) +
                                    (parcelasFinais[realIndex]?.juros ?? 0),
                                )}
                              </span>
                            )}
                            <div className="min-w-0 flex-1">
                              <SeletorData
                                campo
                                valor={p.data}
                                min={hoje}
                                titulo={`Parcela ${posicao + 1}`}
                                ariaLabel={`Data da parcela ${posicao + 1}`}
                                onChange={(v) =>
                                  updateParcela(realIndex, "data", v)
                                }
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => removerParcela(realIndex)}
                              className="p-1.5 text-red-400 hover:text-red-600"
                              aria-label={`Remover a parcela ${posicao + 1}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </li>
                        );
                      })}
                    </ListaRolavel>
                  </div>
                  <button
                    type="button"
                    onClick={adicionarParcela}
                    className="text-xs font-bold text-indigo-600 flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> adicionar parcela
                  </button>
                </div>
                <div className="flex items-center gap-3 border-t border-gray-100 px-4 py-3 dark:border-dark-border">
                  <p
                    className={`flex-1 text-xs font-semibold ${totalBate ? "text-emerald-600" : "text-red-600"}`}
                  >
                    {totalBate
                      ? `Entrada + parcelas = ${formatCurrency(totalParcelas)} ✓`
                      : `Entrada + parcelas = ${formatCurrency(totalParcelas)}, o total é ${formatCurrency(totalNegociado)}`}
                  </p>
                  <button
                    type="button"
                    onClick={() => setEditarParcelas(false)}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-sm font-semibold text-white hover:bg-indigo-700"
                  >
                    Pronto
                  </button>
                </div>
              </div>
            </JanelaSobreModal>
          )}
        </form>
      </div>

      {aVencerPendentes.length > 0 && (
        <AvisoTitulosAVencer
          aVencer={aVencerPendentes}
          temVencido={temVencidoSelecionado}
          onRevisar={() => {
            setAVencerPendentes([]);
            setStep(1);
          }}
          onSoVencidos={() => {
            const fora = new Set(aVencerPendentes.map((t) => t.collectionId));
            setSelecionados(
              new Set([...selecionados].filter((id) => !fora.has(id))),
            );
            setAVencerPendentes([]);
            // O total mudou: depois da etapa 1, volta para rever as parcelas.
            setStep(step === 1 ? 2 : 3);
          }}
          onIncluir={confirmarComAVencer}
        />
      )}
    </div>
  );
};

export default AcordoModal;
