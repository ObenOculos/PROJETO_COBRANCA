import React, { useState, useEffect } from "react";
import AddressHistoryViewer from "./AddressHistoryViewer";
import ContatosCliente, { ApelidoEditavel } from "./ContatosCliente";
import ObservacoesCliente from "./ObservacoesCliente";
import {
  Unificacao,
  unificacoesDoCliente,
} from "../../services/clientesUnificacoes";
import CadastroClienteModal, { AbaCadastro } from "./CadastroClienteModal";
import {
  X,
  ChevronDown,
  ChevronRight,
  Edit,
  CreditCard,
  AlertTriangle,
  Phone,
  PhoneCall,
  Handshake,
  Calculator,
  MoreHorizontal,
  Store,
  Copy,
  Check,
  Banknote,
  Clock,
  Percent,
  FileText,
  StickyNote,
} from "lucide-react";
import {
  ClientGroup,
  Collection,
  ScheduledVisit,
  UserType,
  isCollectorType,
} from "../../types";
import {
  formatCurrency,
  calculateOverdueDays,
} from "../../utils/formatters";
import { isForaDaCobranca, seloForaDaCobranca } from "../../types/status";
import {
  clientBalanceSplit,
  clientMaxOverdueDays,
  clientStoresForDisplay,
  hasInstallmentBalance,
  round2,
  tituloForaDeAcordo,
  descontoNegociado,
  pagamentosDaParcela,
  valorEmCheque,
  valorPerda,
} from "../../filters/clientStatus";
import { parseAndNormalizeDate, toYYYYMMDD } from "../../filters/dates";
import {
  encargoCliente,
  encargoParcela,
  isTituloCiclone,
} from "../../filters/encargos";
import { rotuloDaVenda, tituloDaParcela } from "../../filters/sales";
import { useCollection } from "../../contexts/CollectionContext";
import { todayLocalStr } from "../../config/visitStatus";
import { useClientBirthDate } from "../../hooks/useClientBirthDate";
import { razaoSocialDistinta } from "../../utils/clienteNome";
import { useAuth } from "../../contexts/AuthContext";

import GeneralPaymentModal from "./GeneralPaymentModal";
import CorrigirPagamentoModal from "./CorrigirPagamentoModal";
import AtribuirPagamentoModal from "./AtribuirPagamentoModal";
import AtribuirExcecaoModal from "./AtribuirExcecaoModal";
import LogContactModal from "./LogContactModal";
import CancelContactModal from "./CancelContactModal";
import AcordoModal, { SimulacaoAcordo } from "./AcordoModal";
import SimularAcordoModal from "./SimularAcordoModal";
import AcordoDetailModal from "./AcordoDetailModal";
import LinhaDoTempoCliente from "./LinhaDoTempoCliente";
import { PainelChequeFicha, SeloCheque } from "./SeloChequeFicha";
import { useCondicaoCheque } from "../../hooks/useCondicaoCheque";
import AvisoTopo from "../common/AvisoTopo";
import { abrirPdfComNome } from "../../utils/abrirPdf";
import {
  CHAVE_ACORDO,
  ChaveExtrato,
  montarExtratoDivida,
  opcoesDoExtrato,
} from "../../filters/extratoDivida";
import JanelaSobreModal from "../common/JanelaSobreModal";
import { MarcaSelecao } from "../common/KitListaGestor";
import { SaldoAberto } from "../common/SaldoAberto";
import {
  gerarExtratoDividaPdf,
  nomeArquivoExtratoDivida,
} from "../../utils/extratoDividaPdf";
import EnviarPdfWhatsApp from "../common/EnviarPdfWhatsApp";
import { resolverCredorAcordo } from "../../utils/credorAcordo";
import {
  USER_TYPE_LABELS,
  isWalletCollectorType,
  podeFazerAcordo,
} from "../../config/profiles";

interface ClientDetailModalProps {
  clientGroup: ClientGroup;
  userType: UserType;
  /** `acordoMexeu`: um acordo foi criado ou o detalhe de um acordo foi
   * aberto (onde se cancela). Sao as unicas acoes da ficha que mudam
   * parcelas sem recarregar a carteira sozinhas -- quem fecha a ficha usa
   * isto para so recarregar quando precisa (item 65). */
  onClose: (acordoMexeu?: boolean) => void;
  /** Abre ja na lista de vendas com esta venda expandida (ex.: "Ver
   * detalhes da venda" na Cobrancas). */
  vendaInicial?: number;
  /** Veio do Atender ("Cliente diz que ja pagou" com comprovante): abre
   * direto o registro do pagamento (do acordo, se houver). */
  abrirPagamento?: boolean;
}

// ============================================
// COMPONENTES AUXILIARES MINIMALISTAS
// ============================================

// Formatar data no padrão brasileiro
// Campo da faixa de identificacao da Ficha: caixa cinza, sempre visivel;
// sem valor mostra o texto de vazio em vez de sumir (pedido 08/12).
const CampoFicha: React.FC<{
  rotulo: string;
  children?: React.ReactNode;
  vazio?: string;
  /** De onde vem o dado ("do Ciclone" / "da SSÓtica"): vira a dica do campo. */
  fonte?: string;
  className?: string;
}> = ({ rotulo, children, vazio = "Não informado", fonte, className = "" }) => {
  const temValor =
    children !== null && children !== undefined && children !== "";
  return (
    <div
      className={`rounded-lg bg-gray-100 border border-gray-200 px-3 py-2 min-w-0 ${className}`}
      title={fonte ? `Vem ${fonte}; correções são feitas lá` : undefined}
    >
      <dt className="text-[11px] text-gray-500">{rotulo}</dt>
      <dd
        className={
          temValor
            ? "font-semibold text-gray-900 break-words"
            : "text-xs italic text-gray-400"
        }
      >
        {temValor ? children : vazio}
      </dd>
    </div>
  );
};

/** Colunas das parcelas da venda (15/12). Computador: Parcela | Vencimento |
 * Pago em | Valor | Pago lado a lado. Celular: 2 linhas por parcela --
 * "Parcela ... Valor" e "Venc. · Pago ... ✓ pago" (ordem via `order-*`; o
 * bloco das datas vira `contents` no computador). */
const GRADE_PARCELAS =
  "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_6.5rem_7.5rem] gap-x-3 gap-y-0.5";

const formatDate = (dateString: string | null): string => {
  if (!dateString) return "-";

  try {
    // Trata apenas a parte de DATA (ignora hora/fuso). Isso evita o
    // deslocamento de -1 dia quando o valor vem como ISO com timezone
    // (ex.: "2023-08-26T00:00:00Z"), que ao virar horario local recuava o dia.
    let day: number, month: number, year: number;

    if (dateString.includes("-")) {
      // ISO: YYYY-MM-DD (com ou sem "T...")
      const [y, m, d] = dateString.split("T")[0].split("-");
      year = parseInt(y, 10);
      month = parseInt(m, 10);
      day = parseInt(d, 10);
    } else if (dateString.includes("/")) {
      // Brasileiro: DD/MM/YYYY
      const [d, m, y] = dateString.split("/");
      day = parseInt(d, 10);
      month = parseInt(m, 10);
      year = parseInt(y, 10);
    } else {
      return dateString;
    }

    if (isNaN(day) || isNaN(month) || isNaN(year)) {
      console.warn("Data inválida:", dateString);
      return dateString;
    }

    return `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}`;
  } catch (error) {
    console.error("Erro ao formatar data:", dateString, error);
    return dateString; // Retorna a string original em caso de erro
  }
};

// Formatar dias de atraso de forma intuitiva
const formatDaysOverdue = (days: number | null): string => {
  if (!days || days <= 0) return "";

  // Os dias que sobram sao o resto DEPOIS de tirar anos e meses: `days % 30`
  // sozinho ignorava os anos (400 dias saia "1ano 1mês 10d" em vez de 5d).
  const years = Math.floor(days / 365);
  const months = Math.floor((days % 365) / 30);
  const remainingDays = (days % 365) % 30;

  const parts: string[] = [];

  if (years > 0) {
    parts.push(`${years}${years === 1 ? "ano" : "a"}`);
  }
  if (months > 0) {
    parts.push(`${months}${months === 1 ? "mês" : "m"}`);
  }
  if (remainingDays > 0 || parts.length === 0) {
    parts.push(`${remainingDays}d`);
  }

  return parts.join(" ");
};

// Badge de status minimalista (outline)
const StatusBadge: React.FC<{
  status: "pending" | "partially_paid" | "fully_paid";
}> = ({ status }) => {
  const styles = {
    fully_paid: "text-green-600 border-green-300 bg-green-50",
    partially_paid: "text-amber-600 border-amber-300 bg-amber-50",
    pending: "text-red-600 border-red-300 bg-red-50",
  };

  const labels = {
    fully_paid: "Pago",
    partially_paid: "Parcial",
    pending: "Pendente",
  };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs border ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
};

// Item 102: parte da parcela baixada como perda no CAIXA GERAL do Ciclone
// (o sync grava em valor_perda; ja esta dentro de `desconto`). Nao e
// pagamento: a etiqueta deixa isso claro no lugar de "desc."/"Pago".
const perdaDaParcela = valorPerda;

const TEXTO_PERDA =
  "Baixado no Ciclone como perda: o título saiu da cobrança, mas o dinheiro não entrou.";

const EtiquetaPerda: React.FC<{ valor?: number }> = ({ valor }) => (
  <span
    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
    title={TEXTO_PERDA}
  >
    Baixado como perda
    {valor !== undefined && (
      <span className="font-bold">{formatCurrency(valor)}</span>
    )}
  </span>
);

// Item 139: cheque pre-datado a compensar (o sync grava em valor_em_cheque;
// ja esta dentro de `desconto`). Vira recebido na data do cheque.
const textoCheque = (proximo: string | null | undefined) =>
  `Pago em cheque pré-datado que ainda não compensou${
    proximo ? ` (próximo em ${formatDate(proximo)})` : ""
  }. Não entra na cobrança e vira recebido na data do cheque.`;

const EtiquetaCheque: React.FC<{ valor?: number; proximo?: string | null }> = ({
  valor,
  proximo,
}) => (
  <span
    className="inline-flex items-center gap-1 rounded-md border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800"
    title={textoCheque(proximo)}
  >
    Em cheque, a compensar
    {valor !== undefined && (
      <span className="font-bold">{formatCurrency(valor)}</span>
    )}
  </span>
);

// Situacao de uma parcela no detalhe. Decidida pelos VALORES (saldo), nao
// pelo texto de `status`: o Ciclone grava "recebido" (sem "pago") e ha
// "Pago"/"Pago Parcial" com saldo -- ver hasInstallmentBalance.
// "em_acordo" (02/12): parcela com saldo de cliente com acordo ATIVO -- a
// divida foi renegociada; quem conta agora sao as parcelas do acordo.
type SituacaoParcela = "fora" | "quitada" | "atrasada" | "a_vencer" | "em_acordo";

const situacaoParcela = (
  installment: Pick<
    Collection,
    "status" | "valor_original" | "valor_recebido" | "desconto"
  >,
  diasAtraso: number,
): SituacaoParcela => {
  if (isForaDaCobranca(installment.status)) return "fora";
  if (!hasInstallmentBalance(installment)) return "quitada";
  return diasAtraso > 0 ? "atrasada" : "a_vencer";
};

const DOT_SITUACAO: Record<SituacaoParcela, string> = {
  fora: "bg-gray-300",
  quitada: "bg-green-500",
  atrasada: "bg-red-500",
  a_vencer: "bg-gray-400",
  em_acordo: "bg-indigo-400",
};

// Indicador de status para parcelas (dot)
const InstallmentStatusDot: React.FC<{ situacao: SituacaoParcela }> = ({
  situacao,
}) => (
  <div
    className={`w-2 h-2 rounded-full ${DOT_SITUACAO[situacao]} flex-shrink-0`}
  />
);


