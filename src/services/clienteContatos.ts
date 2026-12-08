import { supabase } from "../lib/supabase";
import type { ClienteCadastro } from "./clientesRegistry";
import { mascaraTelefone } from "../utils/whatsapp";

// ---------------------------------------------------------------------------
// Contatos do cliente (item 123, migration 20261208000002).
//
// Duas fontes, uma lista só na tela:
//  - cadastro da loja: telefone, celular, celular1, celular2, email e o
//    contato do Ciclone (contato_telefone/2) em `clientes` -- os syncs cuidam;
//  - `clientes_contatos`: o que o cobrador/gestor cadastrou no app, e as
//    marcações de "não usar" (inclusive sobre número da loja).
//
// Regra: para o mesmo contato, vale a linha MAIS RECENTE de
// `clientes_contatos`; sem linha, vale o cadastro da loja (ativo).
// Telefone é comparado pelos 8 últimos dígitos (o cadastro mistura com e
// sem DDD/9º dígito), igual à conferência da SSÓtica.
// ---------------------------------------------------------------------------

export type TipoContato = "telefone" | "email";
export type DeQuem = "cliente" | "familiar" | "recado" | "trabalho";

export const DE_QUEM_ROTULO: Record<DeQuem, string> = {
  cliente: "Do cliente",
  familiar: "Familiar",
  recado: "Recado",
  trabalho: "Trabalho",
};

/** Motivos de "não usar" oferecidos na tela. */
export const MOTIVOS_NAO_USAR = [
  "Não é do cliente",
  "Número não existe",
  "Não atende nunca",
  "Cliente pediu para não usar",
] as const;

export interface LinhaContato {
  id: string;
  cliente_documento: string;
  tipo: TipoContato;
  valor: string;
  whatsapp: boolean;
  de_quem: DeQuem;
  observacao: string | null;
  origem: "app" | "cadastro";
  criado_por: string;
  criado_em: string;
  invalidado_em: string | null;
  invalidado_por: string | null;
  invalidado_motivo: string | null;
}

export interface ContatoCliente {
  chave: string;
  tipo: TipoContato;
  /** Valor como gravado (telefone em dígitos ou como veio da loja). */
  valor: string;
  exibicao: string;
  /** Celular com DDD (11 dígitos): dá para abrir o WhatsApp. */
  celular: boolean;
  /** Marcado como "tem WhatsApp" ao cadastrar. */
  whatsapp: boolean;
  deQuem: DeQuem | null;
  /** Texto curto extra (ex.: "Falar com Maria"). */
  rotulo: string | null;
  origem: "loja" | "app";
  criadoPor: string | null;
  criadoEm: string | null;
  observacao: string | null;
  invalido: boolean;
  invalidadoMotivo: string | null;
  invalidadoPor: string | null;
  invalidadoEm: string | null;
}

const digitos = (v: string) => {
  let d = (v || "").replace(/\D/g, "");
  if (d.startsWith("55") && d.length > 11) d = d.slice(2);
  return d;
};

export const chaveContato = (tipo: TipoContato, valor: string): string =>
  tipo === "telefone"
    ? `t:${digitos(valor).slice(-8)}`
    : `e:${(valor || "").replace(/\s/g, "").toLowerCase()}`;

const ehCelular = (valor: string) => {
  const d = digitos(valor);
  return d.length === 11 && d[2] === "9";
};

const exibir = (tipo: TipoContato, valor: string) => {
  if (tipo === "email") return valor.trim();
  const d = digitos(valor);
  return d.length === 10 || d.length === 11 ? mascaraTelefone(d) : valor.trim();
};

