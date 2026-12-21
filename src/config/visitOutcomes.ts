import { CollectionAttempt, ScheduledVisit } from "../types";

/**
 * Catalogo canonico das observacoes pre-programadas que o cobrador escolhe ao
 * concluir uma visita (modal "Marcar Visita como Realizada" do VisitScheduler).
 *
 * O texto de `note` e exatamente o que fica gravado em scheduled_visits.notes:
 * e a fonte de verdade historica da visita. Editar um `note` existente
 * desclassifica todas as visitas ja gravadas com o texto antigo (elas passam a
 * contar como "Outra"), entao so mude junto de uma migracao dos registros.
 * O `key` e o identificador estavel usado pelos filtros e pela URL/estado — e
 * ele que deve ser referenciado em codigo, nunca o texto.
 *
 * `releasesTo` marca os desfechos TERMINAIS: cobranca presencial nao resolve
 * mais o caso, entao concluir a visita com essa observacao tira o cliente da
 * carteira do cobrador (user_id = null) e grava a situacao correspondente em
 * BANCO_DADOS, devolvendo-o a fila de Atribuicao para o gerente redistribuir.
 */
export interface VisitOutcome {
  /** Identificador estavel (usado em filtros/estado). */
  key: string;
  /** Texto gravado em scheduled_visits.notes. Fonte de verdade historica. */
  note: string;
  /** Rotulo curto para filtros e chips. */
  label: string;
  /** Situacao gravada ao liberar o cliente da carteira. Ausente = nao libera. */
  releasesTo?: string;
  /** Rotulo do botao em "Encontrei o cliente". Ausente = usa `label`. */
  botao?: string;
  /** So historico (filtros/relatorios): nao e mais oferecido ao concluir
   * (redesenho de 21/12/2026). */
  legado?: boolean;
  /** Abre uma segunda tela em "Encontrei o cliente" em vez de gravar direto. */
  subtela?: "ligar";
}

/** Situacao de liberacao por contestacao da divida (SPC) -- mesmo destino
 * pros dois canais (visita presencial OU ligacao/whatsapp), ver `spc`
 * abaixo e `RELEASE_SITUACAO_BY_ATTEMPT_RESULT`. */
export const SITUACAO_SPC = "Aguardando Jurídico";

