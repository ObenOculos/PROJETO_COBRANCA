// Pagamentos importados do Cedrus (sistema antigo) na linha do tempo do
// cliente. A importacao gravou quem recebeu (sale_payments), mas nao mexeu na
// parcela -- que a loja ja tinha baixado. Aqui cada pagamento e ligado a baixa
// correspondente, para aparecer JUNTO dela e nao como um segundo pagamento.

export interface PagamentoCedrus {
  id: string;
  payment_date: string;
  payment_amount: number | string;
  sale_number: number | null;
  collector_name: string | null;
  notes: string | null;
}

export interface BaixaDaParcela {
  id: number;
  id_parcela: number;
  chave_venda: number | string | null;
  data_de_recebimento: string | null;
  recebido_antes: number | null;
  recebido_depois: number | null;
}

/** Loja e Cedrus podem registrar o mesmo pagamento com poucos dias de diferenca. */
const TOLERANCIA_DIAS = 5;

/** "15/12/2025" ou "2025-12-15..." -> "2025-12-15" (o historico tem os dois). */
export const dataIso = (valor: string | null | undefined): string | null => {
  if (!valor) return null;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(valor);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(valor) ? valor.slice(0, 10) : null;
};

const numeroDoDia = (iso: string) => {
  const [a, m, d] = iso.split("-").map(Number);
  return Date.UTC(a, m - 1, d) / 86_400_000;
};

/**
 * Liga cada pagamento do Cedrus a uma baixa da MESMA venda: primeiro as datas
 * iguais, depois a mais proxima dentro da tolerancia. Cada parcela atende um
 * pagamento so. Devolve id da linha do historico -> pagamentos, e os que
 * ficaram sem baixa correspondente.
 */
export const ligarCedrusAsBaixas = (
  pagamentos: readonly PagamentoCedrus[],
  baixas: readonly BaixaDaParcela[],
): { porBaixa: Map<number, PagamentoCedrus>; soltos: PagamentoCedrus[] } => {
  const candidatos: { p: PagamentoCedrus; b: BaixaDaParcela; dias: number }[] =
    [];
  pagamentos.forEach((p) => {
    const dia = dataIso(p.payment_date);
    if (!dia || !p.sale_number) return;
    baixas.forEach((b) => {
      const diaBaixa = dataIso(b.data_de_recebimento);
      if (!diaBaixa || Number(b.chave_venda) !== Number(p.sale_number)) return;
      if ((b.recebido_depois ?? 0) <= (b.recebido_antes ?? 0)) return;
      const dias = Math.abs(numeroDoDia(dia) - numeroDoDia(diaBaixa));
      if (dias <= TOLERANCIA_DIAS) candidatos.push({ p, b, dias });
    });
  });
  candidatos.sort((x, y) => x.dias - y.dias || x.b.id - y.b.id);

  const porBaixa = new Map<number, PagamentoCedrus>();
  const ligados = new Set<string>();
  const parcelasUsadas = new Set<number>();
  candidatos.forEach(({ p, b }) => {
    if (ligados.has(p.id) || parcelasUsadas.has(b.id_parcela)) return;
    ligados.add(p.id);
    parcelasUsadas.add(b.id_parcela);
    porBaixa.set(b.id, p);
  });
  return { porBaixa, soltos: pagamentos.filter((p) => !ligados.has(p.id)) };
};
