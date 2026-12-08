import { supabase } from "../lib/supabase";
import { registrarDocumentosAnteriores } from "../filters/documento";

// ---------------------------------------------------------------------------
// Cadastros com CPF provisório (000.000..., controle interno) unificados no
// CPF real (migrations 20261208000005..7, tabela `clientes_unificacoes`).
// O provisório não é apagado; aqui ele vira:
//  - busca: digitar o CPF provisório acha o cliente pelo CPF real
//    (`documentoCombina`, regra única de busca por documento);
//  - ficha: "Antes cadastrado como ..." na faixa de identificação.
// A tabela só é lida pelo gestor (RLS); para os outros a lista vem vazia.
// ---------------------------------------------------------------------------

export interface Unificacao {
  documento_origem: string;
  documento_destino: string;
  feito_em: string;
}

let carga: Promise<Unificacao[]> | null = null;

/** Lê uma vez por sessão (são poucas linhas) e registra na busca. */
export const carregarUnificacoes = (): Promise<Unificacao[]> => {
  if (!carga) {
    carga = (async () => {
      const { data, error } = await supabase
        .from("clientes_unificacoes")
        .select("documento_origem, documento_destino, feito_em")
        .order("feito_em", { ascending: true })
        .order("id", { ascending: true });
      if (error) {
        carga = null; // tenta de novo na próxima chamada
        throw error;
      }
      const lista = (data as Unificacao[]) || [];
      const porDestino = new Map<string, string[]>();
      for (const u of lista) {
        const atual = porDestino.get(u.documento_destino) ?? [];
        atual.push(u.documento_origem);
        porDestino.set(u.documento_destino, atual);
      }
      registrarDocumentosAnteriores(porDestino);
      return lista;
    })();
  }
  return carga;
};

/** Unificações em que `documento` é o CPF real (mais antiga primeiro). */
export const unificacoesDoCliente = async (
  documento: string,
): Promise<Unificacao[]> =>
  (await carregarUnificacoes()).filter(
    (u) => u.documento_destino === documento,
  );