export const VISIT_OUTCOMES: readonly VisitOutcome[] = [
  {
    // 21/12/2026: um so "Pagou" no lugar de "Pagou tudo" / "Pagou uma
    // parte" -- quanto foi pago ja fica no pagamento registrado em seguida
    // (abre a ficha do cliente).
    key: "pagou",
    note: "Visitado, cliente pagou.",
    label: "Pagou",
  },
  {
    // 21/12/2026: substituido por "pagou". So historico.
    key: "pagou_tudo",
    note: "Visitado e o cliente pagou tudo.",
    label: "Pagou tudo",
    legado: true,
  },
  {
    // 21/12/2026: substituido por "pagou". So historico.
    key: "pagou_parcial",
    note: "Visitado, mas cliente pagou parcialmente.",
    label: "Pagou parcialmente",
    legado: true,
  },
  {
    // 21/12/2026: substituido por "Vai pagar" (na otica / na proxima
    // visita). Abria a remarcacao, e o cobrador digitava "vai pagar dia X
    // na otica" em texto livre.
    key: "agendou_pagamento",
    note: "Visitado, mas cliente agendou pagamento.",
    label: "Agendou pagamento",
    legado: true,
  },
  {
    // 21/12/2026: saiu de "Encontrei" (contradicao: nao houve visita com o
    // cliente). Agora e "Nao encontrei > Nao estava em casa" (remarca com
    // motivo 'ausente').
    key: "ausente",
    note: "Visitado, mas cliente não estava em casa.",
    label: "Não estava em casa",
    legado: true,
  },
  {
    // Gravava "Visitado, cliente vai pagar na ótica. Data: dd/mm/aaaa." --
    // classifyVisitNote acha pelo prefixo. 21/12/2026 (2a rodada): o "Vai
    // pagar" virou "Reagendar presencial" (remarcacao, ver
    // ENCONTREI_REAGENDAR); fica so para o historico.
    key: "vai_pagar_otica",
    note: "Visitado, cliente vai pagar na ótica.",
    label: "Vai pagar na ótica",
    legado: true,
  },
  {
    // Gravado pela RPC concluir_visita_e_agendar_volta (texto fixo la, com
    // " Volta em dd/mm/aaaa." no fim) -- mudou aqui, mude na migration
    // 20261221000002.
    key: "vai_pagar_visita",
    note: "Visitado, cliente vai pagar na próxima visita.",
    label: "Vai pagar na próxima visita",
    legado: true,
  },
  {
    key: "revisao",
    note: "Visitado, mas cliente solicitou revisão.",
    label: "Solicitou revisão",
    // 21/12/2026: saiu do "Encontrei" a pedido do usuario. So historico.
    legado: true,
  },
  {
    key: "devolveu",
    note: "Visitado, mas cliente devolveu os óculos.",
    label: "Devolveu os óculos",
    // 21/12/2026: saiu do "Encontrei" (1 uso em 60 dias). So historico.
    legado: true,
  },
  {
    key: "falecido",
    note: "Visitado, mas cliente faleceu.",
    label: "Faleceu",
    releasesTo: "Falecido",
  },
  {
    key: "spc",
    note: "Visitado, mas cliente contestou a dívida - (SPC).",
    label: "Contestou a dívida (SPC)",
    // Divida contestada e caso juridico: entra na fila do perfil Cobranca
    // Juridica, exatamente como "nao encontrado" entra em "Aguardando Interno".
    // O MOTIVO (SPC) fica na observacao da visita, que e filtravel — nao se
    // duplica numa situacao propria que poderia divergir dela.
    releasesTo: SITUACAO_SPC,
  },
  {
    // 21/12/2026: nao e gravado pelo updateVisitStatus. A RPC
    // concluir_visita_pedindo_ligacao grava este texto (fixo la -- mudou
    // aqui, mude na migration 20261221000001) e cria a ligacao.
    key: "pediu_ligar",
    note: "Visitado, cliente pediu para ligar.",
    label: "Pediu para ligar",
    botao: "Agendamento Ligação",
    subtela: "ligar",
  },
  {
    // 21/12/2026: "Encontrei > Outro > Retirar da minha carteira". Nao e um
    // botao: e a ULTIMA linha da observacao livre (ver notaOutroRetirar).
    // releaseSituacaoFor reconhece o fim do texto, nao o texto inteiro.
    key: "retirado_spc",
    note: "Retirado da carteira pelo cobrador (SPC).",
    label: "Retirado pelo cobrador (SPC)",
    releasesTo: SITUACAO_SPC,
    legado: true,
  },
] as const;

/** Observacao de "Outro > Retirar da minha carteira": o texto do cobrador e,
 * na ultima linha, a marca que tira o cliente da carteira (SPC). */
export const NOTA_RETIRADO_SPC = "Retirado da carteira pelo cobrador (SPC).";
export const notaOutroRetirar = (texto: string): string =>
  `${texto.trim()}\n${NOTA_RETIRADO_SPC}`;

/** Botoes de "Encontrei o cliente" (o fato: a visita aconteceu). Ordem de
 * uso: pagamento primeiro, depois o que fica para depois, depois o raro. */
const ORDEM_ENCONTREI = [
  "pagou",
  "pediu_ligar",
  "spc",
  "falecido",
];
export const ENCONTREI_OUTCOMES: readonly VisitOutcome[] = VISIT_OUTCOMES.filter(
  (o) => !o.legado,
).sort(
  (a, b) => ORDEM_ENCONTREI.indexOf(a.key) - ORDEM_ENCONTREI.indexOf(b.key),
);

/**
 * "Encontrei > Reagendar presencial" (21/12/2026, 2a rodada): no lugar do
 * "Vai pagar" e do botao Remarcar que ficava fora do card. Nao e desfecho
 * de visita (nao grava nota): abre o Remarcar com este motivo -- conta como
 * remarcacao (reagendar_visita), igual ao botao de antes, para os numeros de
 * visitas realizadas e de reagendamentos nao mudarem. Entra na grade antes
 * de `antesDe`.
 */
export const ENCONTREI_REAGENDAR = {
  botao: "Reagendar presencial",
  motivo: "pediu_outra_data",
  antesDe: "pediu_ligar",
} as const;

