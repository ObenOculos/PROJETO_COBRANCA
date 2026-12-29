import type { DadosCheque } from "./chequesApi";
import { lerValor } from "./situacao";

export const CAMPOS_VAZIOS = {
  valor: "",
  vencimento: "",
  numero: "",
  remetente: "",
  emissorNome: "",
  emissorDocumento: "",
  banco: "",
  agencia: "",
  conta: "",
  observacao: "",
};
export type Campos = typeof CAMPOS_VAZIOS;

export const valorParaCampo = (v: number) =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Le os campos; `falta` lista o que ainda precisa ser preenchido. */
export function lerCampos(c: Campos): { dados: DadosCheque; falta: string[] } {
  const valor = lerValor(c.valor);
  return {
    dados: { ...c, valor: valor ?? 0 },
    falta: [
      valor === null && "o valor",
      !c.vencimento && "o vencimento",
      !c.numero.trim() && "o número do cheque",
      !c.remetente.trim() && "quem entregou",
    ].filter((x): x is string => !!x),
  };
}
