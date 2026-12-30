import {
  Banknote,
  Barcode,
  CircleHelp,
  CreditCard,
  Handshake,
  QrCode,
  Store,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { FORMA_ACORDO_PREFIXO, formaPagamentoGrupo } from "./formasPagamento";

// Ícone e cor de cada forma de pagamento. A cor é identidade (ícone e barra),
// fixa por forma: não muda com a ordem dos valores. Acordo fica na família do
// roxo; vermelho é só do estorno e âmbar não entra (é a cor de alerta).

export interface EstiloForma {
  icone: LucideIcon;
  /** Classe do ícone. */
  texto: string;
  /** Classe do preenchimento da barra. */
  barra: string;
}

const ESTILOS: Record<string, EstiloForma> = {
  dinheiro: { icone: Banknote, texto: "text-emerald-500", barra: "bg-emerald-500" },
  pix: { icone: QrCode, texto: "text-cyan-500", barra: "bg-cyan-500" },
  boleto: { icone: Barcode, texto: "text-blue-500", barra: "bg-blue-500" },
  cartao_credito: { icone: CreditCard, texto: "text-pink-500", barra: "bg-pink-500" },
  cartao_debito: { icone: CreditCard, texto: "text-lime-600", barra: "bg-lime-600" },
  atribuicao_pago_loja: { icone: Store, texto: "text-orange-500", barra: "bg-orange-500" },
  acordo_pago_loja: { icone: Store, texto: "text-purple-400", barra: "bg-purple-400" },
  estorno: { icone: Undo2, texto: "text-red-500", barra: "bg-red-500" },
};

const ACORDO: Record<string, EstiloForma> = {
  pix: { icone: Handshake, texto: "text-violet-500", barra: "bg-violet-500" },
  boleto: { icone: Handshake, texto: "text-fuchsia-500", barra: "bg-fuchsia-500" },
};
const ACORDO_OUTRAS: EstiloForma = {
  icone: Handshake,
  texto: "text-purple-700 dark:text-purple-300",
  barra: "bg-purple-700 dark:bg-purple-300",
};

const OUTRAS: EstiloForma = {
  icone: CircleHelp,
  texto: "text-gray-400",
  barra: "bg-gray-400",
};

/** Estilo de um valor gravado (ou de um grupo de formaPagamentoGrupo). */
export const estiloFormaPagamento = (raw?: string | null): EstiloForma => {
  const g = formaPagamentoGrupo(raw);
  if (g.startsWith(FORMA_ACORDO_PREFIXO)) {
    const forma = g.slice(FORMA_ACORDO_PREFIXO.length).trim().toLowerCase();
    return ACORDO[forma] ?? ACORDO_OUTRAS;
  }
  return ESTILOS[g] ?? OUTRAS;
};
