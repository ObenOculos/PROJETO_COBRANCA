import { PerfilCobrador, ScheduledVisitChannel, UserType } from "../types";

/**
 * Maps each collector profile to the situacao values that belong to its domain.
 * Managers are excluded — they see everything.
 *
 * Adding a new collection phase requires only a new entry here; all filter
 * functions that consume this map will automatically include the new phase.
 */
export const SITUACAO_BY_PROFILE: Record<
  PerfilCobrador,
  readonly string[]
> = {
  collector: ["Em mãos", "Em tratamento"],
  internal_collector: ["Cobrança Interna", "Aguardando Interno", "Em acordo"],
  third_party_collector: [
    "Cobrança Terceirizada",
    "Aguardando Terceirizado",
    "Em acordo",
  ],
  legal_collector: ["Cobrança Jurídica", "Aguardando Jurídico", "Em acordo"],
};

/**
 * Situacao de cliente com acordo de renegociacao ativo (tabela `acordos`).
 * So existe nos 3 perfis "carteira" (Interno/Terceirizado/Juridico) -- ver
 * [[WALLET_COLLECTOR_TYPES]]. Cobrador Externo (campo/visita) fica de fora:
 * nao cria acordo. Espelha a CHECK constraint do banco (migration
 * 20261030000005).
 */
export const SITUACAO_EM_ACORDO = "Em acordo";

/** Perfis que podem criar/gerenciar acordo de renegociacao (telefone +
 * negociacao, sem rota de visita em campo). */
export const WALLET_COLLECTOR_TYPES: PerfilCobrador[] = [
  "internal_collector",
  "third_party_collector",
  "legal_collector",
];

/** True quando o usuario e cobrador de carteira (Interno/Terceirizado/
 * Juridico) -- fonte unica, use sempre no lugar de
 * `WALLET_COLLECTOR_TYPES.includes(x as (typeof WALLET_COLLECTOR_TYPES)[number])`
 * repetido (item 20, docs/PROGRESSO.md). */
export const isWalletCollectorType = (
  type: UserType | null | undefined,
): boolean =>
  !!type && WALLET_COLLECTOR_TYPES.includes(type as PerfilCobrador);

/** Quem faz acordo de renegociacao (01/12: o externo tambem, que negocia
 * na rua). O banco repete a regra em criar_acordo (migration
 * 20261201000003). */
export const podeFazerAcordo = (
  type: UserType | null | undefined,
): boolean =>
  type === "manager" || type === "collector" || isWalletCollectorType(type);

/** Simular acordo (01/12): os mesmos que fazem acordo. */
export const podeSimularAcordo = podeFazerAcordo;

/** "Quitar tudo com desconto" (item 69, decisao do usuario 2026-11-16): so o
 * gestor e o cobrador externo, que negocia na rua. Interno/terceirizado/
 * juridico pedem ao gestor, que registra pela ficha em nome deles. O banco
 * repete a regra em process_payment (migration 20261116000005). */
export const podeDarDescontoNaQuitacao = (
  type: UserType | null | undefined,
): boolean => type === "manager" || type === "collector";

/**
 * The confirmed situacao set when a client is assigned to a specific user of
 * a given profile (i.e. user_id is set to a real collector).
 */
export const PRIMARY_SITUACAO: Record<PerfilCobrador, string> = {
  collector: "Em mãos",
  internal_collector: "Cobrança Interna",
  third_party_collector: "Cobrança Terceirizada",
  legal_collector: "Cobrança Jurídica",
};

/**
 * Situacoes de "cobrador trabalhando": so fazem sentido com cobrador. Quando o
 * cliente perde o cobrador, viram vazio (decisao do usuario 02/12, item 106).
 * O banco aplica no gatilho trg_bancodados_sem_cobrador_situacao (migration
 * 20261202000006) -- manter as duas listas iguais. "Aguardando X",
 * encerramentos e "Em acordo" ficam.
 */
export const SITUACOES_COM_COBRADOR: readonly string[] = [
  ...Object.values(PRIMARY_SITUACAO),
  "Em tratamento",
];

/** Situacao que a parcela fica ao perder o cobrador. */
export const situacaoAoSairDaCarteira = (
  situacao: string | null | undefined,
): string | null =>
  situacao && SITUACOES_COM_COBRADOR.includes(situacao) ? null : (situacao ?? null);