const ClientDetailModal: React.FC<ClientDetailModalProps> = ({
  clientGroup,
  userType,
  onClose,
  vendaInicial,
  abrirPagamento,
}) => {
  const {
    getSalesByClient,
    calculateSaleBalance,
    refreshCollections,
    scheduledVisits,
    users,
    getAcordoAtivoDoCliente,
    getAcordosAtivosDoCliente,
    atualizarAcordosSeAntigos,
    clientesRegistry,
    acordoAtivoOverdueMap,
    cadastroCredor,
    recarregarEnderecosAtuais,
    fetchParcelasTituloDoAcordo,
  } = useCollection();
  const { user } = useAuth();
  const nomePorUsuario = React.useMemo(
    () => new Map(users.map((u) => [u.id, u.name])),
    [users],
  );

  // Espelho do ERP Ciclone (somente leitura). Lido direto do cadastro porque o
  // ClientGroup chega de varias telas e nem todas montam esses campos.
  const cadastroErp = clientesRegistry.get(clientGroup.document);
  const razaoSocial = razaoSocialDistinta(
    cadastroErp?.razao_social,
    clientGroup.client,
  );
  const codigoErp = cadastroErp?.codigo_cliente_erp?.trim() || undefined;
  // Cliente da SSOtica: o codigo da loja e o Cliente ID de la.
  const codigoSsotica =
    cadastroErp?.codigo_cliente_ssotica?.trim() || undefined;
  const observacaoLoja =
    (codigoErp
      ? cadastroErp?.observacao_erp
      : cadastroErp?.observacao_ssotica ?? cadastroErp?.observacao_erp
    )?.trim() || undefined;
  // "do Ciclone" / "da SSÓtica": usado na dica dos campos do sistema da loja.
  const sistemaLoja = codigoErp
    ? "do Ciclone"
    : codigoSsotica
      ? "da SSÓtica"
      : undefined;
  // CPF tem 11 digitos; CNPJ (empresa) nao tem data de nascimento.
  const ehPessoaFisica =
    (clientGroup.document || "").replace(/\D/g, "").length === 11;
  const iniciaisCliente =
    (clientGroup.client || "")
      .split(/\s+/)
      // "da", "de", "e" nao entram nas iniciais.
      .filter((p) => p.length > 2)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?";


  const [isGeneralPaymentModalOpen, setIsGeneralPaymentModalOpen] =
    useState(false);
  const [showAcordoAtivoConfirm, setShowAcordoAtivoConfirm] = useState(false);
  const [isGeneralEditModalOpen, setIsGeneralEditModalOpen] = useState(false);
  const [view, setView] = useState<"vendas" | "dados" | "historico">("vendas");
  const [expandedSales, setExpandedSales] = useState<Set<number>>(
    () => new Set(vendaInicial != null ? [vendaInicial] : []),
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const birthDate = useClientBirthDate(clientGroup.document);
  // Idade pela data de calendario (YYYY-MM-DD), sem passar por Date/UTC.
  const idadeCliente = (() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate || "");
    if (!m) return null;
    const [ha, hm, hd] = todayLocalStr().split("-").map(Number);
    const idade =
      ha - Number(m[1]) - (hm * 100 + hd < Number(m[2]) * 100 + Number(m[3]) ? 1 : 0);
    return idade >= 0 && idade < 120 ? idade : null;
  })();


  // Desabilitar scroll do body quando o modal estiver aberto
  React.useEffect(() => {
    const originalBodyOverflow = window.getComputedStyle(
      document.body,
    ).overflow;
    const originalDocElementOverflow = window.getComputedStyle(
      document.documentElement,
    ).overflow;

    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = originalBodyOverflow;
      document.documentElement.style.overflow = originalDocElementOverflow;
    };
  }, []);

  // Obter vendas do cliente usando a nova estrutura
  const clientSales = React.useMemo(() => {
    return getSalesByClient(clientGroup.document);
  }, [getSalesByClient, clientGroup.document, refreshKey]);

  // Atraso do cliente: MESMA regra da carteira (clientMaxOverdueDays) -- com
  // acordo ativo segue o cronograma do acordo, nao o vencimento original dos
  // titulos. Montado sobre clientSales (com quitados/cancelados) porque o
  // clientGroup recebido pode vir de telas que nao trazem todas as vendas.
  const acordoAtivo = getAcordoAtivoDoCliente(clientGroup.document);
  const atrasoCliente = clientMaxOverdueDays(
    { document: clientGroup.document, sales: clientSales },
    acordoAtivoOverdueMap,
  );
  // Vencido x a vencer do cabecalho: mesma regra da carteira (item 34).
  const saldoCliente = clientBalanceSplit(
    { document: clientGroup.document, sales: clientSales },
    acordoAtivoOverdueMap,
  );
  // Item 67: multa e juros do Ciclone sobre o vencido (referencia de hoje).
  const encargoFicha =
    saldoCliente.vencido > 0.01
      ? encargoCliente(
          { document: clientGroup.document, sales: clientSales },
          acordoAtivoOverdueMap,
        )
      : null;
  // 16/12: parcelas do titulo que o PROPRIO acordo gerou no Ciclone. Elas
  // sao o acordo (o cliente paga estas), nao divida renegociada por ele:
  // mostram a situacao real e o selo "Parcela do acordo", nunca "Em acordo".
  // Falha na busca: conjunto vazio (fica como antes, tudo "Em acordo").
  // 17/12: de TODOS os acordos ativos (acordo por venda).
  const idsAcordosAtivos = getAcordosAtivosDoCliente(clientGroup.document)
    .map((a) => a.id)
    .join(",");
  const [parcelasDoAcordo, setParcelasDoAcordo] = useState<Set<number>>(
    () => new Set(),
  );
  useEffect(() => {
    setParcelasDoAcordo(new Set());
    if (!idsAcordosAtivos) return;
    let ativo = true;
    Promise.all(idsAcordosAtivos.split(",").map((id) => fetchParcelasTituloDoAcordo(id)))
      .then((listas) => {
        if (ativo) setParcelasDoAcordo(new Set(listas.flat()));
      })
      .catch((err) =>
        console.error("Erro ao buscar o título do acordo no Ciclone:", err),
      );
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsAcordosAtivos]);
  const [menuMaisAberto, setMenuMaisAberto] = useState(false);
  // Item 87: condicao de cheque -- selo ao lado do nome (detalhe ao clicar);
  // marcar/desmarcar no menu "Mais acoes" do gestor.
  const cheque = useCondicaoCheque(clientGroup.document);
  const [chequeDetalheAberto, setChequeDetalheAberto] = useState(false);
  const [chequeFormAberto, setChequeFormAberto] = useState(false);
  // Celular: a conta "vencido + multa + juros" fica recolhida.
  const [contaEncargoAberta, setContaEncargoAberta] = useState(false);
  // Numero do titulo/venda copiado (para buscar no Ciclone/SSOtica).
  const [numeroCopiado, setNumeroCopiado] = useState<number | null>(null);
  const copiarNumero = (numero: number) => {
    void navigator.clipboard?.writeText(String(numero)).then(() => {
      setNumeroCopiado(numero);
      window.setTimeout(() => setNumeroCopiado(null), 1500);
    });
  };
  // Item 66: cliente pagou na loja depois da cobranca -> pedido ao gestor.
  const [isAtribuirOpen, setIsAtribuirOpen] = useState(false);
  // Exceção do gestor (17/11): atribui direto ao cobrador, com motivo.
  const [isExcecaoOpen, setIsExcecaoOpen] = useState(false);
  // Loja(s) do cliente (a primeira e a da parcela em aberto mais antiga).
  const lojasCliente = clientStoresForDisplay({ sales: clientSales });

  // Saldo de cada venda calculado UMA vez e reaproveitado (pendencia, abas e
  // lista). Antes era recalculado em cada uso e a cada clique no modal.
  const saldoPorVenda = React.useMemo(() => {
    const saldos = new Map<number, ReturnType<typeof calculateSaleBalance>>();
    clientSales.forEach((sale) => {
      saldos.set(
        sale.saleNumber,
        calculateSaleBalance(sale.saleNumber, clientGroup.document),
      );
    });
    return saldos;
  }, [clientSales, calculateSaleBalance, clientGroup.document]);
  const saldoDaVenda = (saleNumber: number) =>
    saldoPorVenda.get(saleNumber) ??
    calculateSaleBalance(saleNumber, clientGroup.document);

  // Gestor atende e faz acordo pelo cobrador (2026-11-10, migration
  // 20261110000004): em cada registro escolhe se fica em nome do cobrador
  // da carteira do cliente ou no dele. Mesmos modais do cobrador (Atender,
  // Acordo) -- a regra fica num lugar so.
  const souGestor = userType === "manager";
  // Ficha unica (item 43, etapa 4): cobrador de carteira tambem atende e faz
  // acordo por aqui, sempre no proprio nome (sem a escolha do gestor).
  const podeAtender = souGestor || isWalletCollectorType(userType);
  const cobradorDaCarteira = React.useMemo(() => {
    const ids = new Set<string>();
    clientSales.forEach((sale) =>
      sale.installments.forEach((i) => {
        if (i.user_id && hasInstallmentBalance(i)) ids.add(i.user_id);
      }),
    );
    // Titulos em aberto com mais de um cobrador: ambiguo, so "eu".
    if (ids.size !== 1) return null;
    return users?.find((u) => u.id === Array.from(ids)[0]) ?? null;
  }, [clientSales, users]);
  const [emNomeDoCobrador, setEmNomeDoCobrador] = useState(true);
  const emNomeDe =
    souGestor && emNomeDoCobrador && cobradorDaCarteira
      ? cobradorDaCarteira.id
      : null;
  // Acordo em nome de quem faz acordo (01/12: o externo tambem).
  const acordoEmNomeDe =
    emNomeDe &&
    cobradorDaCarteira &&
    cobradorDaCarteira.type !== "manager" &&
    podeFazerAcordo(cobradorDaCarteira.type)
      ? emNomeDe
      : null;
  // Ver `onClose`: criar acordo ou abrir o detalhe de um (cancelamento).
  const acordoMexeuRef = React.useRef(false);
  const fecharFicha = () => onClose(acordoMexeuRef.current);
  const [isAtenderOpen, setIsAtenderOpen] = useState(false);
  // Cancelar o contato agendado a partir do Atender da Ficha (antes so o
  // Atender da lista do cobrador oferecia, ver CollectorDashboard).
  const [cancelarContato, setCancelarContato] =
    useState<ScheduledVisit | null>(null);
  // Pagamento aberto depois do Atender: o contato ja foi registrado la.
  const [pagamentoSemContato, setPagamentoSemContato] = useState(false);
  const abrirRegistroDePagamento = () => {
    // Acordo cobrindo tudo: o pagamento e do acordo. Com venda fora dele
    // (17/12), segue para o Receber pagamento (so as de fora), com o aviso
    // de acordo ativo antes.
    if (acordoAtivo && !temVendaForaDoAcordo) {
      setAcordoDetalheId(acordoAtivo.id);
    } else {
      setPagamentoSemContato(true);
      if (acordoAtivo) setShowAcordoAtivoConfirm(true);
      else setIsGeneralPaymentModalOpen(true);
    }
  };
  useEffect(() => {
    if (abrirPagamento) abrirRegistroDePagamento();
    // So ao abrir a ficha.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [isAcordoOpen, setIsAcordoOpen] = useState(false);
  // Acordo feito por outra pessoa com o app ja aberto (22/12).
  useEffect(() => {
    atualizarAcordosSeAntigos();
    // So ao abrir a ficha.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Simular acordo (01/12): tela unica; "Fechar acordo com isto" abre o
  // Fazer acordo ja preenchido.
  const [isSimularOpen, setIsSimularOpen] = useState(false);
  const [simulacaoAcordo, setSimulacaoAcordo] =
    useState<SimulacaoAcordo | null>(null);
  const [acordoDetalheId, setAcordoDetalheId] = useState<string | null>(null);
  useEffect(() => {
    if (acordoDetalheId) acordoMexeuRef.current = true;
  }, [acordoDetalheId]);
  // O ClientGroup recebido pode nao trazer todas as vendas: os modais
  // recebem as vendas completas do cliente.
  const clienteCompleto = React.useMemo(
    () => ({ ...clientGroup, sales: clientSales }),
    [clientGroup, clientSales],
  );
  // Contato agendado ativo (ligacao/WhatsApp) do responsavel escolhido: o
  // Atender conclui ou remarca ele na mesma transacao.
  const contatoAgendadoDoResponsavel = scheduledVisits.find(
    (v) =>
      v.clientDocument === clientGroup.document &&
      v.status === "agendada" &&
      !!v.channel &&
      v.channel !== "presencial" &&
      v.collectorId === (emNomeDe ?? user?.id),
  );

  // Calcular se há pendências reais considerando descontos
  const hasRealPendingValue = React.useMemo(() => {
    return Array.from(saldoPorVenda.values()).some(
      (saldo) => saldo.remainingBalance > 0.01,
    );
  }, [saldoPorVenda]);

  // Lista de vendas (24/11): sem abas. Em aberto sempre a vista (mais
  // atrasada primeiro; com acordo ativo o atraso segue o acordo); quitadas e
  // fora da cobranca (cancelada/agrupada/renegociada no ERP) num bloco
  // recolhido no fim. Abre sozinho se nao ha nada em aberto ou se a Ficha
  // foi aberta numa venda encerrada (vendaInicial).
  const [encerradasEscolha, setEncerradasEscolha] = useState<boolean | null>(
    null,
  );
  // ...e rola ate ela.
  useEffect(() => {
    if (vendaInicial == null) return;
    const t = window.setTimeout(() => {
      document
        .getElementById(`ficha-venda-${vendaInicial}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 150);
    return () => window.clearTimeout(t);
  }, [vendaInicial]);
  // Por venda: o que esta em atraso x a vencer (mesma regra do cabecalho e
  // da carteira, item 34), para o cobrador achar a venda atrasada sem abrir
  // uma por uma. Com acordo ativo o atraso segue o acordo: nao resume aqui.
  const resumoPorVenda = React.useMemo(() => {
    const mapa = new Map<
      number,
      {
        vencido: number;
        qtdAtrasadas: number;
        maiorAtraso: number;
        encargo: number;
        aVencer: number;
        proximoVencimento: string | null;
      }
    >();
    clientSales.forEach((sale) => {
      const r = {
        vencido: 0,
        qtdAtrasadas: 0,
        maiorAtraso: 0,
        encargo: 0,
        aVencer: 0,
        proximoVencimento: null as string | null,
      };
      let proximoTs = Infinity;
      sale.installments.forEach((inst) => {
        if (isForaDaCobranca(inst.status) || !hasInstallmentBalance(inst)) {
          return;
        }
        const saldo =
          (inst.valor_original || 0) -
          (inst.valor_recebido || 0) -
          (inst.desconto || 0);
        const dias = calculateOverdueDays(inst.data_vencimento);
        if (dias > 0) {
          r.vencido += saldo;
          r.qtdAtrasadas += 1;
          if (dias > r.maiorAtraso) r.maiorAtraso = dias;
          r.encargo += encargoParcela(inst)?.encargo ?? 0;
        } else {
          r.aVencer += saldo;
          const ts =
            parseAndNormalizeDate(inst.data_vencimento)?.getTime() ?? Infinity;
          if (ts < proximoTs) {
            proximoTs = ts;
            r.proximoVencimento = inst.data_vencimento ?? null;
          }
        }
      });
      r.vencido = round2(r.vencido);
      r.aVencer = round2(r.aVencer);
      r.encargo = round2(r.encargo);
      mapa.set(sale.saleNumber, r);
    });
    return mapa;
  }, [clientSales]);

  const vendasPorAba = React.useMemo(() => {
    const classificadas = clientSales.map((sale) => {
      const fora =
        seloForaDaCobranca(sale.installments.map((i) => i.status)) !== null;
      const saldo = saldoPorVenda.get(sale.saleNumber)?.remainingBalance ?? 0;
      const maiorAtraso = resumoPorVenda.get(sale.saleNumber)?.maiorAtraso ?? 0;
      return { sale, fora, aberto: !fora && saldo > 0.01, maiorAtraso };
    });
    const abertas = classificadas
      .filter((c) => c.aberto)
      .sort((a, b) => b.maiorAtraso - a.maiorAtraso);
    return {
      aberto: abertas.map((c) => c.sale),
      encerradas: classificadas.filter((c) => !c.aberto).map((c) => c.sale),
    };
  }, [clientSales, saldoPorVenda, resumoPorVenda]);
  // As vendas com parcela em atraso ja vem abertas. Cada uma abre UMA vez,
  // quando aparece (as vendas podem chegar depois da primeira renderizacao);
  // fechada pelo cobrador, nao reabre. Aberta numa venda especifica
  // (vendaInicial) ou com acordo ativo, nao mexe.
  const vendasAutoAbertas = React.useRef<Set<number>>(new Set());
  useEffect(() => {
    if (vendaInicial != null || acordoAtivo) return;
    const novas = clientSales
      .filter(
        (sale) =>
          (resumoPorVenda.get(sale.saleNumber)?.vencido ?? 0) > 0.01 &&
          !vendasAutoAbertas.current.has(sale.saleNumber),
      )
      .map((sale) => sale.saleNumber);
    if (novas.length === 0) return;
    novas.forEach((n) => vendasAutoAbertas.current.add(n));
    setExpandedSales((atual) => new Set([...atual, ...novas]));
  }, [clientSales, resumoPorVenda, acordoAtivo, vendaInicial]);
  const encerradasAbertas =
    encerradasEscolha ??
    (vendasPorAba.aberto.length === 0 ||
      (vendaInicial != null &&
        vendasPorAba.encerradas.some((v) => v.saleNumber === vendaInicial)));
  const vendasVisiveis = encerradasAbertas
    ? [...vendasPorAba.aberto, ...vendasPorAba.encerradas]
    : vendasPorAba.aberto;

  const handleGeneralPaymentSuccess = async () => {
    // Sem recarregar aqui: o Receber pagamento ja recarrega os dados uma vez
    // depois de gravar (a RPC termina antes de ele chamar o onSuccess).
    // Recarregar de novo baixava a carteira inteira mais uma vez (item 65).

    // Disparar evento global para atualizar outros componentes
    window.dispatchEvent(
      new CustomEvent("paymentProcessed", {
        detail: {
          clientDocument: clientGroup.document,
          type: "general",
        },
      }),
    );

    // Forçar uma nova renderização local
    setRefreshKey((prev) => prev + 1);
    setIsGeneralPaymentModalOpen(false);
  };

  const handleGeneralEditSuccess = async () => {
    // Pequeno delay para garantir que a operação no banco seja concluída
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Forçar refresh dos dados do contexto
    await refreshCollections();

    // Disparar evento global para atualizar outros componentes
    window.dispatchEvent(
      new CustomEvent("paymentProcessed", {
        detail: {
          clientDocument: clientGroup.document,
          type: "edit",
        },
      }),
    );

    // Forçar uma nova renderização local
    setRefreshKey((prev) => prev + 1);
    // A janela de correcao fica aberta mostrando o resultado (o que foi
    // desfeito em quais parcelas) e oferece "Corrigir outro pagamento"; ela
    // fecha pelo botao Fechar.
  };

  const toggleSaleExpansion = (saleNumber: number) => {
    const newExpanded = new Set(expandedSales);
    if (newExpanded.has(saleNumber)) {
      newExpanded.delete(saleNumber);
    } else {
      newExpanded.add(saleNumber);
    }
    setExpandedSales(newExpanded);
  };

  // Item 62: gestor corrige (estorna) direto; cobrador pede a correcao ao
  // gestor. Sem token: a trava e o banco (estornar_pagamento so aceita
  // gestor; o pedido so aceita pagamento que o proprio cobrador registrou).
  const handleEditPaymentClick = () => {
    setIsGeneralEditModalOpen(true);
  };

  // Um modal ativo por vez: com Receber pagamento / Editar pagamentos /
  // Atender / Acordo aberto por cima, a Ficha fica minimizada (escondida,
  // mas montada -- volta na mesma aba e rolagem ao fechar).
  // Modal unico de cadastro (telefone, e-mail, endereco). `versaoCadastro`
  // muda a cada gravacao para os blocos da aba Dados recarregarem.
  const [cadastroAba, setCadastroAba] = useState<AbaCadastro | null>(null);
  const [versaoCadastro, setVersaoCadastro] = useState(0);
  // CPF provisório juntado a este cadastro (clientes_unificacoes; só gestor).
  const [cadastrosAnteriores, setCadastrosAnteriores] = useState<
    Unificacao[]
  >([]);
  const documentoFicha = clientGroup?.document;
  useEffect(() => {
    if (user?.type !== "manager" || !documentoFicha) {
      setCadastrosAnteriores([]);
      return;
    }
    let vivo = true;
    unificacoesDoCliente(documentoFicha)
      .then((lista) => {
        if (vivo) setCadastrosAnteriores(lista);
      })
      .catch(() => {
        if (vivo) setCadastrosAnteriores([]);
      });
    return () => {
      vivo = false;
    };
  }, [documentoFicha, user?.type]);
  const fichaMinimizada =
    cadastroAba !== null ||
    isGeneralPaymentModalOpen ||
    isGeneralEditModalOpen ||
    isAtenderOpen ||
    isAcordoOpen ||
    isSimularOpen;

  // Acoes da Ficha: no computador ficam no cabecalho; no celular, numa barra
  // fixa embaixo (perto do polegar). Mesmas condicoes nos dois.
  const mostrarAtender = podeAtender && hasRealPendingValue;
  const mostrarReceber =
    (isCollectorType(userType) || souGestor) && hasRealPendingValue;
  const abrirReceber = () => {
    // O aviso de acordo ativo aparece SEMPRE antes (usuario, 29/12).
    if (acordoAtivo) {
      setShowAcordoAtivoConfirm(true);
    } else {
      setIsGeneralPaymentModalOpen(true);
    }
  };
  const mostrarAcordo =
    podeFazerAcordo(userType) && (!!acordoAtivo || hasRealPendingValue);
  // Acordo: todos os perfis escolhem Simular ou Fazer acordo; o Fazer acordo
  // segue as etapas de sempre (usuario, 21/12/2026: o externo tambem -- antes,
  // 01/12, ele comecava direto na simulacao).
  const [menuAcordoAberto, setMenuAcordoAberto] = useState(false);
  // Acordo por venda (17/12): o cliente pode ter mais de um acordo ativo e
  // venda fora deles. Cada acordo aparece com as vendas dele; com venda
  // fora, da para fazer outro acordo (o AcordoModal avisa que e o segundo).
  const acordosAtivos = getAcordosAtivosDoCliente(clientGroup.document);
  const vendasPorAcordo = React.useMemo(() => {
    const mapa = new Map<string, string[]>();
    const titulos = acordoAtivoOverdueMap.titulosEmAcordo;
    if (!titulos) return mapa;
    clientSales.forEach((sale) => {
      const rotulo = rotuloDaVenda(sale.saleNumber, sale.installments ?? []);
      sale.installments?.forEach((inst) => {
        const acordoId = titulos.get(inst.id_parcela);
        if (!acordoId) return;
        const lista = mapa.get(acordoId) ?? [];
        if (!lista.includes(rotulo)) lista.push(rotulo);
        mapa.set(acordoId, lista);
      });
    });
    return mapa;
  }, [clientSales, acordoAtivoOverdueMap]);
  const temVendaForaDoAcordo =
    !!acordoAtivo &&
    clientSales.some((sale) =>
      (sale.installments ?? []).some(
        (inst) =>
          hasInstallmentBalance(inst) &&
          tituloForaDeAcordo(acordoAtivoOverdueMap, inst),
      ),
    );
  // Um acordo so e nada fora dele: abre direto, como sempre.
  const acordoDireto =
    !!acordoAtivo && acordosAtivos.length <= 1 && !temVendaForaDoAcordo;
  const acordoComMenu = !acordoDireto;
  const abrirAcordo = () => {
    if (acordoDireto && acordoAtivo) setAcordoDetalheId(acordoAtivo.id);
    else setMenuAcordoAberto((v) => !v);
  };
  const rotuloAcordoAtivo = (id: string, criadoEm: string) => {
    const vendas = vendasPorAcordo.get(id);
    return vendas && vendas.length > 0
      ? vendas.join(", ")
      : `de ${formatDate(criadoEm)}`;
  };
  const opcoesAcordo = (paraCima: boolean) =>
    menuAcordoAberto && (
      <>
        <div
          className="fixed inset-0 z-10"
          onClick={() => setMenuAcordoAberto(false)}
        />
        <div
          className={`absolute z-20 w-64 rounded-xl border border-gray-200 bg-white py-1 shadow-lg ${paraCima ? "left-0 bottom-full mb-2" : "right-0 top-full mt-2"}`}
        >
          {acordosAtivos.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => {
                setMenuAcordoAberto(false);
                setAcordoDetalheId(a.id);
              }}
              className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50"
            >
              <Handshake className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-gray-900">
                  Ver acordo
                </span>
                <span className="block truncate text-xs text-gray-500">
                  {rotuloAcordoAtivo(a.id, a.createdAt)}
                </span>
              </span>
            </button>
          ))}
          {acordoAtivo && temVendaForaDoAcordo && (
            <p className="border-t border-gray-100 px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              Vendas fora do acordo
            </p>
          )}
          {(!acordoAtivo || temVendaForaDoAcordo) && (
          <>
          <button
            type="button"
            onClick={() => {
              setMenuAcordoAberto(false);
              setIsSimularOpen(true);
            }}
            className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50"
          >
            <Calculator className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <span className="block text-sm font-semibold text-gray-900">
                Simular acordo
              </span>
              <span className="block text-xs text-gray-500">
                Mostrar valores ao cliente. Nada é gravado.
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuAcordoAberto(false);
              setSimulacaoAcordo(null);
              setIsAcordoOpen(true);
            }}
            className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left hover:bg-gray-50"
          >
            <Handshake className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <span>
              <span className="block text-sm font-semibold text-gray-900">
                {acordoAtivo ? "Fazer outro acordo" : "Fazer acordo"}
              </span>
              <span className="block text-xs text-gray-500">
                Etapas do acordo. Grava o acordo de verdade.
              </span>
            </span>
          </button>
          </>
          )}
        </div>
      </>
    );
  const temRecebido = clientSales.some((sale) => sale.totalReceived > 0);
  // Extrato da divida (02/12): para todos, quando ha algo em aberto.
  const mostrarExtrato = !!acordoAtivo || hasRealPendingValue;
  const [gerandoExtrato, setGerandoExtrato] = useState(false);
  const [erroExtrato, setErroExtrato] = useState("");
  // 17/12 (acordo por venda): com mais de uma venda (ou acordo + vendas
  // fora dele), o Extrato abre a escolha do que entra; com uma so, sai direto.
  const opcoesExtrato = React.useMemo(
    () =>
      opcoesDoExtrato(
        { document: clientGroup.document, sales: clientSales },
        acordoAtivoOverdueMap,
      ),
    [clientGroup.document, clientSales, acordoAtivoOverdueMap],
  );
  const escolherVendasExtrato = opcoesExtrato.length > 1;
  const [escolhaExtratoAberta, setEscolhaExtratoAberta] = useState(false);
  const [extratoEscolhidas, setExtratoEscolhidas] = useState<Set<ChaveExtrato>>(
    () => new Set(),
  );
  const abrirEscolhaExtrato = () => {
    setExtratoEscolhidas(new Set(opcoesExtrato.map((o) => o.chave)));
    setEscolhaExtratoAberta(true);
  };
  const alternarEscolhaExtrato = (chave: ChaveExtrato) =>
    setExtratoEscolhidas((prev) => {
      const n = new Set(prev);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      return n;
    });
  const gerarPdfExtrato = async () => {
    const extrato = montarExtratoDivida(
      { document: clientGroup.document, sales: clientSales },
      acordoAtivoOverdueMap,
      escolhaExtratoAberta ? extratoEscolhidas : undefined,
    );
    return gerarExtratoDividaPdf({
      devedor: { nome: clientGroup.client, documento: clientGroup.document },
      empresa: resolverCredorAcordo(cadastroCredor, extrato.lojaPrincipal),
      extrato,
    });
  };
  const telefoneCliente = (clientGroup.mobile || clientGroup.phone || "").replace(/\D/g, "");
  const abrirExtrato = async () => {
    if (gerandoExtrato) return;
    setGerandoExtrato(true);
    try {
      await abrirPdfComNome(
        nomeArquivoExtratoDivida(clientGroup.client),
        async () => (await gerarPdfExtrato()).output("blob"),
      );
    } catch (e) {
      console.error("Falha ao gerar o extrato da dívida", e);
      setErroExtrato("Não foi possível gerar o extrato. Tente de novo.");
    } finally {
      setGerandoExtrato(false);
    }
  };
  // Gestor sempre tem o menu (marcar/desmarcar "Paga em cheque").
  const mostrarMenuMais =
    souGestor || (isCollectorType(userType) && temRecebido) || mostrarExtrato;
  const itensMenuMais = (
    <>
      {mostrarExtrato && (
        <button
          type="button"
          onClick={() => {
            setMenuMaisAberto(false);
            if (escolherVendasExtrato) abrirEscolhaExtrato();
            else void abrirExtrato();
          }}
          disabled={gerandoExtrato}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left disabled:opacity-50"
          title="PDF com cada parcela em aberto: principal, multa, juros e valor atualizado de hoje. Para ver na ligação, imprimir ou mandar ao cliente."
        >
          <FileText className="h-4 w-4 text-gray-500" />
          {gerandoExtrato
            ? "Gerando extrato…"
            : escolherVendasExtrato
              ? "Extrato da dívida…"
              : "Extrato da dívida"}
        </button>
      )}
      {/* Padrao PDF no WhatsApp (07/12), igual Simulacao e Acordo. Com
          escolha de vendas (17/12), o WhatsApp fica dentro da janela. */}
      {mostrarExtrato && !escolherVendasExtrato && (
        <EnviarPdfWhatsApp
          aparencia="menu"
          rotulo="Extrato pelo WhatsApp"
          telefone={telefoneCliente}
          texto={`Olá ${clientGroup.client}, segue o extrato atualizado da sua dívida (valores de hoje).`}
          gerar={async () => ({
            blob: (await gerarPdfExtrato()).output("blob"),
            nomeArquivo: nomeArquivoExtratoDivida(clientGroup.client),
          })}
        />
      )}
      {temRecebido && (
        <button
          id="edit-payments"
          name="editPayments"
          type="button"
          onClick={() => {
            setMenuMaisAberto(false);
            handleEditPaymentClick();
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left"
        >
          <Edit className="h-4 w-4 text-gray-500" />
          {souGestor ? "Corrigir pagamento" : "Pedir correção de pagamento"}
        </button>
      )}
      {souGestor && (
        <button
          type="button"
          onClick={() => {
            setMenuMaisAberto(false);
            setChequeFormAberto(true);
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left"
          title="Cliente em condição de cheque fica só com o gestor (sai da carteira do cobrador)"
        >
          <Banknote className="h-4 w-4 text-gray-500" />
          {cheque.cond?.paga_em_cheque
            ? 'Desmarcar "Paga em cheque"'
            : 'Marcar "Paga em cheque"'}
        </button>
      )}
      {souGestor && temRecebido && (
        <button
          type="button"
          onClick={() => {
            setMenuMaisAberto(false);
            setIsExcecaoOpen(true);
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left"
          title="Exceção: o cobrador conversou com o cliente, mas a conversa não ficou registrada como efetiva. Atribui o pago na loja direto, com motivo."
        >
          <Store className="h-4 w-4 text-gray-500" />
          Atribuir pago na loja (exceção)
        </button>
      )}
      {!souGestor && (
        <button
          type="button"
          onClick={() => {
            setMenuMaisAberto(false);
            setIsAtribuirOpen(true);
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left"
          title="O cliente pagou na loja ou no banco depois que você cobrou: peça ao gestor para registrar o pagamento no seu nome"
        >
          <Store className="h-4 w-4 text-gray-500" />
          Cliente pagou na loja
        </button>
      )}
    </>
  );
  const temEncargo = !!encargoFicha && encargoFicha.encargo > 0.009;
  const botaoEncerradas =
    vendasPorAba.encerradas.length > 0 ? (
      <button
        type="button"
        onClick={() => setEncerradasEscolha(!encerradasAbertas)}
        aria-expanded={encerradasAbertas}
        className="w-full flex items-center gap-1.5 pt-2 pb-1 text-xs font-medium text-gray-500 hover:text-gray-800"
      >
        {encerradasAbertas ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
        Quitadas e canceladas ({vendasPorAba.encerradas.length})
        <span className="flex-1 h-px bg-gray-200 ml-1" aria-hidden />
      </button>
    ) : null;
  // Gestor: em nome de quem fica o registro. Sem cobrador de carteira nao ha
  // escolha (fica no nome dele) -- nada a mostrar.
  const mostrarLancarComo =
    souGestor && !!cobradorDaCarteira && (hasRealPendingValue || !!acordoAtivo);
  // Perfil entre parenteses so se o nome ainda nao o traz
  // ("Jose - Cobranca Interna (Cobranca Interna)").
  const perfilCobradorCarteira = cobradorDaCarteira
    ? USER_TYPE_LABELS[cobradorDaCarteira.type] ?? "cobrador"
    : "";
  const rotuloCobradorCarteira = cobradorDaCarteira
    ? cobradorDaCarteira.name
        .toLowerCase()
        .includes(perfilCobradorCarteira.toLowerCase())
      ? cobradorDaCarteira.name
      : `${cobradorDaCarteira.name} (${perfilCobradorCarteira})`
    : "";
  const seletorLancarComo = mostrarLancarComo ? (
    <label className="flex w-full sm:w-auto flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 min-w-0">
      <span>Lançar como</span>
      <select
        value={emNomeDoCobrador ? "cobrador" : "eu"}
        onChange={(e) => setEmNomeDoCobrador(e.target.value === "cobrador")}
        className="flex-1 sm:flex-none min-w-0 px-2 py-1.5 sm:py-1 rounded-lg border border-gray-200 bg-white text-sm sm:text-xs text-gray-800"
        title={
          emNomeDoCobrador
            ? `Conta para o cobrador e o próximo contato vai para a agenda dele; fica registrado que foi você.${
                !acordoEmNomeDe
                  ? " Acordo de cobrador de visita fica no seu nome."
                  : ""
              }`
            : "Conta para você e o próximo contato fica na sua agenda."
        }
      >
        <option value="cobrador">{rotuloCobradorCarteira}</option>
        <option value="eu">Eu ({user?.name ?? "gestor"})</option>
      </select>
      {emNomeDoCobrador && !acordoEmNomeDe && (
        <span className="text-gray-400">· acordo fica no seu nome</span>
      )}
    </label>
  ) : null;

  return (
    <>
      <div
        className={`fixed inset-0 bg-black/50 ${fichaMinimizada ? "hidden" : "flex"} items-stretch sm:items-center justify-center sm:p-4 z-[100]`}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            fecharFicha();
          }
        }}
      >
        {/* Celular: tela cheia. Computador: janela de ate 90% da altura. Uma
            area de rolagem so (o conteudo da aba), o resto fica fixo. */}
        <div className="bg-white sm:rounded-2xl max-w-6xl w-full h-full sm:h-auto sm:max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
          {/* Cabecalho em 3 faixas (24/11): quem e, situacao, acoes. Pouca
              cor: vermelho so no que esta vencido; o resto em cinza. */}
          <div className="relative px-4 lg:px-6 pt-4 sm:pt-5 pb-4 border-b border-gray-200 shrink-0">
            <button
              id="close-modal"
              name="closeModal"
              onClick={fecharFicha}
              className="absolute top-3 right-3 p-2 text-gray-400 hover:text-gray-800 rounded-full hover:bg-gray-100 transition-colors"
              aria-label="Fechar modal"
            >
              <X className="h-5 w-5" />
            </button>

            {/* 1. Quem e: nome + condicoes (selos), depois uma linha so de
                dados (loja, documento, codigo, carteira). */}
            <div className="pr-10 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <h2 className="text-base sm:text-xl font-semibold tracking-tight text-gray-900 truncate max-w-full">
                  {clientGroup.client}
                </h2>
                {acordoAtivo && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200"
                    title="Em acordo: valores e atraso seguem as parcelas do acordo, não o vencimento original dos títulos"
                  >
                    <Handshake className="h-3.5 w-3.5" />
                    Em acordo
                  </span>
                )}
                <SeloCheque
                  cond={cheque.cond}
                  aberto={chequeDetalheAberto}
                  onAlternar={() => setChequeDetalheAberto((v) => !v)}
                />
              </div>
              {razaoSocial && (
                <p
                  className="text-xs text-gray-500 truncate"
                  title={`Razão social: ${razaoSocial}`}
                >
                  {razaoSocial}
                </p>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-gray-500">
                {lojasCliente.length > 0 && (
                  <>
                    <span className="text-gray-700">
                      {lojasCliente.join(" | ")}
                    </span>
                    <span aria-hidden className="text-gray-300">·</span>
                  </>
                )}
                <span className="tabular-nums">{clientGroup.document}</span>
                {codigoErp && (
                  <>
                    <span aria-hidden className="text-gray-300">·</span>
                    <span title="Código do cliente no Ciclone">
                      Cód. {codigoErp}
                    </span>
                  </>
                )}
                {/* Cobrador ja sabe que o cliente e dele: so o gestor ve. Com
                    "Lancar como" o nome ja esta la -- nao repete. */}
                {souGestor && cobradorDaCarteira && !mostrarLancarComo && (
                  <>
                    <span aria-hidden className="text-gray-300">·</span>
                    <span title="Cobrador da carteira deste cliente">
                      Carteira:{" "}
                      <span className="text-gray-700">
                        {cobradorDaCarteira.name}
                      </span>
                    </span>
                  </>
                )}
              </div>
              <PainelChequeFicha
                documento={clientGroup.document}
                cond={cheque.cond}
                detalheAberto={chequeDetalheAberto}
                formAberto={chequeFormAberto}
                onFecharForm={() => setChequeFormAberto(false)}
                onRecarregar={cheque.recarregar}
                onMudouCarteira={() => void refreshCollections()}
              />
            </div>

            {/* 2. Situacao: mesma regra da carteira (vencido x a vencer; com
                acordo ativo, as parcelas do acordo). Com multa/juros o numero
                grande e o "Cobrar hoje" e a conta vem embaixo. A vencer so
                aparece se houver valor, em cinza. */}
            {/* Computador: cards a esquerda, acoes a direita na mesma faixa. */}
            <div className="sm:flex sm:items-end sm:justify-between sm:gap-4">
            {(saldoCliente.vencido > 0.01 || saldoCliente.aVencer > 0.01) && (
              <div className="mt-4 grid grid-cols-2 sm:flex sm:flex-wrap items-stretch gap-2 sm:gap-3">
                {saldoCliente.vencido > 0.01 && (
                  <div
                    className="min-w-0 rounded-xl bg-red-50 px-3 py-2 sm:px-4 sm:min-w-[12rem]"
                    title={
                      temEncargo
                        ? "Este cliente tem multa e juros de atraso: cobre o valor de hoje, não só o vencido. Mesma conta do sistema da loja; o valor sobe a cada dia de atraso."
                        : undefined
                    }
                  >
                    <div className="text-[11px] font-medium uppercase tracking-wider text-red-700/80">
                      {temEncargo ? "Cobrar hoje" : "Vencido"}
                      {/* Dias no rotulo (uma linha a menos). */}
                      {atrasoCliente > 0 && (
                        <span className="text-red-600">
                          {" "}
                          · {atrasoCliente} dia{atrasoCliente !== 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    <div className="text-xl sm:text-2xl font-semibold tabular-nums text-red-600 leading-tight">
                      {formatCurrency(
                        saldoCliente.vencido +
                          (temEncargo ? encargoFicha!.encargo : 0),
                      )}
                    </div>
                    {/* Celular: conta de multa/juros recolhida. */}
                    {temEncargo && (
                      <button
                        type="button"
                        onClick={() => setContaEncargoAberta((v) => !v)}
                        aria-expanded={contaEncargoAberta}
                        className="sm:hidden text-xs text-amber-700"
                      >
                        {contaEncargoAberta ? (
                          <>
                            vencido {formatCurrency(saldoCliente.vencido)} +
                            multa {formatCurrency(encargoFicha!.multa)} + juros{" "}
                            {formatCurrency(encargoFicha!.juros)}
                          </>
                        ) : (
                          <>inclui multa e juros ▸</>
                        )}
                      </button>
                    )}
                    {temEncargo && (
                      <div className="hidden sm:block text-xs text-red-900/70">
                        vencido {formatCurrency(saldoCliente.vencido)} + multa{" "}
                        {formatCurrency(encargoFicha!.multa)} + juros{" "}
                        {formatCurrency(encargoFicha!.juros)}
                      </div>
                    )}
                  </div>
                )}
                {saldoCliente.aVencer > 0.01 && (
                  <div className="min-w-0 rounded-xl bg-gray-100 px-3 py-2 sm:px-4 sm:min-w-[12rem]">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-gray-500">
                      A vencer
                    </div>
                    <div className="text-xl sm:text-2xl font-semibold tabular-nums text-gray-800 leading-tight">
                      {formatCurrency(saldoCliente.aVencer)}
                    </div>
                  </div>
                )}
              </div>
            )}
            {/* 3. Acoes (computador). "Lancar como" (gestor) fica junto dos
                botoes que ele afeta. No celular, botoes e "Lancar como" ficam
                na barra de baixo. Editar pagamentos e cheque no menu. */}
            {(() => {
              const temBotoes =
                mostrarAtender ||
                mostrarReceber ||
                mostrarAcordo ||
                mostrarMenuMais;
              if (!mostrarLancarComo && !temBotoes) return null;
              return (
                <div className="hidden sm:flex sm:ml-auto mt-4 flex-col items-end gap-2 shrink-0">

                  {temBotoes && (
                    <div className="hidden sm:flex flex-wrap items-center gap-2 shrink-0">
                      {mostrarAtender && (
                        <button
                          type="button"
                          onClick={() => setIsAtenderOpen(true)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-sm font-medium"
                          title="Registrar contato e agendar o próximo"
                        >
                          <PhoneCall className="h-4 w-4" />
                          Atender
                        </button>
                      )}
                      {mostrarReceber && (
                        <button
                          id="distribute-payment"
                          name="distributePayment"
                          type="button"
                          onClick={abrirReceber}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 text-sm font-medium"
                          title="Lançar o valor recebido; o sistema distribui entre as parcelas"
                        >
                          <CreditCard className="h-4 w-4" />
                          Receber pagamento
                        </button>
                      )}
                      {mostrarAcordo && (
                        <div className="relative">
                        <button
                          type="button"
                          onClick={abrirAcordo}
                          aria-expanded={acordoComMenu ? menuAcordoAberto : undefined}
                          className="flex items-center gap-1.5 px-3 py-1.5 border border-gray-200 text-gray-700 bg-white rounded-lg hover:bg-gray-50 text-sm font-medium"
                          title={
                            acordoAtivo
                              ? "Ver o acordo ativo, registrar pagamento de parcela"
                              : "Negociar a dívida em parcelas"
                          }
                        >
                          <Handshake className="h-4 w-4 text-amber-600" />
                          {acordoDireto
                            ? "Ver acordo"
                            : acordoAtivo
                              ? acordosAtivos.length > 1
                                ? `${acordosAtivos.length} acordos`
                                : "Acordo"
                              : "Acordo"}
                          {acordoComMenu && (
                            <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
                          )}
                        </button>
                        {opcoesAcordo(false)}
                        </div>
                      )}
                      {mostrarMenuMais && (
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => setMenuMaisAberto((v) => !v)}
                            className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
                            title="Mais ações"
                            aria-label="Mais ações"
                            aria-expanded={menuMaisAberto}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                          {menuMaisAberto && (
                            <>
                              <div
                                className="fixed inset-0 z-10"
                                onClick={() => setMenuMaisAberto(false)}
                              />
                              <div className="absolute right-0 mt-1 z-20 w-60 bg-white border border-gray-200 rounded-xl shadow-lg py-1">
                                {itensMenuMais}
                              </div>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {seletorLancarComo}
                </div>
              );
            })()}
            </div>
            {encargoFicha?.conferirNoErp && (
              <div className="mt-2 flex items-start gap-1.5 text-xs text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />
                <span>
                  O juro cadastrado no Ciclone para uma parcela deste cliente
                  parece errado. Confira o valor no Ciclone antes de cobrar.
                </span>
              </div>
            )}

          </div>

          {/* Abas: navegacao, nao acao. Sem overflow: com overflow-x o
              sublinhado (-mb-px) criava barra de rolagem vertical. */}
          <div
            role="tablist"
            className="flex justify-between sm:justify-start gap-1 px-4 lg:px-6 border-b border-gray-200 shrink-0"
          >
            {(
              [
                ["vendas", `Vendas (${clientSales.length})`, "Vendas e parcelas do cliente"],
                [
                  "historico",
                  "Histórico",
                  userType === "manager"
                    ? "Contatos, visitas, baixas e quem teve o cliente na carteira"
                    : "Contatos, visitas e baixas do cliente",
                ],
                ["dados", "Cadastro", "Dados de cadastro e endereços"],
              ] as const
            ).map(([aba, rotulo, dica]) => (
              <button
                key={aba}
                type="button"
                role="tab"
                aria-selected={view === aba}
                onClick={() => setView(aba)}
                title={dica}
                className={`px-3 py-2.5 border-b-2 text-sm font-medium whitespace-nowrap transition-colors ${
                  view === aba
                    ? "border-indigo-600 text-indigo-700"
                    : "border-transparent text-gray-500 hover:text-gray-800"
                }`}
              >
                {rotulo}
              </button>
            ))}
          </div>

          {/* Sales and Collections, Client Data or History */}
          {view === "historico" ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-4 lg:p-6">
              <LinhaDoTempoCliente
                clientDocument={clientGroup.document}
                sales={clientSales}
                mostrarCarteira={userType === "manager"}
              />
            </div>
          ) : view === "dados" ? (
            <div className="flex-1 min-h-0 overflow-y-auto p-3 lg:p-6 bg-gray-50/70 space-y-4">
              {/* Faixa de identificacao: cliente + dados do Ciclone juntos */}
              <section className="bg-white rounded-2xl border border-gray-200 p-4">
                <div className="space-y-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="h-11 w-11 shrink-0 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-sm font-bold">
                      {iniciaisCliente}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-base font-bold text-gray-900 leading-tight break-words">
                        {clientGroup.client || "-"}
                      </p>
                      {razaoSocial && (
                        <p className="text-xs text-gray-500 break-words">
                          {razaoSocial}
                        </p>
                      )}
                      <ApelidoEditavel
                        documento={clientGroup.document}
                        apelido={cadastroErp?.apelido ?? clientGroup.apelido}
                      />
                      {user?.type === "manager" &&
                        cadastrosAnteriores.map((u) => (
                          <p
                            key={u.documento_origem}
                            className="text-[11px] text-gray-400"
                            title="Cadastro com CPF provisório (controle interno) juntado a este. O provisório continua guardado."
                          >
                            Antes cadastrado como {u.documento_origem} (CPF
                            provisório), unificado em{" "}
                            {new Date(u.feito_em).toLocaleDateString("pt-BR")}
                          </p>
                        ))}
                    </div>
                  </div>
                  {/* Campos sempre visiveis, em caixa cinza; sem dado: "Nao informado". */}
                  <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-sm">
                    <CampoFicha rotulo={ehPessoaFisica ? "CPF" : "CNPJ"}>
                      {clientGroup.document}
                    </CampoFicha>
                    <CampoFicha
                      rotulo="Nascimento"
                      vazio={ehPessoaFisica ? "Não informado" : "Não se aplica"}
                    >
                      {ehPessoaFisica && birthDate ? (
                        <>
                          {formatDate(birthDate)}
                          {idadeCliente !== null && (
                            <span className="ml-1 text-xs font-normal text-gray-500">
                              ({idadeCliente} anos)
                            </span>
                          )}
                        </>
                      ) : null}
                    </CampoFicha>
                    <CampoFicha
                      rotulo={
                        codigoErp
                          ? "Código no Ciclone"
                          : codigoSsotica
                            ? "Código na SSÓtica"
                            : "Código na loja"
                      }
                      fonte={sistemaLoja}
                    >
                      {codigoErp ?? codigoSsotica}
                    </CampoFicha>
                    <CampoFicha rotulo="Vendedor" fonte={sistemaLoja}>
                      {cadastroErp?.vendedor_responsavel}
                    </CampoFicha>
                    {/* SSOtica nao tem regiao: a loja de cadastro faz o papel. */}
                    {codigoErp || !codigoSsotica ? (
                      <CampoFicha rotulo="Região" fonte={sistemaLoja}>
                        {cadastroErp?.regiao}
                      </CampoFicha>
                    ) : (
                      <CampoFicha rotulo="Loja de cadastro" fonte={sistemaLoja}>
                        {cadastroErp?.loja_cadastro_ssotica}
                      </CampoFicha>
                    )}
                    <CampoFicha
                      rotulo="Observação do cadastro"
                      fonte={sistemaLoja}
                      vazio="Sem observação"
                      className="col-span-2 sm:col-span-3 lg:col-span-5"
                    >
                      {observacaoLoja ? (
                        <span className="font-normal whitespace-pre-line">
                          {observacaoLoja}
                        </span>
                      ) : null}
                    </CampoFicha>
                  </dl>
                </div>
              </section>

              {/* Contatos | Endereco, com a mesma altura */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                <section className="h-full bg-white rounded-2xl border border-gray-200 p-4">
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                    <Phone className="h-4 w-4 text-blue-600" />
                    Contatos
                  </h3>
                  <ContatosCliente
                    documento={clientGroup.document}
                    cadastro={cadastroErp}
                    onAdicionar={() => setCadastroAba("telefone")}
                    versao={versaoCadastro}
                  />
                </section>
                <section className="h-full bg-white rounded-2xl border border-gray-200 p-4">
                  <AddressHistoryViewer
                    clientDocument={clientGroup.document}
                    initialData={clientGroup}
                    onAlterar={() => setCadastroAba("endereco")}
                    versao={versaoCadastro}
                  />
                </section>
              </div>

              {/* Anotacoes do cobrador/gestor sobre o cliente */}
              <section className="bg-white rounded-2xl border border-gray-200 p-4">
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <StickyNote className="h-4 w-4 text-amber-500" />
                  Observações
                </h3>
                <ObservacoesCliente
                  documento={clientGroup.document}
                  onAdicionar={() => setCadastroAba("observacao")}
                  versao={versaoCadastro}
                />
              </section>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto">
              <div className="px-4 lg:px-6 py-4">
                <div className="space-y-3">
                  {clientSales.length === 0 && (
                    <p className="py-6 text-center text-xs text-gray-400">
                      Nenhuma venda.
                    </p>
                  )}
                  {vendasVisiveis.map((sale, idx) => {
                    const saleBalance = saldoDaVenda(sale.saleNumber);
                    const saleSeloFora = seloForaDaCobranca(
                      sale.installments.map((i) => i.status),
                    );
                    // Selos de atraso / a vencer (sem acordo ativo, ou
                    // venda fora do acordo -- acordo por venda, 17/12).
                    const vendaForaDoAcordo = sale.installments.some((i) =>
                      tituloForaDeAcordo(acordoAtivoOverdueMap, i),
                    );
                    const resumo =
                      acordoAtivo && !vendaForaDoAcordo
                        ? undefined
                        : resumoPorVenda.get(sale.saleNumber);
                    const vendaAtrasada = !!resumo && resumo.vencido > 0.01;
                    // Item 68: o nome que o sistema de origem usa -- no
                    // Ciclone e "Titulo" (busca por titulo + parcela), na
                    // SSOtica "Venda". Sem numero, no Ciclone, sao titulos de
                    // texto (PEDIDO.../ACORDO...): cada parcela mostra o dela.
                    const vendaCiclone = sale.installments.some((i) =>
                      isTituloCiclone(i),
                    );
                    const rotuloVenda = rotuloDaVenda(
                      sale.saleNumber,
                      sale.installments,
                    );
                    // "Parcela X de N": N = maior parcela da venda.
                    const totalParcelasVenda =
                      sale.saleNumber === 0
                        ? 0
                        : Math.max(
                            0,
                            ...sale.installments.map((i) => i.parcela ?? 0),
                          );
                    const temSelos =
                      !!resumo &&
                      (resumo.vencido > 0.01 || resumo.aVencer > 0.01);
                    // Item 102: venda com parcela baixada como perda.
                    const perdaVenda = round2(
                      sale.installments.reduce(
                        (soma, i) => soma + perdaDaParcela(i),
                        0,
                      ),
                    );
                    // Item 139: parte paga em cheque que ainda nao compensou.
                    const chequeVenda = round2(
                      sale.installments.reduce(
                        (soma, i) => soma + valorEmCheque(i),
                        0,
                      ),
                    );
                    const chequeProximo =
                      sale.installments
                        .map((i) => i.cheque_proximo_em)
                        .filter((d): d is string => !!d)
                        .sort()[0] ?? null;
                    const recebidoVenda = sale.installments.reduce(
                      (soma, i) => soma + (i.valor_recebido || 0),
                      0,
                    );

                    return (
                      <React.Fragment key={sale.saleNumber}>
                      {idx === vendasPorAba.aberto.length && botaoEncerradas}
                      <div
                        key={sale.saleNumber}
                        id={`ficha-venda-${sale.saleNumber}`}
                        className={`border rounded-xl overflow-hidden bg-white ${
                          vendaAtrasada
                            ? "border-red-300 border-l-4 border-l-red-500"
                            : "border-gray-200"
                        }`}
                      >
                        {/* Sale Header - Minimalista */}
                        <div
                          className="px-3 py-2 border-b border-gray-100 hover:bg-gray-50 cursor-pointer transition-colors"
                          onClick={() => toggleSaleExpansion(sale.saleNumber)}
                        >
                          <div className="flex items-center justify-between gap-3">
                            {/* Left: Chevron + Info */}
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <div className="flex-shrink-0">
                                {expandedSales.has(sale.saleNumber) ? (
                                  <ChevronDown className="h-4 w-4 text-gray-400" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 text-gray-400" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <h4 className="text-sm font-medium text-gray-900">
                                    {rotuloVenda}
                                  </h4>
                                  {(() => {
                                    // Data da compra = data de lancamento do
                                    // titulo (emissao no Ciclone, "Data
                                    // Lancamento" na SSOtica); igual em todas
                                    // as parcelas da venda. No grupo sem
                                    // numero (titulos avulsos) nao se aplica.
                                    if (sale.saleNumber === 0) {
                                      // Venda Renegociada: a SSOtica nao
                                      // diz a venda de origem. Algumas lojas
                                      // anotam o numero dela na descricao;
                                      // vale quando e uma venda deste cliente.
                                      if (vendaCiclone) return null;
                                      const numerosCliente = new Set(
                                        clientSales.map((s) => String(s.saleNumber)),
                                      );
                                      const origens = [
                                        ...new Set(
                                          sale.installments
                                            .map((i) => (i.descricao ?? "").trim())
                                            .filter(
                                              (d) =>
                                                /^\d+$/.test(d) &&
                                                d !== "0" &&
                                                numerosCliente.has(d),
                                            ),
                                        ),
                                      ];
                                      return (
                                        <span
                                          className="text-xs text-gray-500"
                                          title="Venda que deu origem à renegociação"
                                        >
                                          {origens.length > 0
                                            ? `origem ${origens.join(", ")}`
                                            : "origem não informada"}
                                        </span>
                                      );
                                    }
                                    const datas = sale.installments
                                      .map((i) => i.data_lancamento?.slice(0, 10))
                                      .filter((d): d is string => !!d)
                                      .sort();
                                    return datas.length > 0 ? (
                                      <span
                                        className="text-xs text-gray-500"
                                        title="Data da compra"
                                      >
                                        Compra {formatDate(datas[0])}
                                      </span>
                                    ) : null;
                                  })()}
                                  {sale.saleNumber !== 0 && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        copiarNumero(sale.saleNumber);
                                      }}
                                      className="p-0.5 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100"
                                      title={`Copiar o número para buscar no ${vendaCiclone ? "Ciclone" : "sistema da loja"}`}
                                      aria-label="Copiar número"
                                    >
                                      {numeroCopiado === sale.saleNumber ? (
                                        <Check className="h-3.5 w-3.5 text-green-600" />
                                      ) : (
                                        <Copy className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  )}
                                  {saleSeloFora ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs border bg-gray-200 text-gray-600 border-gray-300">
                                      {saleSeloFora}
                                    </span>
                                  ) : (
                                    // Em aberto, os selos Em atraso / A
                                    // vencer ja dizem a situacao.
                                    // Quitada so por perda ou cheque a
                                    // compensar: nao e "Pago".
                                    !temSelos &&
                                    chequeVenda <= 0.01 &&
                                    !(perdaVenda > 0.01 && recebidoVenda < 0.01) && (
                                      <StatusBadge status={saleBalance.status} />
                                    )
                                  )}
                                  {chequeVenda > 0.01 && (
                                    <EtiquetaCheque
                                      valor={chequeVenda}
                                      proximo={chequeProximo}
                                    />
                                  )}
                                  {perdaVenda > 0.01 && (
                                    <EtiquetaPerda valor={perdaVenda} />
                                  )}
                                </div>
                                {resumo &&
                                  (resumo.vencido > 0.01 ||
                                    resumo.aVencer > 0.01) && (
                                    <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                                      {resumo.vencido > 0.01 && (
                                        <span className="inline-flex items-center gap-1 rounded-md bg-red-100 px-1.5 py-0.5 font-semibold text-red-700">
                                          <AlertTriangle className="h-3 w-3" />
                                          <span className="sm:hidden">Vencido</span>
                                          <span className="hidden sm:inline">
                                            Em atraso
                                          </span>{" "}
                                          {formatCurrency(resumo.vencido)} ·{" "}
                                          <span className="sm:hidden">
                                            {resumo.maiorAtraso}d
                                          </span>
                                          <span className="hidden sm:inline">
                                            {resumo.maiorAtraso} dia
                                            {resumo.maiorAtraso !== 1 ? "s" : ""}
                                          </span>
                                        </span>
                                      )}
                                      {resumo.aVencer > 0.01 && (
                                        <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-1.5 py-0.5 font-medium text-gray-600">
                                          <Clock className="h-3 w-3 sm:hidden" />
                                          A vencer{" "}
                                          {formatCurrency(resumo.aVencer)}
                                          {resumo.proximoVencimento && (
                                            <span className="hidden sm:inline">
                                              {` · próx. ${formatDate(resumo.proximoVencimento)}`}
                                            </span>
                                          )}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                {(() => {
                                  const lojasVenda =
                                    lojasCliente.length > 1
                                      ? [
                                          ...new Set(
                                            sale.installments
                                              .map((i) => i.nome_da_loja)
                                              .filter(Boolean),
                                          ),
                                        ]
                                      : [];
                                  const partes = [
                                    ...(temSelos
                                      ? []
                                      : [
                                          `${sale.installments.length} parcela${
                                            sale.installments.length !== 1
                                              ? "s"
                                              : ""
                                          }`,
                                        ]),
                                    ...(lojasVenda.length > 0
                                      ? [lojasVenda.join(", ")]
                                      : []),
                                  ];
                                  return partes.length > 0 ? (
                                    <p className="text-xs text-gray-500">
                                      {partes.join(" · ")}
                                    </p>
                                  ) : null;
                                })()}
                              </div>
                            </div>

                            {/* Right: Valores. No celular, com selos, fica
                                so o total: os selos e a barra de pago
                                dizem o resto. */}
                            <div className="text-right flex-shrink-0 self-start">
                              <div className="text-sm font-semibold text-gray-900">
                                {formatCurrency(sale.totalValue)}
                              </div>
                              <div className={temSelos ? "hidden sm:block" : ""}>
                              <div className="text-xs text-gray-500">
                                Pago{" "}
                                <span className="text-green-600">
                                  {formatCurrency(saleBalance.totalPaid)}
                                </span>
                              </div>
                              {/* Saldo separado em vencido x a vencer (mesma
                                  regra dos selos e da carteira). Com acordo
                                  ativo ou sem o resumo, o "Falta" de antes. */}
                              {resumo &&
                              (resumo.vencido > 0.01 || resumo.aVencer > 0.01) ? (
                                <>
                                  {resumo.vencido > 0.01 && (
                                    <div className="text-xs text-gray-500">
                                      Vencido{" "}
                                      <span className="font-medium text-red-600">
                                        {formatCurrency(resumo.vencido)}
                                      </span>
                                    </div>
                                  )}
                                  {resumo.aVencer > 0.01 && (
                                    <div className="text-xs text-gray-500">
                                      A vencer{" "}
                                      <span className="font-medium text-gray-700">
                                        {formatCurrency(resumo.aVencer)}
                                      </span>
                                    </div>
                                  )}
                                </>
                              ) : (
                                saleBalance.remainingBalance > 0.01 && (
                                  <div className="text-xs text-gray-500">
                                    Falta{" "}
                                    <span className="font-medium text-red-600">
                                      {formatCurrency(saleBalance.remainingBalance)}
                                    </span>
                                  </div>
                                )
                              )}
                              </div>
                            </div>
                          </div>
                          {/* Celular (15/12): barra do quanto ja foi pago da
                              venda, na largura inteira do card. */}
                          {temSelos && (
                            <div className="sm:hidden mt-2 flex items-center gap-2 text-[11px] text-gray-500">
                              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
                                <div
                                  className="h-full rounded-full bg-green-500"
                                  style={{
                                    width: `${
                                      sale.totalValue > 0
                                        ? Math.min(
                                            100,
                                            (saleBalance.totalPaid / sale.totalValue) * 100,
                                          )
                                        : 0
                                    }%`,
                                  }}
                                />
                              </div>
                              <span className="whitespace-nowrap">
                                Pago{" "}
                                <span className="font-medium text-green-600">
                                  {formatCurrency(saleBalance.totalPaid)}
                                </span>
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Expanded Sale Details - Minimalista */}
                        {expandedSales.has(sale.saleNumber) && (
                          <div className="px-3 py-3 bg-white border-t border-gray-100">
                            {/* Tabela de Parcelas */}
                            <div className="space-y-1">

                              {/* Parcelas em colunas (15/12): Parcela,
                                  Vencimento, Pago em, Valor, Pago. No
                                  celular, sem cabecalho: 2 linhas por
                                  parcela (ver GRADE_PARCELAS). */}
                              <div className={`hidden sm:grid ${GRADE_PARCELAS} px-2 pb-1 border-b border-gray-200 text-[10px] font-semibold uppercase tracking-wide text-gray-400`}>
                                <span>Parcela</span>
                                <span>Vencimento</span>
                                <span>Pago em</span>
                                <span className="hidden sm:block text-right">Valor</span>
                                <span className="hidden sm:block text-right">Pago</span>
                              </div>
                              <div className="space-y-1.5">
                                {[...sale.installments]
                                  .sort(
                                    (a, b) =>
                                      (parseAndNormalizeDate(
                                        a.data_vencimento,
                                      )?.getTime() ?? 0) -
                                        (parseAndNormalizeDate(
                                          b.data_vencimento,
                                        )?.getTime() ?? 0) ||
                                      a.id_parcela - b.id_parcela,
                                  )
                                  .map((installment) => {
                                  const diasVencida = calculateOverdueDays(
                                    installment.data_vencimento,
                                  );
                                  const situacaoBase = situacaoParcela(
                                    installment,
                                    diasVencida,
                                  );
                                  // Com acordo ativo, o saldo da parcela
                                  // antiga foi renegociado: nao e atraso.
                                  // Excecao (16/12): parcela do titulo que o
                                  // proprio acordo gerou no Ciclone -- e o
                                  // acordo, vale a situacao real.
                                  const parcelaDoAcordo =
                                    !!acordoAtivo &&
                                    parcelasDoAcordo.has(
                                      Number(installment.id_parcela),
                                    );
                                  // Titulo fora do acordo (17/12): segue a
                                  // situacao real, como sem acordo.
                                  const foraDoAcordo = tituloForaDeAcordo(
                                    acordoAtivoOverdueMap,
                                    installment,
                                  );
                                  const situacao: SituacaoParcela =
                                    acordoAtivo &&
                                    !parcelaDoAcordo &&
                                    !foraDoAcordo &&
                                    (situacaoBase === "atrasada" ||
                                      situacaoBase === "a_vencer")
                                      ? "em_acordo"
                                      : situacaoBase;
                                  const actualAtraso =
                                    situacao === "atrasada" ? diasVencida : 0;
                                  // Mesma base dos totais da venda (Total /
                                  // Pago / Falta): valor_original.
                                  const saldoParcela = round2(
                                    (installment.valor_original || 0) -
                                      (installment.valor_recebido || 0) -
                                      (installment.desconto || 0),
                                  );
                                  // Item 67: multa/juros do Ciclone (sem
                                  // acordo ativo, que tem encargo proprio).
                                  const encargo =
                                    acordoAtivo && !foraDoAcordo
                                      ? null
                                      : encargoParcela(installment);
                                  // Paga inteira: no celular o valor aparece
                                  // uma vez so, verde com check (15/12).
                                  const pagaInteira =
                                    installment.valor_recebido > 0 &&
                                    round2(installment.valor_recebido) >=
                                      round2(installment.valor_original);
                                  const reajusteDiferente =
                                    installment.valor_reajustado > 0 &&
                                    round2(installment.valor_reajustado) !==
                                      round2(installment.valor_original);

                                  return (
                                    <div
                                      key={installment.id_parcela}
                                      className={`grid ${GRADE_PARCELAS} items-start py-1.5 px-2 border-b border-gray-100 last:border-0 rounded transition-colors ${
                                        situacao === "atrasada"
                                          ? "bg-red-50 hover:bg-red-100"
                                          : "hover:bg-gray-50"
                                      }`}
                                    >
                                      {/* Left: ID, Data, Status */}
                                      <div className="order-1 sm:order-none flex items-center gap-2 min-w-0">

                                        <InstallmentStatusDot
                                          situacao={situacao}
                                        />
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                            <span
                                              className="text-xs font-medium text-gray-700"
                                              title={`ID da parcela: ${installment.id_parcela}`}
                                            >
                                              {installment.parcela != null
                                                ? `Parcela ${installment.parcela}${
                                                    totalParcelasVenda >=
                                                    installment.parcela
                                                      ? ` de ${totalParcelasVenda}`
                                                      : ""
                                                  }`
                                                : `#${installment.id_parcela}`}
                                            </span>
                                            {isForaDaCobranca(
                                              installment.status,
                                            ) && (
                                              <span className="text-[10px] font-bold tracking-wide px-1.5 py-0.5 rounded bg-gray-200 text-gray-600">
                                                {seloForaDaCobranca([
                                                  installment.status,
                                                ])}
                                              </span>
                                            )}
                                            {perdaDaParcela(installment) >
                                              0.01 && <EtiquetaPerda />}
                                            {valorEmCheque(installment) >
                                              0.01 && (
                                              <EtiquetaCheque
                                                proximo={
                                                  installment.cheque_proximo_em
                                                }
                                              />
                                            )}
                                            {situacao === "em_acordo" && (
                                              <span
                                                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300"
                                                title="Renegociada no acordo: o cliente paga as parcelas do acordo, não esta"
                                              >
                                                Em acordo
                                              </span>
                                            )}
                                            {parcelaDoAcordo && (
                                              <span
                                                className="text-[10px] font-bold px-1.5 py-0.5 rounded border border-indigo-200 text-indigo-700 dark:border-indigo-800 dark:text-indigo-300"
                                                title="Este título é o acordo lançado no Ciclone: o cliente paga estas parcelas"
                                              >
                                                Parcela do acordo
                                              </span>
                                            )}
                                            {actualAtraso > 0 && (
                                              <span
                                                className="text-xs font-medium text-red-600"
                                                title={`${actualAtraso} dias de atraso`}
                                              >
                                                {formatDaysOverdue(
                                                  actualAtraso,
                                                )}
                                              </span>
                                            )}
                                          </div>
                                          {/* Titulo do ERP so quando nao e o
                                              do cabecalho (titulos de texto
                                              do Ciclone). */}
                                          {(() => {
                                            const titulo =
                                              tituloDaParcela(installment);
                                            return titulo &&
                                              titulo !==
                                                String(sale.saleNumber) ? (
                                              <div
                                                className="text-[10px] leading-tight text-gray-400 truncate select-all"
                                                title="Título no sistema de origem"
                                              >
                                                {titulo}
                                              </div>
                                            ) : null;
                                          })()}
                                        </div>
                                      </div>

                                      {/* Datas: no celular, uma linha
                                          "Venc. ... · Pago ..." embaixo do
                                          nome; no computador (contents),
                                          as colunas Vencimento e Pago em. */}
                                      <div className="order-3 sm:order-none flex flex-wrap items-baseline gap-x-1.5 pl-4 sm:pl-0 sm:contents">
                                      <div className="text-xs text-gray-600 tabular-nums">
                                        {formatDate(installment.data_vencimento)}
                                      </div>

                                      {/* Pago em: verde ate o vencimento,
                                          laranja depois; em mais de uma
                                          data, a ultima e a lista na dica. */}
                                      {(() => {
                                        const pags =
                                          pagamentosDaParcela(installment);
                                        if (pags.length === 0) {
                                          return (
                                            <div className="hidden sm:block text-xs text-gray-300">—</div>
                                          );
                                        }
                                        const ultimo = pags[pags.length - 1];
                                        const venc = toYYYYMMDD(
                                          installment.data_vencimento,
                                        );
                                        const atrasado = !!venc && ultimo.data > venc;
                                        return (
                                          <div
                                            className={`text-xs tabular-nums font-medium ${
                                              atrasado ? "text-amber-600" : "text-green-600"
                                            }`}
                                            title={[
                                              atrasado
                                                ? "Pago depois do vencimento"
                                                : "Pago até o vencimento",
                                              ...pags.map(
                                                (p) =>
                                                  `${formatDate(p.data)}: ${formatCurrency(p.valor)}`,
                                              ),
                                            ].join("\n")}
                                          >
                                            <span className="sm:hidden font-normal text-gray-400">· Pago </span>
                                            {formatDate(ultimo.data)}
                                            {pags.length > 1 && (
                                              <span className="sm:block ml-1 sm:ml-0 text-[10px] font-normal text-gray-500">
                                                {pags.length} pagamentos
                                              </span>
                                            )}
                                          </div>
                                        );
                                      })()}
                                      </div>

                                      {/* Valor (no celular, 1a linha a
                                          direita) */}
                                      <div className="order-2 sm:order-none text-right">
                                        <div
                                          className={`font-medium text-xs ${
                                            pagaInteira
                                              ? "text-green-600 sm:text-gray-900"
                                              : "text-gray-900"
                                          }`}
                                        >
                                          {pagaInteira && (
                                            <span className="sm:hidden">✓ </span>
                                          )}
                                          {formatCurrency(
                                            installment.valor_original,
                                          )}
                                        </div>
                                        {reajusteDiferente && (
                                          <div
                                            className="text-[10px] text-gray-400"
                                            title="Valor reajustado informado na origem; os totais usam o valor original"
                                          >
                                            reaj.{" "}
                                            {formatCurrency(
                                              installment.valor_reajustado,
                                            )}
                                          </div>
                                        )}
                                      </div>

                                      {/* Pago (e o que sobra da parcela) */}
                                      <div className="order-4 sm:order-none text-right">
                                        {installment.valor_recebido > 0 ? (
                                          <div
                                            className={`text-xs text-green-600 ${
                                              pagaInteira ? "hidden sm:block" : ""
                                            }`}
                                          >
                                            ✓{" "}
                                            {formatCurrency(
                                              installment.valor_recebido,
                                            )}
                                          </div>
                                        ) : (
                                          <div className="hidden sm:block text-xs text-gray-300">—</div>
                                        )}
                                        {perdaDaParcela(installment) >
                                          0.01 && (
                                          <div
                                            className="text-[10px] font-semibold text-amber-700"
                                            title={TEXTO_PERDA}
                                          >
                                            perda{" "}
                                            {formatCurrency(
                                              perdaDaParcela(installment),
                                            )}
                                          </div>
                                        )}
                                        {valorEmCheque(installment) > 0.01 && (
                                          <div
                                            className="text-[10px] font-semibold text-sky-700"
                                            title={textoCheque(
                                              installment.cheque_proximo_em,
                                            )}
                                          >
                                            em cheque{" "}
                                            {formatCurrency(
                                              valorEmCheque(installment),
                                            )}
                                          </div>
                                        )}
                                        {situacao !== "fora" &&
                                          descontoNegociado(installment) >
                                            0.01 && (
                                            <div className="text-[10px] text-blue-600">
                                              desc.{" "}
                                              {formatCurrency(
                                                descontoNegociado(installment),
                                              )}
                                            </div>
                                          )}
                                        {(situacao === "atrasada" ||
                                          situacao === "a_vencer") &&
                                          (installment.valor_recebido > 0 ||
                                            (installment.desconto || 0) >
                                              0.01) && (
                                            <div className="text-[10px] font-semibold text-red-600">
                                              falta{" "}
                                              {formatCurrency(saldoParcela)}
                                            </div>
                                          )}
                                        {situacao === "em_acordo" &&
                                          (installment.valor_recebido > 0 ||
                                            (installment.desconto || 0) >
                                              0.01) && (
                                            <div
                                              className="text-[10px] font-medium text-indigo-600 dark:text-indigo-300"
                                              title="Saldo desta parcela que foi para o acordo"
                                            >
                                              no acordo{" "}
                                              {formatCurrency(saldoParcela)}
                                            </div>
                                          )}
                                        {encargo && encargo.encargo > 0.009 && (
                                          <div
                                            className="mt-0.5 rounded bg-amber-50 px-1 text-[10px] font-semibold text-amber-800"
                                            title={`Multa ${encargo.percentualMulta}% = ${formatCurrency(encargo.multa)} + juros ${encargo.percentualJurosDia}% ao dia × ${encargo.dias} dias = ${formatCurrency(encargo.juros)}`}
                                          >
                                            <span className="hidden sm:inline">
                                              + {formatCurrency(encargo.encargo)}{" "}
                                              multa/juros ·{" "}
                                            </span>
                                            <Percent className="sm:hidden inline h-3 w-3 -mt-0.5 mr-0.5" />
                                            hoje{" "}
                                            {formatCurrency(encargo.totalHoje)}
                                          </div>
                                        )}
                                        {encargo?.conferirNoErp && (
                                          <div className="mt-0.5 text-[10px] font-semibold text-amber-800">
                                            conferir juros no Ciclone
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>

                              {/* Informações adicionais: desconto e perda
                                  (item 102) separados */}
                              {saleBalance.totalDiscount !== undefined &&
                                saleBalance.totalDiscount > 0 && (
                                  <div className="mt-2 pt-2 border-t border-gray-100 space-y-1">
                                    {saleBalance.totalDiscount -
                                      perdaVenda -
                                      chequeVenda >
                                      0.01 && (
                                      <div className="flex justify-between items-center text-xs">
                                        <span className="text-gray-600">
                                          Desconto total:
                                        </span>
                                        <span className="font-medium text-blue-600">
                                          {formatCurrency(
                                            saleBalance.totalDiscount -
                                              perdaVenda -
                                              chequeVenda,
                                          )}
                                        </span>
                                      </div>
                                    )}
                                    {chequeVenda > 0.01 && (
                                      <div
                                        className="flex justify-between items-center text-xs"
                                        title={textoCheque(chequeProximo)}
                                      >
                                        <span className="text-gray-600">
                                          Em cheque, a compensar:
                                        </span>
                                        <span className="font-semibold text-sky-700">
                                          {formatCurrency(chequeVenda)}
                                        </span>
                                      </div>
                                    )}
                                    {perdaVenda > 0.01 && (
                                      <div
                                        className="flex justify-between items-center text-xs"
                                        title={TEXTO_PERDA}
                                      >
                                        <span className="text-gray-600">
                                          Baixado como perda:
                                        </span>
                                        <span className="font-semibold text-amber-700">
                                          {formatCurrency(perdaVenda)}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                )}
                            </div>
                          </div>
                        )}
                      </div>
                      </React.Fragment>
                    );
                  })}
                  {!encerradasAbertas && botaoEncerradas}
                </div>
              </div>
            </div>
          )}

          {/* Celular: acoes numa barra fixa embaixo. O menu "Mais" abre para
              cima. */}
          {(mostrarAtender ||
            mostrarReceber ||
            mostrarAcordo ||
            mostrarMenuMais) && (
            <div className="sm:hidden shrink-0 border-t border-gray-200 bg-white px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            {seletorLancarComo && <div className="mb-2">{seletorLancarComo}</div>}
            <div className="flex items-center gap-2">
              {/* Ordem: do mais raro ao mais usado, Atender no polegar
                  (espelho da ordem do computador). */}
              {mostrarMenuMais && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setMenuMaisAberto((v) => !v)}
                    className="flex items-center justify-center w-11 h-11 rounded-xl border border-gray-200 text-gray-600"
                    aria-label="Mais ações"
                    aria-expanded={menuMaisAberto}
                  >
                    <MoreHorizontal className="h-5 w-5" />
                  </button>
                  {menuMaisAberto && (
                    <>
                      <div
                        className="fixed inset-0 z-10"
                        onClick={() => setMenuMaisAberto(false)}
                      />
                      <div className="absolute left-0 bottom-full mb-2 z-20 w-60 bg-white border border-gray-200 rounded-xl shadow-lg py-1">
                        {itensMenuMais}
                      </div>
                    </>
                  )}
                </div>
              )}
              {mostrarAcordo && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={abrirAcordo}
                    className="flex items-center justify-center w-11 h-11 rounded-xl border border-gray-200 text-amber-600 bg-white"
                    title={acordoAtivo ? "Ver acordo" : "Acordo"}
                    aria-label={acordoAtivo ? "Ver acordo" : "Acordo"}
                  >
                    <Handshake className="h-5 w-5" />
                  </button>
                  {opcoesAcordo(true)}
                </div>
              )}
              <div className="flex-1 flex items-center justify-end gap-2 min-w-0">
                {mostrarReceber && (
                  <button
                    type="button"
                    onClick={abrirReceber}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 bg-emerald-600 text-white rounded-xl text-sm font-semibold active:bg-emerald-700"
                    title="Lançar o valor recebido; o sistema distribui entre as parcelas"
                  >
                    <CreditCard className="h-4 w-4" />
                    Receber
                  </button>
                )}
                {mostrarAtender && (
                  <button
                    type="button"
                    onClick={() => setIsAtenderOpen(true)}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-1.5 bg-indigo-600 text-white rounded-xl text-sm font-semibold active:bg-indigo-700"
                    title="Registrar contato e agendar o próximo"
                  >
                    <PhoneCall className="h-4 w-4" />
                    Atender
                  </button>
                )}
              </div>
            </div>
            </div>
          )}
        </div>
      </div>

      {/* Aviso de acordo ativo antes de abrir o Distribuir Pagamento --
          titulos vinculados ao acordo nao podem ser pagos por aqui (ver
          migration 20261102000005); o cobrador precisa confirmar que sabe
          disso antes de continuar. */}
      {showAcordoAtivoConfirm && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-[130]">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full mx-4">
            <div className="px-6 py-5">
              <div className="flex items-center gap-3 mb-3">
                <div className="p-2 bg-amber-100 rounded-full">
                  <AlertTriangle className="h-6 w-6 text-amber-600" />
                </div>
                <h3 className="text-base font-bold text-gray-900">
                  Este cliente tem um acordo ativo
                </h3>
              </div>
              <p className="text-sm text-gray-600">
                {temVendaForaDoAcordo
                  ? "Aqui você recebe só as parcelas que estão fora do acordo. Para receber uma parcela do acordo, use a tela dele."
                  : "Títulos vinculados ao acordo não podem ser pagos por aqui — o sistema vai recusar e manter o valor neles. Para pagar o acordo, use a tela dele."}
              </p>
            </div>
            <div className="px-6 py-4 border-t border-gray-200 flex flex-col sm:flex-row gap-3 sm:justify-end">
              <button
                type="button"
                onClick={() => setShowAcordoAtivoConfirm(false)}
                className="w-full sm:w-auto px-4 py-2 border border-gray-300 text-gray-700 rounded-2xl hover:bg-gray-50 transition-colors font-medium text-sm"
              >
                Voltar
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAcordoAtivoConfirm(false);
                  setIsGeneralPaymentModalOpen(true);
                }}
                className="w-full sm:w-auto px-4 py-2 bg-amber-600 text-white rounded-2xl hover:bg-amber-700 transition-colors font-medium text-sm"
              >
                Continuar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Gestor: Atender / Acordo (mesmos modais do cobrador) */}
      {isAtenderOpen && (
        <LogContactModal
          client={clienteCompleto}
          linkedVisit={contatoAgendadoDoResponsavel}
          emNomeDe={emNomeDe}
          onCancelarAgendamento={(visita) => {
            setIsAtenderOpen(false);
            setCancelarContato(visita);
          }}
          onClose={() => setIsAtenderOpen(false)}
          onSuccess={() => setIsAtenderOpen(false)}
          onRegistrarPagamento={abrirRegistroDePagamento}
        />
      )}
      {cadastroAba && (
        <CadastroClienteModal
          documento={clientGroup.document}
          nomeCliente={clientGroup.client}
          abaInicial={cadastroAba}
          onClose={() => setCadastroAba(null)}
          onSalvo={(aba) => {
            setVersaoCadastro((v) => v + 1);
            // Agenda, rota e tabelas usam o endereco do contexto.
            if (aba === "endereco") recarregarEnderecosAtuais();
          }}
        />
      )}
      {cancelarContato && (
        <CancelContactModal
          visit={cancelarContato}
          onClose={() => setCancelarContato(null)}
          onSuccess={() => setCancelarContato(null)}
        />
      )}
      {isSimularOpen && (
        <SimularAcordoModal
          client={clienteCompleto}
          onClose={() => setIsSimularOpen(false)}
          onFecharAcordo={
            podeFazerAcordo(userType)
              ? (sim) => {
                  setSimulacaoAcordo(sim);
                  setIsSimularOpen(false);
                  setIsAcordoOpen(true);
                }
              : undefined
          }
        />
      )}
      {isAcordoOpen && (
        <AcordoModal
          client={clienteCompleto}
          emNomeDe={acordoEmNomeDe}
          simulacao={simulacaoAcordo}
          onClose={() => {
            setIsAcordoOpen(false);
            setSimulacaoAcordo(null);
          }}
          onSuccess={() => {
            acordoMexeuRef.current = true;
            setIsAcordoOpen(false);
            setSimulacaoAcordo(null);
          }}
        />
      )}
      {acordoDetalheId && (
        <AcordoDetailModal
          acordoId={acordoDetalheId}
          onClose={() => setAcordoDetalheId(null)}
        />
      )}

      {/* General Payment Modal */}
      {isGeneralPaymentModalOpen && (
        <GeneralPaymentModal
          clientGroup={clientGroup}
          clientSales={clientSales}
          contatoJaRegistrado={pagamentoSemContato}
          onClose={() => {
            setIsGeneralPaymentModalOpen(false);
            setPagamentoSemContato(false);
          }}
          onSuccess={async () => {
            setPagamentoSemContato(false);
            await handleGeneralPaymentSuccess();
          }}
        />
      )}

      {/* Corrigir pagamento (gestor) / Pedir correcao (cobrador) */}
      {isGeneralEditModalOpen && user && (
        <CorrigirPagamentoModal
          clientGroup={clientGroup}
          modo={souGestor ? "estornar" : "pedir"}
          usuarioId={user?.id ?? ""}
          nomePorId={nomePorUsuario}
          onClose={() => setIsGeneralEditModalOpen(false)}
          onSuccess={handleGeneralEditSuccess}
        />
      )}

      <AvisoTopo mensagem={erroExtrato} onFechar={() => setErroExtrato("")} />
      {escolhaExtratoAberta && (
        <JanelaSobreModal tituloId="extrato-escolha-titulo">
          <div className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl dark:bg-dark-bg-secondary">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="extrato-escolha-titulo"
                  className="text-base font-bold text-gray-900 dark:text-dark-text"
                >
                  Extrato da dívida
                </h3>
                <p className="text-xs text-gray-500 dark:text-dark-text-secondary">
                  Marque o que entra no extrato.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEscolhaExtratoAberta(false)}
                aria-label="Fechar"
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-dark-bg-tertiary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 dark:divide-dark-border dark:border-dark-border">
              {opcoesExtrato.map((o) => {
                const marcado = extratoEscolhidas.has(o.chave);
                return (
                  <li
                    key={String(o.chave)}
                    onClick={() => alternarEscolhaExtrato(o.chave)}
                    className={`flex cursor-pointer items-center gap-3 px-3 py-2.5 ${
                      marcado ? "bg-indigo-50/60 dark:bg-indigo-900/20" : ""
                    }`}
                  >
                    <MarcaSelecao
                      marcado={marcado}
                      onChange={() => alternarEscolhaExtrato(o.chave)}
                    />
                    <span className="min-w-0 flex-1 text-sm font-semibold text-gray-900 dark:text-dark-text">
                      {o.chave === CHAVE_ACORDO ? "Acordo ativo" : o.rotulo}
                    </span>
                    <span className="shrink-0 text-right">
                      <SaldoAberto saldo={o} variante="linhas" />
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void abrirExtrato()}
                disabled={gerandoExtrato || extratoEscolhidas.size === 0}
                className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <FileText className="h-4 w-4" />
                {gerandoExtrato ? "Gerando…" : "Abrir PDF"}
              </button>
              <EnviarPdfWhatsApp
                telefone={telefoneCliente}
                disabled={extratoEscolhidas.size === 0}
                texto={`Olá ${clientGroup.client}, segue o extrato atualizado da sua dívida (valores de hoje).`}
                gerar={async () => ({
                  blob: (await gerarPdfExtrato()).output("blob"),
                  nomeArquivo: nomeArquivoExtratoDivida(clientGroup.client),
                })}
              />
            </div>
          </div>
        </JanelaSobreModal>
      )}

      {/* Exceção do gestor: pago na loja atribuído direto (17/11). Sugere o
          dono da carteira das parcelas pagas. */}
      {isExcecaoOpen && (
        <AtribuirExcecaoModal
          documento={clientGroup.document}
          cliente={clientGroup.client}
          cobradorPadrao={
            cobradorDaCarteira?.id ??
            clientSales
              .flatMap((s) => s.installments)
              .find((i) => i.user_id && (i.valor_recebido ?? 0) > 0)?.user_id ??
            null
          }
          onClose={() => setIsExcecaoOpen(false)}
        />
      )}

      {/* Item 66: cliente pagou na loja depois da cobranca (cobrador) */}
      {isAtribuirOpen && (
        <AtribuirPagamentoModal
          clientGroup={clientGroup}
          onClose={() => setIsAtribuirOpen(false)}
        />
      )}

    </>
  );
};

export default ClientDetailModal;