/** Junta o cadastro da loja com as linhas do app (ver regra no topo). */
export const montarContatos = (
  cadastro: ClienteCadastro | undefined,
  linhas: LinhaContato[],
): ContatoCliente[] => {
  // Linha mais recente por contato.
  const ultima = new Map<string, LinhaContato>();
  for (const l of [...linhas].sort((a, b) =>
    a.criado_em.localeCompare(b.criado_em),
  )) {
    ultima.set(chaveContato(l.tipo, l.valor), l);
  }

  const vistos = new Set<string>();
  const lista: ContatoCliente[] = [];

  const daLinha = (l: LinhaContato, rotulo: string | null): ContatoCliente => ({
    chave: chaveContato(l.tipo, l.valor),
    tipo: l.tipo,
    valor: l.valor,
    exibicao: exibir(l.tipo, l.valor),
    celular: l.tipo === "telefone" && ehCelular(l.valor),
    whatsapp: l.whatsapp,
    deQuem: l.origem === "app" ? l.de_quem : null,
    rotulo,
    origem: l.origem === "app" ? "app" : "loja",
    criadoPor: l.origem === "app" ? l.criado_por : null,
    criadoEm: l.origem === "app" ? l.criado_em : null,
    observacao: l.observacao,
    invalido: !!l.invalidado_em,
    invalidadoMotivo: l.invalidado_motivo,
    invalidadoPor: l.invalidado_por,
    invalidadoEm: l.invalidado_em,
  });

  const daLoja = (
    tipo: TipoContato,
    valor: string | null | undefined,
    deQuem: DeQuem | null,
    rotulo: string | null,
  ) => {
    const v = (valor || "").trim();
    if (!v) return;
    const chave = chaveContato(tipo, v);
    if (vistos.has(chave)) return;
    vistos.add(chave);
    const l = ultima.get(chave);
    if (l) {
      // O app já falou sobre este número: vale a linha (com o rótulo da loja
      // quando era o contato do Ciclone).
      const c = daLinha(l, rotulo);
      lista.push(
        l.origem === "cadastro"
          ? { ...c, valor: v, exibicao: exibir(tipo, v), celular: tipo === "telefone" && ehCelular(v), deQuem }
          : c,
      );
      return;
    }
    lista.push({
      chave,
      tipo,
      valor: v,
      exibicao: exibir(tipo, v),
      celular: tipo === "telefone" && ehCelular(v),
      whatsapp: false,
      deQuem,
      rotulo,
      origem: "loja",
      criadoPor: null,
      criadoEm: null,
      observacao: null,
      invalido: false,
      invalidadoMotivo: null,
      invalidadoPor: null,
      invalidadoEm: null,
    });
  };

  daLoja("telefone", cadastro?.celular, "cliente", null);
  daLoja("telefone", cadastro?.telefone, "cliente", null);
  daLoja("telefone", cadastro?.celular1, "cliente", null);
  daLoja("telefone", cadastro?.celular2, "cliente", null);
  const falarCom = cadastro?.contato_nome?.trim()
    ? `Falar com ${cadastro.contato_nome.trim()}`
    : null;
  daLoja("telefone", cadastro?.contato_telefone, null, falarCom);
  daLoja("telefone", cadastro?.contato_telefone2, null, falarCom);
  daLoja("email", cadastro?.email, "cliente", null);

  // Do app, que não coincidem com a loja.
  for (const [chave, l] of ultima) {
    if (vistos.has(chave)) continue;
    // Linha de "não usar" sobre número da loja que saiu do cadastro: some.
    if (l.origem === "cadastro") continue;
    vistos.add(chave);
    lista.push(daLinha(l, null));
  }

  // Ativos primeiro (telefones, depois e-mails), "não usar" no fim.
  return lista.sort(
    (a, b) =>
      Number(a.invalido) - Number(b.invalido) ||
      Number(a.tipo === "email") - Number(b.tipo === "email"),
  );
};

export const carregarContatosCliente = async (
  documento: string,
): Promise<LinhaContato[]> => {
  const { data, error } = await supabase
    .from("clientes_contatos")
    .select("*")
    .eq("cliente_documento", documento)
    .order("criado_em", { ascending: true })
    .order("id", { ascending: true });
  if (error) throw error;
  return (data as LinhaContato[]) || [];
};

export const adicionarContatoCliente = async (args: {
  documento: string;
  tipo: TipoContato;
  valor: string;
  whatsapp: boolean;
  deQuem: DeQuem;
  observacao?: string;
}) => {
  const { error } = await supabase.rpc("adicionar_contato_cliente", {
    p_documento: args.documento,
    p_tipo: args.tipo,
    p_valor: args.valor,
    p_whatsapp: args.whatsapp,
    p_de_quem: args.deQuem,
    p_observacao: args.observacao || undefined,
  });
  if (error) throw error;
};

export const invalidarContatoCliente = async (args: {
  documento: string;
  tipo: TipoContato;
  valor: string;
  motivo: string;
}) => {
  const { error } = await supabase.rpc("invalidar_contato_cliente", {
    p_documento: args.documento,
    p_tipo: args.tipo,
    p_valor: args.valor,
    p_motivo: args.motivo,
  });
  if (error) throw error;
};

export const definirApelidoCliente = async (
  documento: string,
  apelido: string,
) => {
  const { error } = await supabase.rpc("definir_apelido_cliente", {
    p_documento: documento,
    p_apelido: apelido,
  });
  if (error) throw error;
};

// ---------------------------------------------------------------------------
// Observacoes do cobrador sobre o cliente (migration 20261208000004).
// Nao se apagam: "tirar da lista" marca removida_em (quem escreveu ou gestor).
// ---------------------------------------------------------------------------

export interface ObservacaoCliente {
  id: string;
  cliente_documento: string;
  texto: string;
  criado_por: string;
  criado_em: string;
  removida_em: string | null;
  removida_por: string | null;
}

export const carregarObservacoesCliente = async (
  documento: string,
): Promise<ObservacaoCliente[]> => {
  const { data, error } = await supabase
    .from("clientes_observacoes")
    .select("*")
    .eq("cliente_documento", documento)
    .order("criado_em", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw error;
  return (data as ObservacaoCliente[]) || [];
};

export const adicionarObservacaoCliente = async (
  documento: string,
  texto: string,
) => {
  const { error } = await supabase.rpc("adicionar_observacao_cliente", {
    p_documento: documento,
    p_texto: texto,
  });
  if (error) throw error;
};

export const removerObservacaoCliente = async (id: string) => {
  const { error } = await supabase.rpc("remover_observacao_cliente", {
    p_id: id,
  });
  if (error) throw error;
};