/**
 * Canais de agendamento (`scheduled_visits.channel`) que cada perfil de
 * cobrador de fato usa/le na sua tela — Externo so trabalha com visita
 * presencial (VisitScheduler); carteira (WALLET_COLLECTOR_TYPES) so
 * trabalha com ligacao/whatsapp (CollectorDashboard). Fonte unica pra
 * decidir se um agendamento pode seguir junto numa reatribuicao de cliente
 * entre cobradores (ver transferVisits em CollectionContext) -- sem isso,
 * transferir um cliente de carteira pra um cobrador externo (ou vice-versa)
 * movia o agendamento pro novo cobrador mesmo que o canal nao exista na
 * tela dele, deixando o contato invisivel/orfao.
 */
export const CHANNELS_BY_PROFILE: Record<
  PerfilCobrador,
  readonly ScheduledVisitChannel[]
> = {
  // 21/12/2026: ligacao nascida de "Pediu para ligar" na visita
  // (docs/PLANO_LIGACAO_COBRADOR_EXTERNO.md), vista em "Ligacoes de hoje".
  collector: ["presencial", "ligacao"],
  internal_collector: ["ligacao", "whatsapp"],
  third_party_collector: ["ligacao", "whatsapp"],
  legal_collector: ["ligacao", "whatsapp"],
};

/** Proximo contato a partir da ligacao do Externo (21/12/2026): liga de
 * novo ou, se o cliente pediu, volta a visita presencial (o banco aplica as
 * Datas Programadas). Usado no LogContactModal da agenda e do lembrete. */
export const CANAIS_LIGACAO_EXTERNO: readonly ScheduledVisitChannel[] = [
  "ligacao",
  "presencial",
];

/** Canais compativeis com o perfil (vazio para `manager`/indefinido). */
export function channelsForCollectorType(
  userType: UserType | undefined,
): readonly ScheduledVisitChannel[] {
  if (!userType || userType === "manager" || userType === "financeiro") return [];
  return CHANNELS_BY_PROFILE[userType];
}

export const USER_TYPE_LABELS: Record<UserType, string> = {
  manager: "Gerente",
  collector: "Cobrador Externo",
  internal_collector: "Cobrança Interna",
  third_party_collector: "Cobrança Terceirizada",
  legal_collector: "Cobrança Jurídica",
  financeiro: "Financeiro",
};

/**
 * Grupos das listas de cobradores (dropdowns), na ordem em que aparecem.
 * Nomes curtos que diferenciam Externo de Interno -- USER_TYPE_LABELS chama o
 * externo so de "Cobrador" (decisao do usuario 2026-11-19).
 */
export const GRUPOS_COBRADOR: readonly { type: UserType; label: string }[] = [
  { type: "collector", label: "Externo" },
  { type: "internal_collector", label: "Interno" },
  { type: "third_party_collector", label: "Terceirizado" },
  { type: "legal_collector", label: "Jurídico" },
  { type: "manager", label: "Gestor" },
];

/**
 * Separa uma lista de usuarios pelos grupos de GRUPOS_COBRADOR, nome em ordem
 * alfabetica dentro de cada grupo. Grupo vazio fica de fora. Usuario sem tipo
 * conhecido vai para "Outros", no fim.
 */
export function agruparPorPerfil<T extends { name: string }>(
  itens: readonly T[],
  tipoDe: (item: T) => UserType | null | undefined,
): { label: string; itens: T[] }[] {
  const porTipo = new Map<string, T[]>();
  itens.forEach((item) => {
    const tipo = tipoDe(item) ?? "";
    const chave = GRUPOS_COBRADOR.some((g) => g.type === tipo) ? tipo : "";
    if (!porTipo.has(chave)) porTipo.set(chave, []);
    porTipo.get(chave)!.push(item);
  });
  const grupos = [
    ...GRUPOS_COBRADOR.map((g) => ({ label: g.label, itens: porTipo.get(g.type) ?? [] })),
    { label: "Outros", itens: porTipo.get("") ?? [] },
  ];
  return grupos
    .filter((g) => g.itens.length > 0)
    .map((g) => ({
      label: g.label,
      itens: [...g.itens].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    }));
}