/**
 * "Nao encontrei" (redesenho de 21/12/2026): cada fato num lugar so. Antes
 * "nao estava em casa" estava em Realizado, em Nao Localizado e no motivo do
 * Reagendar, e "endereco nao localizado" em dois lugares com efeitos
 * opostos.
 *  - `remarcar`: a visita e empurrada com o motivo (reagendar_visita).
 *  - `sai_da_carteira`: status nao_encontrado com a nota -- o cliente vai
 *    para a Cobranca Interna (visitReleaseSituacao). Os textos sao os que o
 *    "Nao Localizado" ja gravava, para os filtros antigos seguirem valendo.
 */
export interface OpcaoNaoEncontrei {
  key: string;
  label: string;
  dica: string;
  acao: "remarcar" | "sai_da_carteira";
  /** Chave de config/rescheduleReasons (acao remarcar). */
  motivo?: string;
  /** Nota gravada em scheduled_visits.notes (acao sai_da_carteira). */
  nota?: string;
}

export const NAO_ENCONTREI_OPCOES: readonly OpcaoNaoEncontrei[] = [
  {
    key: "ausente",
    label: "Não estava em casa",
    dica: "Escolha o dia de voltar",
    acao: "remarcar",
    motivo: "ausente",
  },
  {
    key: "evitou",
    label: "Evitou o atendimento",
    dica: "Escolha o dia de voltar",
    acao: "remarcar",
    motivo: "evitou_atendimento",
  },
  {
    key: "mudou",
    label: "Mudou de endereço",
    dica: "Sai da sua carteira",
    acao: "sai_da_carteira",
    nota: "Cliente mudou de endereço",
  },
  {
    key: "endereco",
    label: "Endereço não existe",
    dica: "Sai da sua carteira",
    acao: "sai_da_carteira",
    nota: "Não foi possível localizar o endereço",
  },
];

/** Desfecho que agenda uma ligacao (docs/PLANO_LIGACAO_COBRADOR_EXTERNO.md). */
export const OUTCOME_PEDIU_LIGAR = "pediu_ligar";
/** Atalhos do "Ligar em". */
export const LIGAR_EM_DIAS: readonly number[] = [3, 5, 7, 10];
/** Prazo maximo da ligacao, em dias a partir de hoje (decisao 1 do plano).
 * Espelho em SQL: concluir_visita_pedindo_ligacao. */
export const PRAZO_MAX_LIGACAO_DIAS = 30;

/** Chave usada para observacoes digitadas a mao (botao "Outro"). */
export const OUTCOME_OTHER = "outra";

/**
 * Desfecho correspondente a uma observacao, por texto EXATO.
 * Usado no gatilho de saida da carteira: so libera quando a observacao veio do
 * catalogo, nunca por semelhanca de texto digitado.
 */
export const exactVisitOutcome = (
  notes?: string | null,
): VisitOutcome | undefined => {
  const text = (notes ?? "").trim();
  if (!text) return undefined;
  return VISIT_OUTCOMES.find((o) => o.note === text);
};

/**
 * Situacao a gravar quando uma visita e concluida com esta observacao, ou null
 * quando o desfecho nao tira o cliente da carteira.
 */
export const releaseSituacaoFor = (notes?: string | null): string | null => {
  const exact = exactVisitOutcome(notes)?.releasesTo;
  if (exact) return exact;
  // "Outro" com texto livre + a marca de retirada na ultima linha (21/12).
  return (notes ?? "").trim().endsWith(NOTA_RETIRADO_SPC) ? SITUACAO_SPC : null;
};

/**
 * Situacao de liberacao da carteira para um desfecho de visita — ponto UNICO de
 * decisao, consumido pelo caminho online (updateVisitStatus), pelo estado local
 * e pela fila offline. Null = o cliente continua com o cobrador.
 *
 * Liberar significa sempre a mesma coisa: gravar esta situacao E zerar user_id,
 * devolvendo o cliente a fila de Atribuicao. Os tres caminhos ja divergiram no
 * passado (o "nao encontrado" gravava 'Aguardando Interno' no banco mas
 * 'Cobrança Interna' no estado local e no sync offline, sem zerar user_id, o
 * que prendia o cliente na carteira). Manter a decisao aqui evita repetir isso.
 */
