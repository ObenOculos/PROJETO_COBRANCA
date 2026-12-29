// Nome do cliente: fonte unica das regras entre nome fantasia e razao social.
//
// `clientes.nome` (e `Collection.cliente` / `ClientGroup.client`) e o nome
// FANTASIA, como o cobrador conhece a loja. `clientes.razao_social` vem do ERP
// Ciclone (migration 20261106000011) e e o nome juridico do CPF/CNPJ -- o que
// aparece na nota, no boleto e no que o cliente assina.

const normalizar = (valor: string | null | undefined): string =>
  (valor ?? "").replace(/\s+/g, " ").trim().toUpperCase();

/**
 * Razao social somente quando acrescenta informacao: vazia ou igual ao nome
 * exibido (ignorando maiusculas e espacos) devolve undefined, para a tela nao
 * repetir o mesmo nome duas vezes.
 */
export const razaoSocialDistinta = (
  razaoSocial: string | null | undefined,
  nomeExibido: string | null | undefined,
): string | undefined => {
  const razao = (razaoSocial ?? "").trim();
  if (!razao) return undefined;
  return normalizar(razao) === normalizar(nomeExibido) ? undefined : razao;
};

/**
 * Nome para documento juridico (Termo de Acordo / confissao de divida): a
 * razao social quando existe -- e quem responde pelo CPF/CNPJ --, senao o nome
 * do cadastro.
 */
export const nomeJuridicoCliente = (
  razaoSocial: string | null | undefined,
  nome: string,
): string => (razaoSocial ?? "").trim() || nome;

export interface IdentificacaoCliente {
  /** Nome em destaque: o fantasia (apelido na SSOtica, nome no Ciclone). */
  principal: string;
  /** Nome da pessoa e/ou razao social, sem repetir o principal. */
  outros: string[];
  codigos: { sistema: string; codigo: string }[];
}

/** Nome fantasia, nome/razao social e codigos nos sistemas da loja. */
export const identificarCliente = (
  cadastro:
    | {
        nome?: string | null;
        apelido?: string | null;
        razao_social?: string | null;
        codigo_cliente_erp?: string | null;
        codigo_cliente_ssotica?: string | null;
      }
    | undefined,
  nomeReserva: string,
): IdentificacaoCliente => {
  const nome = (cadastro?.nome ?? "").trim() || nomeReserva;
  const principal = (cadastro?.apelido ?? "").trim() || nome;
  const outros: string[] = [];
  for (const n of [nome, cadastro?.razao_social]) {
    const distinto = razaoSocialDistinta(n, principal);
    if (distinto && !outros.some((o) => normalizar(o) === normalizar(distinto)))
      outros.push(distinto);
  }
  const codigos = [
    { sistema: "Ciclone", codigo: (cadastro?.codigo_cliente_erp ?? "").trim() },
    { sistema: "SSÓtica", codigo: (cadastro?.codigo_cliente_ssotica ?? "").trim() },
  ].filter((c) => c.codigo);
  return { principal, outros, codigos };
};