/** Como a atribuicao a um perfil resolve a situacao de cada cliente. */
export interface AssignmentSituacaoRule {
  /**
   * Situacao a gravar quando a atual esta FORA do dominio do perfil de destino.
   * Ausente quando o destino nao e um perfil de cobranca (gerente).
   */
  confirm?: string;
  /** Situacoes do dominio do perfil: preservadas como estao. */
  keep: readonly string[];
}

/**
 * Regra de situacao na atribuicao.
 *
 * Confirma PRIMARY_SITUACAO **apenas** quando a situacao atual nao pertence ao
 * perfil de destino. Isso resolve os dois casos de uma vez:
 *
 *  - preserva nuance dentro do dominio: reatribuir um cliente "Em tratamento"
 *    a outro cobrador externo NAO o rebaixa para "Em mãos";
 *  - fecha a fase anterior ao trocar de dominio: devolver um cliente
 *    "Aguardando Jurídico" a um cobrador externo grava "Em mãos". Sem isso ele
 *    seria atribuido mas ficaria invisivel para o proprio cobrador, porque
 *    situacoesOutsideProfile esconde situacoes de outros perfis.
 *
 * Situacao NULL/vazia conta como fora do dominio (recebe a confirmacao).
 */
export function assignmentSituacaoRule(
  userType: UserType | undefined,
): AssignmentSituacaoRule {
  if (!userType || userType === "manager" || userType === "financeiro") return { keep: [] };
  return {
    confirm: PRIMARY_SITUACAO[userType],
    keep: SITUACAO_BY_PROFILE[userType],
  };
}

/** Aplica a regra a UMA situacao atual, devolvendo a situacao resultante. */
export function resolveSituacaoOnAssign(
  current: string | null | undefined,
  rule: AssignmentSituacaoRule,
): string | null | undefined {
  if (!rule.confirm) return current;
  return current && rule.keep.includes(current) ? current : rule.confirm;
}

/**
 * Situacoes de encerramento: nao pertencem a perfil nenhum e nao entram em fila
 * de redistribuicao (nao ha a quem atribuir). Ver src/config/visitOutcomes.
 */
export const ENCERRAMENTO_SITUACOES: readonly string[] = ["Falecido"];

/**
 * TODAS as situacoes validas de BANCO_DADOS.situacao — espelha a CHECK
 * constraint do banco (ver supabase/migrations/*_situacao*.sql).
 *
 * Fonte unica para qualquer lista de situacao na UI (upload, cadastro de
 * titulo, alteracao em lote). Antes cada tela mantinha sua propria copia e as
 * tres ficaram defasadas quando o perfil Terceirizado foi criado — no upload
 * isso apagava silenciosamente a situacao dos clientes dessas fases, porque
 * valor desconhecido vira NULL.
 *
 * Deduplicada: "Em acordo" aparece nos 3 perfis carteira em
 * SITUACAO_BY_PROFILE (ver [[SITUACAO_EM_ACORDO]]), mas telas como
 * AddTituloModal/BulkAssignmentModal renderizam esta lista direto como
 * opcoes de dropdown — sem dedupe ela apareceria repetida.
 */
export const ALL_SITUACOES: readonly string[] = [
  ...new Set([
    ...Object.values(SITUACAO_BY_PROFILE).flat(),
    ...ENCERRAMENTO_SITUACOES,
  ]),
];

/**
 * Parametro p_perfis das RPCs de distribuicao da carteira por regra
 * (distribuicao_carteira_previa / aplicar_distribuicao_carteira, migration
 * 20261106000007): a regra de situacao na atribuicao sai DAQUI (mesma de
 * assignmentSituacaoRule), o banco nao reescreve a lista.
 */
export function distribuicaoPerfisPayload() {
  const perfis: Record<string, { confirmar: string; manter: string[] }> = {};
  (Object.keys(PRIMARY_SITUACAO) as PerfilCobrador[]).forEach(
    (type) => {
      perfis[type] = {
        confirmar: PRIMARY_SITUACAO[type],
        manter: [...SITUACAO_BY_PROFILE[type]],
      };
    },
  );
  return { perfis, encerramento: [...ENCERRAMENTO_SITUACOES] };
}

/** All situacoes that exist outside the given profile's domain. */
export function situacoesOutsideProfile(
  userType: PerfilCobrador,
): readonly string[] {
  return Object.entries(SITUACAO_BY_PROFILE)
    .filter(([key]) => key !== userType)
    .flatMap(([, values]) => values as string[]);
}