export const visitReleaseSituacao = (
  status: string,
  notes?: string | null,
): string | null => {
  // Nao localizado: passa para a fila da Cobranca Interna.
  if (status === "nao_encontrado") return "Aguardando Interno";
  if (status === "realizada") return releaseSituacaoFor(notes);
  return null;
};

/**
 * Mesma decisao que `visitReleaseSituacao`, mas pro canal ligacao/whatsapp
 * (LogContactModal) -- la nao existe nota de visita pra casar com o texto
 * do catalogo acima; o gatilho e o `result` ESTRUTURADO de
 * collection_attempts. Ponto unico tambem: antes de 2026-11-04 o
 * LogContactModal reimplementava isso com um `if (status ===
 * "contestou_divida")` direto no componente, divergente deste arquivo
 * (item 17, docs/PROGRESSO.md).
 */
const RELEASE_SITUACAO_BY_ATTEMPT_RESULT: Partial<
  Record<CollectionAttempt["result"], string>
> = {
  disputed: SITUACAO_SPC,
};

export const releaseSituacaoForAttemptResult = (
  result: CollectionAttempt["result"],
): string | null => RELEASE_SITUACAO_BY_ATTEMPT_RESULT[result] ?? null;

/**
 * Classifica uma observacao gravada para fins de FILTRO. Mais tolerante que
 * `exactVisitOutcome`: o texto do catalogo pode aparecer concatenado a outros
 * (o reagendamento acumula observacoes anteriores separadas por \n), entao aqui
 * basta conter. Texto livre que nao casa com nada vira OUTCOME_OTHER.
 */
export const classifyVisitNote = (notes?: string | null): string | null => {
  const text = (notes ?? "").trim();
  if (!text) return null;
  const exact = VISIT_OUTCOMES.find((o) => o.note === text);
  if (exact) return exact.key;

  // Varios desfechos no mesmo texto: vale o de posicao mais avancada, porque o
  // reagendamento ACRESCENTA a observacao nova ao final. Usar o primeiro match
  // devolveria a ordem do catalogo, nao a cronologica.
  let latest: { key: string; at: number } | undefined;
  for (const outcome of VISIT_OUTCOMES) {
    const at = text.lastIndexOf(outcome.note);
    if (at >= 0 && (!latest || at > latest.at)) {
      latest = { key: outcome.key, at };
    }
  }
  return latest ? latest.key : OUTCOME_OTHER;
};

/** Rotulo de uma chave de observacao (para chips de filtro ativo). */
export const visitOutcomeLabel = (key: string): string => {
  if (key === OUTCOME_OTHER) return "Outra (personalizada)";
  return VISIT_OUTCOMES.find((o) => o.key === key)?.label ?? key;
};

/** Opcoes do dropdown de observacao (catalogo + "Outra"). */
export const VISIT_OUTCOME_OPTIONS: { value: string; label: string }[] = [
  ...VISIT_OUTCOMES.map((o) => ({ value: o.key, label: o.label })),
  { value: OUTCOME_OTHER, label: "Outra (personalizada)" },
];

/**
 * Mapeia documento -> chave da observacao da ULTIMA visita realizada do cliente.
 *
 * "Ultima" pela data em que a visita foi de fato realizada, com fallback para
 * updatedAt/createdAt (mesma regra do "ultimo contato" do CollectorDashboard).
 * So considera visitas `realizada` com observacao: e o unico estado em que a
 * observacao descreve um desfecho.
 */
export const lastVisitOutcomeByClient = (
  visits: ScheduledVisit[],
): Map<string, string> => {
  const latest = new Map<string, { key: string; time: number }>();

  visits.forEach((v) => {
    if (v.status !== "realizada" || !v.notes || !v.clientDocument) return;
    const key = classifyVisitNote(v.notes);
    if (!key) return;

    const raw = v.dataVisitaRealizada || v.updatedAt || v.createdAt;
    const time = raw ? new Date(raw).getTime() : 0;
    const current = latest.get(v.clientDocument);
    if (!current || time > current.time) {
      latest.set(v.clientDocument, { key, time });
    }
  });

  const result = new Map<string, string>();
  latest.forEach((value, doc) => result.set(doc, value.key));
  return result;
};
