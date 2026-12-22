import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
} from "react";
import {
  CollectionContextType,
  Collection,
  User,
  UserType,
  MonthlyGoal,
  DashboardStats,
  CollectorPerformance,
  ClientGroup,
  SaleGroup,
  FilterOptions,
  SalePayment,
  SalePaymentInput,
  SaleBalance,
  ScheduledVisit,
  AllowedVisitDate,
  CollectorOverdueRange,
  FilaConfigRegra,
  ManagerCollectorLink,
  isCollectorType,
  CollectionsScope,
  Acordo,
  AcordoStatus,
  AcordoTitulo,
  AcordoParcela,
  AcordoPagamento,
  AcordoParcelaNoTitulo,
  AcordoConfiguracaoPadrao,
  CredorLoja,
  CredorMarca,
  Marca,
  CadastroCredor,
  AcordoLancamentoCiclone,
  AcordoLancamentoCicloneStatus,
  SistemaLancamentoAcordo,
  AgendamentosNaAtribuicao,
  AtribuicaoResultado,
} from "../types";
import { supabase } from "../lib/supabase";
import { avisarPendenciasMudaram } from "../services/pendenciasCorrecoes";
import { carregarUnificacoes } from "../services/clientesUnificacoes";
import {
  situacoesOutsideProfile,
  assignmentSituacaoRule,
  resolveSituacaoOnAssign,
  channelsForCollectorType,
  situacaoAoSairDaCarteira,
  isWalletCollectorType,
  SITUACAO_EM_ACORDO,
} from "../config/profiles";
import {
  visitReleaseSituacao,
  lastVisitOutcomeByClient,
} from "../config/visitOutcomes";
import { buildRescheduleNotes } from "../config/rescheduleReasons";
import { Database } from "../types/database.types";
import { useAuth } from "./AuthContext";
import { useLoading } from "./LoadingContext";
import { useOffline } from "../hooks/useOffline";
import {
  dataCache,
  userCache,
  collectionsCache,
} from "../utils/cache";
import { calculateOverdueDays, formatCurrency } from "../utils/formatters";
import { razaoSocialDistinta } from "../utils/clienteNome";
import { isCancelado, isForaDaCobranca } from "../types/status";
import {
  clientKey,
  AcordoAtivoOverdueMap,
  clientMatchesPaymentStatus,
  clientOverdueInstallmentCount,
  getClientPending,
  hasInstallmentBalance,
  hasOpenBalance,
  normalizePaymentStatus,
} from "../filters/clientStatus";
import { jurosDosEstornos, resolveSaleKey, rotuloDaVenda } from "../filters/sales";
import { codigoClienteCombina, documentoCombina } from "../filters/documento";
import { cidadeCombina } from "../filters/predicates";
import { toYYYYMMDD } from "../filters/dates";
import {
  ClienteCadastro,
  ClientesRegistry,
  fetchClientesRegistry,
} from "../services/clientesRegistry";
import {
  useRealtimeCacheInvalidation,
  useOfflineSyncCacheInvalidation,
} from "../hooks/useCacheInvalidation";
import {
  fetchAllPages,
  fetchAllPagesByIdRange,
} from "../utils/supabasePagination";
import { comRetentativa } from "../utils/supabaseRetry";
import { fetchAllRows } from "../utils/fetchAllRows";
import {
  baseLocalDisponivel,
  carregarBaseGestor,
  separarPorSaldo,
  type LinhaBase,
} from "../utils/baseLocal";
import { todayLocalStr } from "../config/visitStatus";

// Linha crua de BANCO_DADOS. Nao ha tipos gerados para o schema, entao o alias
// concentra num ponto so a falta de tipagem em vez de espalhar `any`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type BancoDadosRow = Record<string, any>;

// Converte uma linha crua de BANCO_DADOS no formato usado pela aplicacao.
// Vive no escopo do modulo para poder ser aplicada lote a lote durante o
// carregamento progressivo, em vez de so no fim.
//
// `registry` (tabela `clientes`) fornece os campos de cadastro do cliente:
// apelido, telefones e e-mail nao existem mais em BANCO_DADOS (migration
// 20260904000002), e `nome` prevalece sobre o `cliente` da nota.
//
// Todas as parcelas de um cliente apontam para a MESMA string do cadastro,
// em vez de uma copia por linha vinda do JSON.
const mapRowToCollection = (
  row: BancoDadosRow,
  registry?: ClientesRegistry,
): Collection => {
  const cadastro = registry?.get((row.documento ?? "").toString().trim());
  return {
    ...mapRowFields(row),
    cliente: cadastro?.nome ?? row.cliente,
    apelido: cadastro?.apelido ?? null,
    razao_social: cadastro?.razao_social ?? null,
    codigo_cliente_erp: cadastro?.codigo_cliente_erp ?? null,
    codigo_cliente: cadastro?.id ?? null,
    telefone: cadastro?.telefone ?? null,
    celular: cadastro?.celular ?? null,
    celular1: cadastro?.celular1 ?? null,
    celular2: cadastro?.celular2 ?? null,
    email: cadastro?.email ?? null,
  };
};

// Campos que vem da propria parcela. Os de cadastro do cliente sao aplicados
// por `mapRowToCollection` a partir do registry.
const mapRowFields = (
  row: BancoDadosRow,
): Omit<
  Collection,
  | "apelido"
  | "razao_social"
  | "codigo_cliente_erp"
  | "telefone"
  | "celular"
  | "celular1"
  | "celular2"
  | "email"
> => ({
  id_parcela: row.id_parcela,
  nome_da_loja: row.nome_da_loja,
  data_lancamento: row.data_lancamento,
  data_vencimento: row.data_vencimento,
  valor_original: parseFloat(
    (row.valor_original || "0").toString().replace(",", "."),
  ),
  valor_reajustado: parseFloat(
    (row.valor_reajustado || "0").toString().replace(",", "."),
  ),
  multa: parseFloat((row.multa || "0").toString().replace(",", ".")),
  juros_por_dia: parseFloat(
    (row.juros_por_dia || "0").toString().replace(",", "."),
  ),
  multa_aplicada: parseFloat(
    (row.multa_aplicada || "0").toString().replace(",", "."),
  ),
  juros_aplicado: parseFloat(
    (row.juros_aplicado || "0").toString().replace(",", "."),
  ),
  valor_recebido: parseFloat(
    (row.valor_recebido || "0").toString().replace(",", "."),
  ),
  data_de_recebimento: row.data_de_recebimento,
  dias_em_atraso: row.dias_em_atraso,
  dias_carencia: parseFloat(row.dias_carencia || "0"),
  desconto: parseFloat((row.desconto || "0").toString().replace(",", ".")),
  acrescimo: parseFloat((row.acrescimo || "0").toString().replace(",", ".")),
  multa_paga: parseFloat((row.multa_paga || "0").toString().replace(",", ".")),
  juros_pago: parseFloat((row.juros_pago || "0").toString().replace(",", ".")),
  tipo_de_cobranca: row.tipo_de_cobranca,
  numero_titulo: row.numero_titulo,
  parcela: row.parcela,
  status: row.status,
  cliente: row.cliente,
  documento: row.documento,
  endereco: row.endereco,
  numero: row.numero,
  bairro: row.bairro,
  complemento: row.complemento,
  cep: row.cep,
  cidade: row.cidade,
  estado: row.estado,
  obs: row.obs,
  codigo_externo: row.codigo_externo,
  descricao: row.descricao,
  venda_n: row.venda_n,
  convenio: row.convenio,
  user_id: row.user_id,
  situacao: row.situacao,
  origem: row.origem ?? null,
  // Item 102: parte do desconto baixada como perda (etiqueta na Ficha).
  valor_perda:
    row.valor_perda == null ? null : Number(row.valor_perda) || null,
  // Item 139: parte do desconto que é cheque a compensar.
  valor_em_cheque:
    row.valor_em_cheque == null ? null : Number(row.valor_em_cheque) || null,
  cheque_proximo_em: row.cheque_proximo_em ?? null,
  recebido_partes:
    (row.recebido_partes as Collection["recebido_partes"]) ?? null,
});

// Fonte de cada escopo. A view devolve todas as parcelas dos clientes que ainda
// tem algo em aberto — metade das linhas, sem quebrar saldo de venda nem
// historico. Ver a migration 20260827000001.
const COLLECTIONS_SOURCE = {
  active: "banco_dados_clientes_ativos",
  all: "BANCO_DADOS",
} as const satisfies Record<CollectionsScope, string>;

// Complemento de banco_dados_clientes_ativos: so os clientes 100% quitados
// (ver migration 20261029000003). Usada so pelo filtro "Pago" da Cobranca
// (ensureSettledCollections) -- nao e um CollectionsScope porque nao
// substitui o conjunto carregado, so soma a ele.
const SETTLED_COLLECTIONS_SOURCE = "banco_dados_clientes_quitados";

// Tamanho da pagina do PostgREST e quantas paginas buscar em paralelo.
const COLLECTIONS_PAGE_SIZE = 1000;
const COLLECTIONS_CONCURRENCY = 8;

// Intervalo minimo entre publicacoes parciais no estado durante a carga.
// Cada publicacao redispara os consumidores de `collections` (notificacoes,
// derivacoes), entao vale espacar em vez de publicar a cada lote.

// Sem realtime em BANCO_DADOS: ao voltar para a aba, a carteira so e
// recarregada se a ultima carga tiver mais que isto.
const COLLECTIONS_STALE_MS = 30 * 60 * 1000;
// Pagamentos sao poucos (~6 mil linhas): podem ser relidos com mais folga.
const PAYMENTS_STALE_MS = 5 * 60 * 1000;

const CollectionContext = createContext<CollectionContextType | undefined>(
  undefined,
);

export const useCollection = () => {
  const context = useContext(CollectionContext);
  if (context === undefined) {
    throw new Error("useCollection must be used within a CollectionProvider");
  }
  return context;
};

interface CollectionProviderProps {
  children: React.ReactNode;
}

export const CollectionProvider: React.FC<CollectionProviderProps> = ({
  children,
}) => {
  const { user, isLoading: isAuthLoading } = useAuth();
  const { setLoading: setGlobalLoading } = useLoading();
  const { isOnline, addToOfflineQueue } = useOffline();
  // Conjunto bruto vindo do banco (inclui titulos cancelados). Toda a operacao
  // de cobranca consome `collections` (derivado abaixo), que exclui cancelados.
  const [allCollections, setAllCollections] = useState<Collection[]>([]);
  // Complemento carregado por ensureSettledCollections (clientes 100%
  // quitados, filtro "Pago"). Fica FORA de allCollections de proposito: uma
  // recarga do escopo "active" (realtime, refreshCollections) substitui
  // allCollections inteiro, e se os quitados estivessem misturados la dentro
  // essa recarga os apagaria sem querer. Zerado ao promover para "all"
  // (ensureAllCollections), que ja os inclui.
  const [settledCollections, setSettledCollections] = useState<Collection[]>(
    [],
  );
  // Uniao bruta (inclui cancelados) dos dois carregamentos. Alguns
  // consumidores precisam do bruto de UM cliente especifico (historico de
  // venda, deteccao de "100% cancelado") mesmo quando esse cliente so esta
  // em settledCollections — usam isto em vez de allCollections sozinho.
  const rawCollections = useMemo(
    () => [...allCollections, ...settledCollections],
    [allCollections, settledCollections],
  );
  // Titulos cancelados ou agrupados na origem (isForaDaCobranca) saem de toda
  // a cobranca ativa: totais, carteira, atribuicao, rota/visitas e desempenho.
  const collections = useMemo(
    () => rawCollections.filter((c) => !isForaDaCobranca(c.status)),
    [rawCollections],
  );
  // Indices por documento do cliente, montados uma vez a cada mudanca dos
  // dados. calculateSaleBalance/getSalesByClient olham so as parcelas do
  // cliente em vez de varrer a base inteira a cada chamada (o modal Detalhes
  // do Cliente chamava isso dezenas de vezes por clique). Mesma ordem e mesmo
  // conteudo do filtro antigo -- so mais rapido.
  const rawCollectionsByDocument = useMemo(() => {
    const porDocumento = new Map<string | null, Collection[]>();
    rawCollections.forEach((c) => {
      const lista = porDocumento.get(c.documento);
      if (lista) lista.push(c);
      else porDocumento.set(c.documento, [c]);
    });
    return porDocumento;
  }, [rawCollections]);
  const collectionsByDocument = useMemo(() => {
    const porDocumento = new Map<string | null, Collection[]>();
    rawCollectionsByDocument.forEach((lista, documento) => {
      const ativas = lista.filter((c) => !isForaDaCobranca(c.status));
      if (ativas.length > 0) porDocumento.set(documento, ativas);
    });
    return porDocumento;
  }, [rawCollectionsByDocument]);
  const [users, setUsers] = useState<User[]>([]);
  const [salePayments, setSalePayments] = useState<SalePayment[]>([]);
  const [scheduledVisits, setScheduledVisits] = useState<ScheduledVisit[]>([]);
  // documento -> data em que o cliente zerou o saldo (clientes.reincidencia_reset_at).
  // Fecha o ciclo de inadimplencia: remarcacoes anteriores nao contam para a
  // reincidencia. So os clientes COM marco sao carregados (indice parcial).
  const [reincidenciaResets, setReincidenciaResets] = useState<
    Map<string, string>
  >(new Map());
  const [monthlyGoals, setMonthlyGoals] = useState<MonthlyGoal[]>([]);
  // Acordos de renegociacao (telefone + negociacao, perfis carteira). Lista
  // leve (so a linha de `acordos`, sem parcelas/pagamentos aninhados) --
  // ver fetchAcordoDetalhe para o detalhe sob demanda de um acordo.
  const [acordos, setAcordos] = useState<Acordo[]>([]);
  // documento -> parcelas em aberto do acordo ATIVO (ver fetchAcordos e
  // clientMaxOverdueDays em src/filters/clientStatus.ts).
  const [acordoAtivoOverdueMap, setAcordoAtivoOverdueMap] =
    useState<AcordoAtivoOverdueMap>(new Map());
  // Configuracao padrao de acordo vigente (Etapa 3a, ver fetchAcordoConfiguracaoPadrao).
  const [acordoConfiguracaoPadrao, setAcordoConfiguracaoPadrao] =
    useState<AcordoConfiguracaoPadrao | null>(null);
  // Credor do acordo por loja (item 91), com historico.
  const [credoresLoja, setCredoresLoja] = useState<CredorLoja[]>([]);
  const [marcas, setMarcas] = useState<Marca[]>([]);
  const [credoresMarca, setCredoresMarca] = useState<CredorMarca[]>([]);
  const [lojaMarca, setLojaMarca] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [allowedVisitDates, setAllowedVisitDates] = useState<
    AllowedVisitDate[]
  >([]);
  // Faixa de atraso / vinculo gerente<->cobrador vigentes (uma linha por
  // collectorId -- so quem tem vigente_ate null, ver migrations
  // 20261103000004/5). Historico fica no banco, nao carregado aqui.
  const [collectorOverdueRanges, setCollectorOverdueRanges] = useState<
    CollectorOverdueRange[]
  >([]);
  const [managerCollectorLinks, setManagerCollectorLinks] = useState<
    ManagerCollectorLink[]
  >([]);
  const [activeAddressHistory, setActiveAddressHistory] = useState<
    {
      cliente_documento: string;
      created_at: string;
      logradouro?: string;
      numero?: string;
      bairro?: string;
      cidade?: string;
      estado?: string;
      cep?: string;
      complemento?: string;
      // app | erp | importacao (migration 20261208000001).
      origem?: string;
    }[]
  >([]);
  const [clientDataCache, setClientDataCache] = useState<Map<string, any>>(
    new Map(),
  );
  // Cadastro do cliente (tabela `clientes`), indexado por documento: nome,
  // apelido, telefones, e-mail, nascimento, data de cadastro e o marco de
  // reincidencia. E a fonte de verdade desses campos desde a migration
  // 20260904000001; `mapRowToCollection` a sobrepoe sobre a linha de
  // BANCO_DADOS.
  const [clientesRegistry, setClientesRegistry] = useState<ClientesRegistry>(
    new Map(),
  );
  // Espelho em ref: a carga de collections precisa do cadastro mais recente
  // sem virar dependencia do callback (e sem esperar o re-render do state).
  const clientesRegistryRef = React.useRef<ClientesRegistry>(clientesRegistry);
  // Carga em voo, compartilhada entre os chamadores concorrentes.
  const registryLoadRef = React.useRef<Promise<ClientesRegistry> | null>(null);
  // Correcao feita na tela (ex.: apelido): atualiza o cadastro em memoria
  // sem recarregar a tabela inteira. `collections` so pega na proxima carga.
  const atualizarCadastroLocal = React.useCallback(
    (documento: string, patch: Partial<ClienteCadastro>) => {
      const atual = clientesRegistryRef.current.get(documento);
      if (!atual) return;
      const novo = new Map(clientesRegistryRef.current);
      novo.set(documento, { ...atual, ...patch });
      clientesRegistryRef.current = novo;
      setClientesRegistry(novo);
    },
    [],
  );

  // Linhas de BANCO_DADOS vindas de RPC (ex.: carteira_mudancas_desde) no
  // mesmo formato da carteira carregada (cadastro aplicado pelo registry).
  const mapearParcelas = React.useCallback(
    (linhas: Record<string, unknown>[]): Collection[] =>
      linhas.map((l) =>
        mapRowToCollection(l as unknown as BancoDadosRow, clientesRegistryRef.current),
      ),
    [],
  );

  // Quando a carteira terminou de carregar pela ultima vez (0 = nunca).
  const collectionsCarregadasEmRef = React.useRef(0);
  // Quando sale_payments foi lida do banco pela ultima vez (0 = nunca).
  const pagamentosLidosEmRef = React.useRef(0);
  // Uma carga de BANCO_DADOS por vez: duas concorrentes escreveriam em
  // setAllCollections fora de ordem, e a mais lenta sobrescreveria a mais nova.
  // Quem pede durante uma carga recebe a promessa da PROXIMA (que traz os
  // dados novos) -- antes recebia "pronto" na hora, com os dados velhos.
  const collectionsLoadRef = React.useRef<Promise<void> | null>(null);
  const collectionsNextLoadRef = React.useRef<Promise<void> | null>(null);
  const collectionsNextUseCacheRef = React.useRef(true);
  // Sessao de login atual: muda quando o usuario logado muda (logout, troca
  // de pessoa). Uma carga guarda a sessao em que comecou e, se ela mudou ate
  // o fim, descarta o resultado em vez de publica-lo -- senao uma resposta
  // lenta da sessao anterior podia aparecer na tela do proximo usuario.
  const sessaoRef = React.useRef(0);
  const sessaoUserIdRef = React.useRef<string | null>(null);
  // Usuario da ULTIMA renderizacao. A carga le daqui, e nao do `user` da
  // closure: uma recarga enfileirada numa sessao (fila de fetchCollections,
  // realtime) roda com a funcao daquela renderizacao, e com o `user` antigo
  // buscaria o recorte do usuario anterior.
  const currentUserRef = React.useRef(user);
  currentUserRef.current = user;
  // Só publica progresso enquanto a tela de loading do boot está no ar. Num
  // refresh em segundo plano (realtime, pos-importacao) isso abriria o overlay
  // de tela cheia por cima do app em uso.
  const reportLoadProgressRef = React.useRef(false);

  // Escopo carregado. O cobrador ja e naturalmente pequeno (maior carteira
  // medida: 9.051 titulos), entao ele fica sempre em "all" e nunca toca a view.
  const [collectionsScope, setCollectionsScope] =
    useState<CollectionsScope>("active");
  const [loadingFullScope, setLoadingFullScope] = useState(false);
  // Espelho em ref: o callback do realtime e criado uma vez e capturaria um
  // valor de estado velho na hora de recarregar.
  const collectionsScopeRef = React.useRef<CollectionsScope>("active");
  const loadingFullScopeRef = React.useRef(false);
  // Flag PROPRIA de ensureSettledCollections, separada de loadingFullScope:
  // as duas cargas podem ficar em voo ao mesmo tempo (gestor troca de aba no
  // meio da carga de quitados), e compartilhar a mesma trava faria uma
  // confundir a outra com "ja estou carregando" e desistir sem tentar de novo.
  const [loadingSettledCollections, setLoadingSettledCollections] =
    useState(false);
  const loadingSettledCollectionsRef = React.useRef(false);
  // Trava de ensureSettledCollections nesta sessao. Ao contrario do escopo
  // "all" (que fica marcado em collectionsScopeRef), settledCollections e um
  // estado à parte: nao ha um valor de escopo para conferir "ja e esse
  // escopo", so "ja pedi" ou nao.
  const settledCollectionsLoadedRef = React.useRef(false);
  // Quitados separados da base local na ultima carga do gestor (item 94,
  // 27/11). ensureSettledCollections usa estas linhas em vez de baixar a view
  // banco_dados_clientes_quitados (~74 MB a cada abertura do Resumo) -- e
  // saem da MESMA copia dos ativos, entao nenhum cliente fica nos dois
  // conjuntos nem em nenhum. Consumido (null) assim que vira estado.
  const quitadosDaBaseRef = React.useRef<{
    linhas: LinhaBase[];
    sessao: number;
  } | null>(null);

  const applyCollectionsScope = (scope: CollectionsScope) => {
    collectionsScopeRef.current = scope;
    setCollectionsScope(scope);
  };

  // O gestor NAO carrega BANCO_DADOS ao entrar: a Cobranca abre vazia e ele
  // dispara a consulta quando quiser (requestCollections). Enquanto isso for
  // false, `collections` esta vazio *por escolha*, nao por falha — a tela
  // precisa saber a diferenca para nao mostrar "nenhum resultado".
  //
  // O cobrador segue carregando no login: a query dele ja e restrita a propria
  // carteira (applyCollectorFilter) e ele abre o app justamente para ver a rota
  // do dia — exigir uma consulta manual seria atrito diario sem ganho.
  const [collectionsRequested, setCollectionsRequested] = useState(false);
  const collectionsRequestedRef = React.useRef(false);
  // Promessa em voo de requestCollections. Sem isto, um segundo chamador
  // enquanto a primeira carga ainda roda cai no `if (collectionsRequestedRef.current) return`
  // e recebe uma promise ja resolvida — quem faz `await requestCollections()`
  // (ensureSettledCollections) segue adiante com `allCollections` parcial
  // (o flush progressivo ainda nao terminou), e a tela renderiza numeros
  // subestimados ate um refresh manual.
  const requestCollectionsPromiseRef = React.useRef<Promise<void> | null>(
    null,
  );

  const markCollectionsRequested = () => {
    collectionsRequestedRef.current = true;
    setCollectionsRequested(true);
  };

  // ✅ CORREÇÃO: Ref para mirror do cache para evitar dependências circulares em callbacks
  const clientDataCacheRef = React.useRef(clientDataCache);
  React.useEffect(() => {
    clientDataCacheRef.current = clientDataCache;
  }, [clientDataCache]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Carrega o cadastro de clientes (uma linha por documento).
   *
   * `force` recarrega mesmo com o cadastro em maos -- e o que faz um refresh
   * apos importacao enxergar os dados novos. A promessa em voo e compartilhada:
   * a carga de collections e a de reincidencia sao disparadas juntas e nao
   * podem virar duas varreduras da mesma tabela.
   */
  const loadClientesRegistry = React.useCallback(
    async (force = false): Promise<ClientesRegistry> => {
      if (!force && clientesRegistryRef.current.size > 0) {
        return clientesRegistryRef.current;
      }
      if (registryLoadRef.current) return registryLoadRef.current;

      const request = (async () => {
        try {
          const registry = await fetchClientesRegistry();
          clientesRegistryRef.current = registry;
          setClientesRegistry(registry);
          return registry;
        } catch (err) {
          // Seguimos com o cadastro anterior (ou vazio): `mapRowToCollection`
          // cai para os campos da propria linha de BANCO_DADOS.
          console.warn(
            "Nao foi possivel carregar o cadastro de clientes; usando os campos de BANCO_DADOS.",
            err,
          );
          return clientesRegistryRef.current;
        } finally {
          registryLoadRef.current = null;
        }
      })();

      registryLoadRef.current = request;
      return request;
    },
    [],
  );

  // Marcos de reincidencia derivam do mesmo cadastro. Antes eram tres
  // varreduras independentes da tabela `clientes` -- esta, a do
  // ClientAssignment e a do clientDataCache; agora e uma so, e o resultado
  // alimenta as tres.
  const fetchReincidenciaResets = React.useCallback(async () => {
    if (!isOnline) return;
    try {
      const registry = await loadClientesRegistry(true);

      const resets = new Map<string, string>();
      registry.forEach((cliente, documento) => {
        if (cliente.reincidencia_reset_at) {
          resets.set(documento, cliente.reincidencia_reset_at);
        }
      });
      setReincidenciaResets(resets);
    } catch (err) {
      console.error("Erro ao buscar marcos de reincidência:", err);
    }
  }, [isOnline, loadClientesRegistry]);

  const fetchScheduledVisits = React.useCallback(
    async (useCache = true) => {
      const cacheKey = "scheduled-visits";

      // 1. Load from cache if available
      if (useCache) {
        const cachedData = dataCache.get<ScheduledVisit[]>(cacheKey);
        if (cachedData) {
          console.log("✅ Dados de scheduled visits carregados do cache");
          setScheduledVisits(cachedData);
        }
      }

      // 2. If offline, do not proceed to fetch from network
      if (!isOnline) {
        console.log("🚫 Offline, não buscando visitas agendadas do servidor.");
        return;
      }

      // 3. If online, fetch fresh data
      try {
        console.log("Buscando TODAS as visitas agendadas com paginação...");

        let allVisits: any[] = [];
        let from = 0;
        const pageSize = 1000;
        let hasMore = true;

        while (hasMore) {
          const { data: pageData, error: pageError } = await comRetentativa(
            () =>
              supabase
                .from("scheduled_visits")
                .select("*")
                .order("scheduled_date", { ascending: true })
                // Desempate unico: so por data a ordem entre paginas nao e
                // estavel e visitas podiam ser puladas ou vir repetidas.
                .order("id", { ascending: true })
                .range(from, from + pageSize - 1),
          );

          if (pageError) {
            console.error("Erro ao carregar página de visitas:", pageError);
            throw pageError;
          }

          if (pageData && pageData.length > 0) {
            allVisits = allVisits.concat(pageData);
            if (pageData.length < pageSize) {
              hasMore = false;
            } else {
              from += pageSize;
            }
          } else {
            hasMore = false;
          }
        }

        const transformedVisits: ScheduledVisit[] = (allVisits || []).map(
          (visit) => ({
            id: visit.id,
            collectorId: visit.collector_id,
            clientDocument: visit.client_document,
            clientName: visit.client_name,
            scheduledDate: visit.scheduled_date,
            scheduledTime: visit.scheduled_time,
            status: visit.status,
            notes: visit.notes,
            createdAt: visit.created_at,
            updatedAt: visit.updated_at,
            dataVisitaRealizada: visit.data_visita_realizada,
            clientAddress: visit.client_address,
            clientNumber: visit.client_number,
            clientNeighborhood: visit.client_neighborhood,
            clientCity: visit.client_city,
            totalPendingValue: visit.total_pending_value,
            overdueCount: visit.overdue_count,
            cancellationRequestDate: visit.cancellation_request_date,
            cancellationRequestReason: visit.cancellation_request_reason,
            cancellationApprovedBy: visit.cancellation_approved_by,
            cancellationApprovedAt: visit.cancellation_approved_at,
            cancellationRejectedBy: visit.cancellation_rejected_by,
            cancellationRejectedAt: visit.cancellation_rejected_at,
            cancellationRejectionReason: visit.cancellation_rejection_reason,
            scheduled_by_manager_id: visit.scheduled_by_manager_id, // Add this line
            rescheduleCount: visit.reschedule_count,
            rescheduledTo: visit.rescheduled_to,
            rescheduledFromId: visit.rescheduled_from_id,
            rescheduledToId: visit.rescheduled_to_id,
            rescheduleReason: visit.reschedule_reason ?? undefined,
            channel: visit.channel as ScheduledVisit["channel"],
          }),
        );

        setScheduledVisits(transformedVisits);

        // Cache the fresh data
        dataCache.set(cacheKey, transformedVisits);

        console.log(
          "TODAS as visitas agendadas carregadas:",
          transformedVisits.length,
        );
      } catch (err) {
        // Also log error here and do not clear state
        console.error("Erro ao carregar visitas agendadas:", err);
      }
    },
    [isOnline],
  );

  const getVisitsByCollector = React.useCallback(
    (collectorId: string) =>
      scheduledVisits.filter(
        (visit: ScheduledVisit) => visit.collectorId === collectorId,
      ),
    [scheduledVisits],
  );

  // Exclui visitas pelos ids (limpar pendentes de um cobrador desativado).
  // O chamador define o escopo (atrasadas/agendadas/pendentes); aqui so apaga.
  const deleteScheduledVisits = async (visitIds: string[]) => {
    if (!visitIds || visitIds.length === 0) return;
    try {
      const chunkSize = 200;
      for (let i = 0; i < visitIds.length; i += chunkSize) {
        const chunk = visitIds.slice(i, i + chunkSize);
        const { error } = await supabase
          .from("scheduled_visits")
          .delete()
          .in("id", chunk);
        if (error) throw error;
      }
      await fetchScheduledVisits(false);
    } catch (err) {
      console.error("Erro ao excluir visitas:", err);
      const message =
        err instanceof Error ? err.message : "Erro ao excluir visitas";
      setError(message);
      throw err;
    }
  };

  // Fetch allowed visit dates
  const fetchAllowedVisitDates = React.useCallback(async () => {
    const cacheKey = "allowed-visit-dates";

    // Load from cache if available
    const cachedData = dataCache.get<AllowedVisitDate[]>(cacheKey);
    if (cachedData) {
      console.log("✅ Dados de datas permitidas carregados do cache");
      setAllowedVisitDates(cachedData);
    }

    // If offline, do not proceed to fetch from network
    if (!isOnline) {
      console.log("🚫 Offline, não buscando datas permitidas do servidor.");
      return;
    }

    // If online, fetch fresh data
    try {
      console.log("Buscando datas de visita permitidas...");

      const { data, error: supabaseError } = await supabase
        .from("allowed_visit_dates")
        .select("*")
        .order("city", { ascending: true });

      if (supabaseError) {
        console.error("Erro ao buscar datas permitidas:", supabaseError);
        return;
      }

      const transformedDates = data.map((date) => ({
        id: date.id,
        city: date.city,
        // Bairro opcional: NULL = regra de nivel cidade. collector_id e essencial:
        // as datas sao POR COBRADOR; sem ele o agendamento nao respeita a config
        // de cada cobrador. Ambos alimentam getNextAllowedVisitDate.
        neighborhood: date.neighborhood,
        collector_id: date.collector_id,
        allowed_date: date.allowed_date,
        created_at: date.created_at,
        updated_at: date.updated_at,
      })) as AllowedVisitDate[];

      setAllowedVisitDates(transformedDates);

      // Cache the fresh data
      dataCache.set(cacheKey, transformedDates);

      console.log("Datas permitidas carregadas:", transformedDates.length);
    } catch (err) {
      console.error("Erro ao carregar datas permitidas:", err);
    }
  }, [isOnline]);

  // Faixa de atraso vigente de cada cobrador (vigente_ate IS NULL).
  const fetchCollectorOverdueRanges = React.useCallback(async () => {
    if (!isOnline) return;
    try {
      const { data, error: supabaseError } = await supabase
        .from("collector_overdue_ranges")
        .select("*")
        .is("vigente_ate", null);

      if (supabaseError) {
        console.error("Erro ao buscar faixas de atraso:", supabaseError);
        return;
      }

      setCollectorOverdueRanges(
        (data ?? []).map((row) => ({
          id: row.id,
          collectorId: row.collector_id,
          minDias: row.min_dias,
          maxDias: row.max_dias,
          lojas: row.lojas ?? null,
          ativa: row.ativa ?? true,
          // Sem a migration 20261109000010 as colunas nao vem: fila desligada.
          filaPeso: row.fila_peso ?? null,
          filaPesoTarde: row.fila_peso_tarde ?? null,
          // Sem a migration 20261109000011: ordem padrao e sem limite de valor.
          filaOrdem: row.fila_ordem === "valor" ? "valor" : "atraso",
          filaSaldoMin: row.fila_saldo_min != null ? Number(row.fila_saldo_min) : null,
          filaSaldoMax: row.fila_saldo_max != null ? Number(row.fila_saldo_max) : null,
          vigenteDesde: row.vigente_desde,
          vigenteAte: row.vigente_ate,
        })),
      );
    } catch (err) {
      console.error("Erro ao carregar faixas de atraso:", err);
    }
  }, [isOnline]);

  // Vinculo gerente<->cobrador vigente de cada cobrador (vigente_ate IS NULL).
  const fetchManagerCollectorLinks = React.useCallback(async () => {
    if (!isOnline) return;
    try {
      const { data, error: supabaseError } = await supabase
        .from("manager_collector_links")
        .select("*")
        .is("vigente_ate", null);

      if (supabaseError) {
        console.error("Erro ao buscar vínculos de equipe:", supabaseError);
        return;
      }

      setManagerCollectorLinks(
        (data ?? []).map((row) => ({
          id: row.id,
          managerId: row.manager_id,
          collectorId: row.collector_id,
          vigenteDesde: row.vigente_desde,
          vigenteAte: row.vigente_ate,
        })),
      );
    } catch (err) {
      console.error("Erro ao carregar vínculos de equipe:", err);
    }
  }, [isOnline]);

  // Cria/edita UMA regra da carteira (faixa x lojas) -- RPC atomica que
  // encerra a versao anterior e recusa sobreposicao (migration
  // 20261106000008). Erro do banco sobe com a mensagem de conflito.
  const salvarRegraCarteira = async (
    regraId: string | null,
    collectorId: string,
    minDias: number,
    maxDias: number | null,
    lojas: string[] | null,
    ativa = true,
  ) => {
    // p_regra_id/p_max_dias sao obrigatorios na RPC mas aceitam NULL de
    // verdade (uuid/integer sem valor); o tipo gerado nao marca isso --
    // so DEFAULT NULL vira "| null" no gen types, parametro sem default nao.
    const { error: rpcError } = await supabase.rpc("salvar_regra_carteira", {
      p_regra_id: regraId as string,
      p_collector_id: collectorId,
      p_min_dias: minDias,
      p_max_dias: maxDias as number,
      p_lojas: lojas && lojas.length > 0 ? lojas : undefined,
      p_ativa: ativa,
    });
    if (rpcError) {
      console.error("Erro ao salvar regra da carteira:", rpcError);
      throw new Error(rpcError.message);
    }
    await fetchCollectorOverdueRanges();
  };

  // Liga/desliga UMA regra (nova versao; migration 20261106000009).
  const definirRegraCarteiraAtiva = async (regraId: string, ativa: boolean) => {
    const { error: rpcError } = await supabase.rpc(
      "definir_regra_carteira_ativa",
      { p_regra_id: regraId, p_ativa: ativa },
    );
    if (rpcError) {
      console.error("Erro ao ativar/desativar regra:", rpcError);
      throw new Error(rpcError.message);
    }
    await fetchCollectorOverdueRanges();
  };

  // Fila de Cobranca do cobrador (item 39, migration 20261109000010): grava
  // os pesos de todas as regras dele de uma vez, criando versao nova so das
  // que mudaram. Lista vazia desliga a fila.
  const definirFilaCobranca = async (
    collectorId: string,
    config: FilaConfigRegra[],
  ) => {
    const { error: rpcError } = await supabase.rpc("definir_fila_cobranca", {
      p_collector_id: collectorId,
      p_pesos: config.map((p) => ({
        regra_id: p.regraId,
        peso: p.peso,
        peso_tarde: p.pesoTarde,
        ordem: p.ordem,
        saldo_min: p.saldoMin,
        saldo_max: p.saldoMax,
      })),
    });
    if (rpcError) {
      console.error("Erro ao salvar a fila de cobrança:", rpcError);
      throw new Error(rpcError.message);
    }
    await fetchCollectorOverdueRanges();
  };

  // Encerra UMA regra (vigente_ate = hoje), sem apagar historico.
  // Faixas de UMA loja numa transacao (migration 20261124000005): tira a
  // loja das regras compartilhadas e grava as novas so desta loja.
  const definirCoberturaLoja: CollectionContextType["definirCoberturaLoja"] = async (
    loja,
    faixas,
  ) => {
    const { error: rpcError } = await supabase.rpc("definir_cobertura_loja", {
      p_loja: loja,
      p_faixas: faixas.map((f) => ({
        collector_id: f.collectorId,
        min_dias: f.minDias,
        max_dias: f.maxDias,
      })),
    });
    if (rpcError) {
      console.error("Erro ao definir a cobertura da loja:", rpcError);
      throw new Error(rpcError.message);
    }
    await fetchCollectorOverdueRanges();
  };

  const encerrarRegraCarteira = async (regraId: string) => {
    const { error: rpcError } = await supabase.rpc("encerrar_regra_carteira", {
      p_regra_id: regraId,
    });
    if (rpcError) {
      console.error("Erro ao remover regra da carteira:", rpcError);
      throw new Error(rpcError.message);
    }
    await fetchCollectorOverdueRanges();
  };

  // Fecha o vinculo vigente do cobrador (se houver, com outro gestor) e
  // abre um novo com o gestor informado -- RPC atomica (migration
  // 20261103000005).
  const vincularCobradorAGerente = async (
    managerId: string,
    collectorId: string,
  ) => {
    const { error: rpcError } = await supabase.rpc(
      "vincular_cobrador_a_gerente",
      { p_manager_id: managerId, p_collector_id: collectorId },
    );
    if (rpcError) {
      console.error("Erro ao vincular cobrador a gerente:", rpcError);
      throw rpcError;
    }
    await fetchManagerCollectorLinks();
  };

  // Fecha o vinculo vigente do cobrador, sem abrir um novo (fica sem
  // gestor responsavel).
  const desvincularCobrador = async (collectorId: string) => {
    const { error: rpcError } = await supabase.rpc("desvincular_cobrador", {
      p_collector_id: collectorId,
    });
    if (rpcError) {
      console.error("Erro ao desvincular cobrador:", rpcError);
      throw rpcError;
    }
    await fetchManagerCollectorLinks();
  };

  // Fetch active address history for "New" badge
  const fetchActiveAddressHistory = React.useCallback(async () => {
    // If offline, skip
    if (!isOnline) return;

    try {
      // Precisa paginar: sao mais enderecos atuais do que o teto de ~1000
      // linhas por resposta do PostgREST, e o corte e silencioso (os clientes
      // de fora do primeiro lote ficavam com o endereco antigo).
      const data = await fetchAllPages((from, to) =>
        supabase
          .from("enderecos_historico")
          .select(
            "cliente_documento, created_at, logradouro, numero, bairro, cidade, estado, cep, complemento, origem",
          )
          .eq("is_atual", true)
          .order("cliente_documento", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to),
      );

      setActiveAddressHistory(data as typeof activeAddressHistory);
    } catch (err) {
      console.error("Erro ao carregar histórico de endereços:", err);
    }
  }, [isOnline]);

  // Cache invalidation hooks
  const {
    invalidateCollections,
    invalidatePayments,
    invalidateUsers,
    invalidateVisits,
  } = useRealtimeCacheInvalidation();

  useOfflineSyncCacheInvalidation();

  // Função para atualizar apenas as collections sem recarregar tudo
  const refreshCollections = async () => {
    try {
      console.log("Atualizando collections em tempo real...");
      invalidateCollections(); // Invalidate cache before fetching
      // Carteira nunca pedida (gestor que nao abriu tela que dependa dela):
      // nada a atualizar, e baixa-la aqui custava ~59 MB de egress (item 65).
      // O cache ja foi invalidado: quando ela for pedida, vem fresca.
      if (!collectionsRequestedRef.current) return;
      await fetchCollections(false); // Force fresh fetch
    } catch (error) {
      console.error("Erro ao atualizar collections:", error);
    }
  };

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    // Wait for AuthContext to finish loading before making any decisions
    if (isAuthLoading) {
      console.log("Aguardando autenticação carregar...");
      return;
    }

    // Nova sessao so quando muda QUEM esta logado (o objeto `user` pode ser
    // recriado para a mesma pessoa sem que as cargas dela devam ser perdidas).
    const userIdAtual = user?.id ?? null;
    if (userIdAtual !== sessaoUserIdRef.current) {
      sessaoUserIdRef.current = userIdAtual;
      sessaoRef.current += 1;
    }

    if (user) {
      console.log("Usuário logado, carregando dados...");
      setGlobalLoading(true, "Carregando dados do sistema...");

      const fetchData = async () => {
        try {
          await Promise.all([
            // Sem cache no boot: a lista de usuarios ficava ate 30 min no
            // localStorage e sobrevivia ao F5 (usuario novo/desativado nao
            // aparecia para os outros).
            fetchUsers(false),
            fetchSalePayments(),
            fetchScheduledVisits(),
            fetchMonthlyGoals(),
            fetchAllowedVisitDates(),
            fetchActiveAddressHistory(),
            fetchReincidenciaResets(),
            fetchAcordos(),
            fetchAcordoConfiguracaoPadrao(),
            fetchCadastroCredor(),
            fetchCollectorOverdueRanges(),
            fetchManagerCollectorLinks(),
            // CPF provisório -> real (busca pelo CPF antigo). Só o gestor lê;
            // falha aqui não impede o resto de carregar.
            user.type === "manager"
              ? carregarUnificacoes().catch((e) =>
                  console.error("Erro ao carregar unificações de cadastro:", e),
                )
              : Promise.resolve(),
          ]);

          // Gestor: nada de BANCO_DADOS agora. Ver `collectionsRequested`.
          // As abas que dependem de numeros agregados (Desempenho, Lojas,
          // Clientes) continuam se servindo sozinhas via ensureAllCollections.
          if (user.type !== "manager") {
            markCollectionsRequested();
            await fetchCollections();
          }

          // Sem pg_cron neste projeto (ver migration 20261030000005): a
          // quebra automatica de acordo por atraso (15 dias) e checada aqui,
          // uma vez por sessao, em vez de um job agendado no banco. Nao
          // bloqueia a tela — roda depois que os dados principais ja
          // carregaram.
          supabase
            .rpc("marcar_acordos_quebrados")
            .then(({ data, error: quebraError }) => {
              if (quebraError) {
                console.error("Erro ao checar acordos quebrados:", quebraError);
                return;
              }
              if ((data ?? 0) > 0) {
                console.log(`${data} acordo(s) marcado(s) como quebrado.`);
                fetchAcordos();
              }
            });
          // Mesmo esquema: acordo do Ciclone com todas as parcelas quitadas
          // no titulo vira cumprido (migration 20261216000001).
          supabase
            .rpc("marcar_acordos_cumpridos_no_titulo")
            .then(({ data, error: cumpridoError }) => {
              if (cumpridoError) {
                console.error("Erro ao checar acordos cumpridos no título:", cumpridoError);
                return;
              }
              if ((data ?? 0) > 0) {
                console.log(`${data} acordo(s) cumprido(s) pelo título do Ciclone.`);
                fetchAcordos();
              }
            });
        } catch (error) {
          console.error("Erro ao carregar dados iniciais:", error);
          setError("Erro ao carregar dados iniciais. Tente novamente.");
        }
      };

      // Valvula de emergencia para uma carga travada — NAO o caminho normal.
      // Com 20s ela disparava no meio da carga de BANCO_DADOS e liberava a tela
      // com `allCollections` ainda vazio: era a origem do "conteudo some por
      // alguns segundos". Hoje a carga paralela leva ~12s; 60s so e atingido se
      // a rede realmente empacou, e ai a tela ja tem os lotes parciais.
      timeoutId = setTimeout(() => {
        console.warn(
          "Tempo limite excedido ao carregar dados. Liberando o estado de carregamento.",
        );
        setGlobalLoading(false);
        setLoading(false);
      }, 60000);

      reportLoadProgressRef.current = true;
      fetchData()
        .catch((error) => {
          console.error("Erro ao carregar dados:", error);
          setError("Erro ao carregar dados. Tente novamente.");
        })
        .finally(() => {
          if (timeoutId) clearTimeout(timeoutId); // Clear the timeout
          reportLoadProgressRef.current = false;
          setGlobalLoading(false);
          setLoading(false);
        });

      // Sem tempo real (02/12, Disk IO do Supabase): com qualquer aba
      // escutando, o Realtime consultava o banco a cada poucos segundos, o
      // dia inteiro (realtime.list_changes era a consulta mais pesada do
      // projeto), so para reler sale_payments. BANCO_DADOS ja tinha saido em
      // 16/11 (egress). As acoes do proprio usuario recarregam na hora
      // (refreshData); o que outros mudaram entra ao voltar para a aba
      // (efeito de visibilitychange abaixo) ou no F5.
    } else {
      console.log("Usuário não logado, limpando dados...");
      setAllCollections([]);
      setSettledCollections([]);
      settledCollectionsLoadedRef.current = false;
      quitadosDaBaseRef.current = null;
      // As travas de "ja carreguei" tambem voltam ao zero. O provider nao
      // desmonta no logout: sem isto, sair e entrar de novo na mesma aba
      // deixava collectionsRequestedRef=true (e o escopo em "all"), entao
      // requestCollections/ensureAllCollections achavam que a carteira ja
      // estava carregada e nao buscavam nada -- so os quitados (cuja trava
      // era a unica resetada aqui) apareciam: total menor, todos "Sem
      // Cobrador", valor em aberto R$ 0. O F5 corrigia porque zera os refs.
      collectionsRequestedRef.current = false;
      setCollectionsRequested(false);
      requestCollectionsPromiseRef.current = null;
      applyCollectionsScope("active");
      // Travas de "carga em andamento": a carga da sessao anterior que ainda
      // estiver em voo nao as libera mais (ver sessaoRef), e presas em true
      // fariam o proximo login achar que ja tem carga rodando.
      loadingFullScopeRef.current = false;
      setLoadingFullScope(false);
      loadingSettledCollectionsRef.current = false;
      setLoadingSettledCollections(false);
      setUsers([]);
      setSalePayments([]);
      setScheduledVisits([]);
      setLoading(false);
      setGlobalLoading(false);
    }

    // Cleanup: ao desmontar ou trocar de usuario.
    return () => {
      // A valvula de 60 s do boot pertence a esta sessao: disparada depois
      // do logout derrubaria o loading da proxima.
      if (timeoutId) clearTimeout(timeoutId);
      collectionsCarregadasEmRef.current = 0;
      pagamentosLidosEmRef.current = 0;
    };
    // So QUEM esta logado (id) dispara a carga: o objeto `user` e recriado
    // para a mesma pessoa (restauracao da sessao, perfil relido) e cada
    // recriacao baixava tudo de novo (27/11). Mesmo motivo de sessaoUserIdRef.
  }, [user?.id, isAuthLoading]);

  // Sem realtime em BANCO_DADOS: ao voltar para a aba (celular desbloqueado,
  // troca de aba), recarrega a carteira se a ultima carga passou de
  // COLLECTIONS_STALE_MS. So para quem ja pediu a carteira (gestor que nao
  // abriu nenhuma aba que dependa dela nao baixa nada).
  //
  // Pagamentos (sem realtime desde 02/12): ao voltar, rele sale_payments se a
  // ultima leitura passou de PAYMENTS_STALE_MS -- e o que traz o pagamento
  // que outra pessoa registrou.
  useEffect(() => {
    if (!user) return;
    const aoVoltar = () => {
      if (document.visibilityState !== "visible") return;
      const pagosEm = pagamentosLidosEmRef.current;
      if (pagosEm > 0 && Date.now() - pagosEm >= PAYMENTS_STALE_MS) {
        pagamentosLidosEmRef.current = Date.now(); // evita rajada
        invalidatePayments();
        void fetchSalePayments(false);
      }
      // Acordo feito por outra pessoa (22/12): lista pequena.
      atualizarAcordosSeAntigos();
      if (!collectionsRequestedRef.current) return;
      const carregadaEm = collectionsCarregadasEmRef.current;
      if (carregadaEm === 0) return; // primeira carga ainda em andamento
      if (Date.now() - carregadaEm < COLLECTIONS_STALE_MS) return;
      console.log("Carteira com mais de 30 min; recarregando ao voltar.");
      collectionsCarregadasEmRef.current = Date.now(); // evita rajada
      refreshCollections();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => document.removeEventListener("visibilitychange", aoVoltar);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Escutar evento de sincronização offline para recarregar dados
  useEffect(() => {
    const handleOfflineDataSynced = () => {
      // Debounce para evitar múltiplas chamadas em sequência
      setTimeout(() => {
        console.log(
          "Sincronização offline concluída. Atualizando todos os dados...",
        );
        refreshData();
      }, 100);
    };

    window.addEventListener(
      "offlineDataSynced",
      handleOfflineDataSynced as EventListener,
    );

    return () => {
      window.removeEventListener(
        "offlineDataSynced",
        handleOfflineDataSynced as EventListener,
      );
    };
  }, []);

  // Uma carga por vez (ver collectionsLoadRef). Pedido durante uma carga:
  // agenda UMA recarga para depois dela (pedidos repetidos se juntam) e
  // devolve a promessa dessa recarga. A recarga le o escopo do ref na hora
  // de rodar -- ensureAllCollections ja o deixa em "all" antes de pedir.
  const fetchCollections = (
    useCache = true,
    requestedScope?: CollectionsScope,
  ): Promise<void> => {
    if (!collectionsLoadRef.current) {
      const carga = loadCollectionsOnce(
        useCache,
        requestedScope ?? collectionsScopeRef.current,
      )
        .then(() => {
          collectionsCarregadasEmRef.current = Date.now();
        })
        .finally(() => {
        collectionsLoadRef.current = null;
      });
      collectionsLoadRef.current = carga;
      return carga;
    }
    collectionsNextUseCacheRef.current =
      collectionsNextUseCacheRef.current && useCache;
    if (!collectionsNextLoadRef.current) {
      console.log("Carga de collections em andamento; recarga enfileirada.");
      collectionsNextLoadRef.current = collectionsLoadRef.current
        .catch(() => undefined)
        .then(() => {
          collectionsNextLoadRef.current = null;
          const useCacheProxima = collectionsNextUseCacheRef.current;
          collectionsNextUseCacheRef.current = true;
          return fetchCollections(useCacheProxima);
        });
    }
    return collectionsNextLoadRef.current;
  };

  // Cobrador de carteira (Interno/Terceirizado/Juridico): os clientes dele
  // que ja quitaram tudo, para a Carteira completa mostrar quem quitou ha
  // pouco (QUITADO_VISIVEL_DIAS) e a busca achar qualquer quitado. O escopo
  // "active" exclui justamente esses clientes. Volume pequeno (no maximo
  // ~900 parcelas por cobrador em 2026-11-13; ~6 ms com o filtro de
  // user_id -- sem ele a RLS varre a tabela, ver applyCollectorFilter).
  // Recarregado junto com a carteira, para o cliente que acabou de quitar
  // passar de um conjunto ao outro na mesma carga, sem sumir no meio.
  // Falha devolve null: a carteira nao depende disto.
  const carregarQuitadosDoCobrador = async (
    userId: string,
    registry: ClientesRegistry,
  ): Promise<Collection[] | null> => {
    try {
      const source = SETTLED_COLLECTIONS_SOURCE as "BANCO_DADOS";
      const linhas = await fetchAllRows<BancoDadosRow>((from, to) =>
        supabase
          .from(source)
          .select("*")
          .eq("user_id", userId)
          .order("id_parcela", { ascending: true })
          .range(from, to),
      );
      return linhas.map((row) => mapRowToCollection(row, registry));
    } catch (err) {
      console.error("Erro ao carregar clientes quitados do cobrador:", err);
      return null;
    }
  };

  const loadCollectionsOnce = async (
    useCache: boolean,
    requestedScope: CollectionsScope,
  ) => {
    // Usuario e sessao de AGORA (ver currentUserRef/sessaoRef). `user` aqui
    // sombreia o da closure de proposito: tudo abaixo usa o atual.
    const user = currentUserRef.current;
    const sessao = sessaoRef.current;
    const sessaoAtiva = () => sessao === sessaoRef.current;

    // Cobrador nunca usa a view: a carteira dele ja e o recorte, e ele precisa
    // do historico completo em maos para trabalhar offline.
    const scope: CollectionsScope =
      user?.type === "collector" ? "all" : requestedScope;

    // Recarga que sobrou na fila depois do logout: sem ninguem logado, nao
    // ha recorte a buscar (e a sessao anonima nao tem leitura nessas tabelas).
    if (!user) return;

    try {
      setError(null);

      const cacheKey = `collections-${user?.id || "all"}-${user?.type || "manager"}-${scope}`;

      // Try to get from cache first
      if (useCache) {
        const cachedData = collectionsCache.get<Collection[]>(cacheKey);
        if (cachedData) {
          console.log(
            "✅ Dados de collections carregados do cache",
            cachedData.length,
            "registros",
          );
          setAllCollections(cachedData);
          return;
        }
      } else {
        console.log("🔄 Fetch forçado sem cache (useCache=false)");
      }

      // Se estiver offline e não houver cache, não prosseguir com a busca de rede
      if (!isOnline) {
        console.log(
          "🚫 Offline e sem cache de collections. A busca de dados foi ignorada.",
        );
        // Manter os dados existentes ou um array vazio se não houver nada
        setAllCollections((prev) => (prev.length > 0 ? prev : []));
        return;
      }

      // Gestor (item 94, 26/11): base guardada no navegador + so o que mudou
      // desde a ultima abertura (utils/baseLocal). Antes, cada F5 baixava a
      // base inteira (~133 MB, egress do Supabase). Os escopos saem da copia
      // local com a mesma regra das views (ativos = cliente com saldo). Se a
      // base local falhar por qualquer motivo, segue a carga de rede abaixo.
      if (user.type === "manager" && baseLocalDisponivel()) {
        try {
          const inicio = Date.now();
          const registryLocal = await loadClientesRegistry(!useCache);
          // Recarga forcada (useCache=false, ex.: depois de pagamento) tambem
          // e incremental: alterado_em pega o que mudou.
          const base = await carregarBaseGestor({
            onProgresso: (carregadas, total) => {
              if (total && reportLoadProgressRef.current && sessaoAtiva()) {
                setGlobalLoading(
                  true,
                  `Carregando títulos... ${carregadas.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}`,
                );
              }
            },
          });
          if (!sessaoAtiva()) return;
          let linhasEscopo = base.linhas;
          quitadosDaBaseRef.current = null;
          if (scope !== "all") {
            const partes = separarPorSaldo(base.linhas);
            linhasEscopo = partes.ativas;
            if (
              settledCollectionsLoadedRef.current &&
              !loadingSettledCollectionsRef.current
            ) {
              // Quitados ja na tela: recalcula junto, da mesma copia. Antes so
              // os ativos eram relidos e quem quitava depois de um pagamento
              // sumia dos dois conjuntos ate o proximo F5.
              setSettledCollections(
                partes.quitadas.map((row) =>
                  mapRowToCollection(row, registryLocal),
                ),
              );
            } else {
              quitadosDaBaseRef.current = { linhas: partes.quitadas, sessao };
            }
          }
          const dados = linhasEscopo.map((row) =>
            mapRowToCollection(row, registryLocal),
          );
          setAllCollections(dados);
          collectionsCache.set(cacheKey, dados);
          invalidateCollections();
          applyCollectionsScope(scope);
          console.log(
            `Collections da base local: ${dados.length} (${scope}), ${base.origem}, ${base.baixadas} linhas pela rede, ${Date.now() - inicio}ms`,
          );
          return;
        } catch (err) {
          console.warn("Base local indisponível; carregando pela rede.", err);
        }
      }

      // A view expoe exatamente as colunas de BANCO_DADOS (SELECT b.*), entao o
      // Row e o mesmo; o cast so resolve o fato de `from()` ter overloads
      // separados para tabela e view, que uma uniao das duas nao satisfaz.
      let effectiveScope = scope;
      let source = COLLECTIONS_SOURCE[scope] as "BANCO_DADOS";
      console.log(`Buscando dados de ${source} (escopo: ${scope})...`);

      // O recorte do cobrador precisa ser reaplicado em CADA requisicao (na
      // contagem e em cada pagina), por isso e uma funcao e nao um builder
      // guardado numa variavel.
      //
      // Vale para TODO perfil que nao e gestor (Externo e os 3 de carteira).
      // A RLS ja restringe a `user_id = eu`, mas a policy e um OR com o
      // teste de gestor, e o Postgres nao usa o indice de user_id atras
      // desse OR: cada pagina varria a tabela pela PK descartando ~130 mil
      // linhas (~600 ms por pagina). Com o filtro explicito usa
      // idx_banco_dados_user_id (~50 ms). Mesmo resultado que a RLS ja da.
      const applyCollectorFilter = <Q extends { eq: (col: "user_id", v: string) => Q }>(
        query: Q,
      ): Q => {
        if (!user || user.type === "manager") return query;
        return query.eq("user_id", user.id);
      };

      // Um builder NOVO por chamada. Reaproveitar o mesmo objeto entre
      // chamadas fazia o supabase-js concatenar o order a cada uma, e a
      // ultima saia com "order=id_parcela.asc" repetido uma vez por pagina ja
      // carregada.
      //
      // Faixa por id_parcela em vez de OFFSET: um index range scan tem custo
      // independente da profundidade (ver fetchAllPagesByIdRange). `lt` nulo
      // significa "sem limite superior" (ultima faixa).
      const buildRangeQuery = (gte: number, lt: number | null) => {
        const base = applyCollectorFilter(supabase.from(source).select("*"))
          .order("id_parcela", { ascending: true })
          .gte("id_parcela", gte)
          .limit(COLLECTIONS_PAGE_SIZE);
        return lt === null ? base : base.lt("id_parcela", lt);
      };

      const normalizeStatusError = (status: number, error: unknown) =>
        status >= 300 && !error
          ? {
              message: `HTTP ${status} ao consultar ${source}`,
              details: "",
              hint: "",
              code: String(status),
              name: "PostgrestError",
            }
          : error;

      // Contagem (so para a mensagem de progresso) + limites de id_parcela
      // (para montar as faixas) -- as 3 precisam do MESMO filtro de cobrador.
      //
      // O supabase-js nem sempre preenche `error` num HEAD com status >= 500
      // (resposta sem corpo pra parsear como PostgrestError) — ele volta
      // como sucesso com `count: 0`. Sem checar o status manualmente, um 503
      // passageiro no servidor vira "cliente sem titulo nenhum" pro usuario.
      const fetchScopeStats = async () => {
        const [countRes, minRes, maxRes] = await Promise.all([
          comRetentativa(() =>
            applyCollectorFilter(
              supabase
                .from(source)
                .select("id_parcela", { count: "exact", head: true }),
            ),
          ),
          comRetentativa(() =>
            applyCollectorFilter(supabase.from(source).select("id_parcela"))
              .order("id_parcela", { ascending: true })
              .limit(1),
          ),
          comRetentativa(() =>
            applyCollectorFilter(supabase.from(source).select("id_parcela"))
              .order("id_parcela", { ascending: false })
              .limit(1),
          ),
        ]);

        const error =
          normalizeStatusError(countRes.status, countRes.error) ||
          normalizeStatusError(minRes.status, minRes.error) ||
          normalizeStatusError(maxRes.status, maxRes.error);

        return {
          count: error ? null : (countRes.count ?? null),
          min: (minRes.data?.[0]?.id_parcela as number | undefined) ?? null,
          max: (maxRes.data?.[0]?.id_parcela as number | undefined) ?? null,
          error,
        };
      };

      let { count, min, max, error: statsError } = await fetchScopeStats();

      // A view pode nao existir ainda (codigo publicado antes da migration).
      // Subir o app com a tabela inteira e ruim, mas subir sem dado nenhum e
      // pior — entao cai para "all" em vez de falhar.
      if (statsError && effectiveScope === "active") {
        console.warn(
          `Falha ao consultar ${source}; caindo para ${COLLECTIONS_SOURCE.all}. A migration 20260827000001 foi aplicada?`,
          statsError,
        );
        effectiveScope = "all";
        source = COLLECTIONS_SOURCE.all;
        ({ count, min, max, error: statsError } = await fetchScopeStats());
      }

      if (statsError) {
        // Sem os limites de id nao ha como montar as faixas: tratar como
        // "escopo vazio" apagaria a carteira da tela. Falha e mantem o que
        // ja estava carregado.
        throw statsError;
      }

      const total = statsError ? null : count;

      // O cadastro (tabela `clientes`) precisa estar em maos ANTES de mapear as
      // linhas: e ele que preenche nome, apelido, telefones e e-mail de cada
      // parcela. Num refresh forcado (pos-importacao) recarregamos o cadastro
      // junto, senao as parcelas sairiam com os contatos antigos.
      const registry = await loadClientesRegistry(!useCache);

      // Em paralelo com as paginas abaixo (nunca rejeita: falha vira null).
      const quitadosPromise =
        effectiveScope === "active" && isWalletCollectorType(user.type)
          ? carregarQuitadosDoCobrador(user.id, registry)
          : Promise.resolve(null);

      // So o conjunto COMPLETO vai para a tela. Antes, no boot, lotes
      // parciais eram publicados a cada 2,5s; se uma faixa falhava no meio,
      // a tela ficava com a carteira pela metade ate um F5. Em erro, o que
      // ja estava carregado continua (nada e substituido).
      const buffer: Collection[] = [];

      const onBatch = (batchRows: BancoDadosRow[], loadedCount: number) => {
        for (const row of batchRows)
          buffer.push(mapRowToCollection(row, registry));

        if (total && reportLoadProgressRef.current && sessaoAtiva()) {
          setGlobalLoading(
            true,
            `Carregando títulos... ${loadedCount.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")}`,
          );
        }
      };

      const started = Date.now();

      // `accumulate: false`: as linhas cruas viram Collection em `onBatch` e
      // sao descartadas na hora — segurar as duas versoes de 111k linhas ao
      // mesmo tempo pesa demais em celular.
      //
      // min/max nulos: escopo vazio (ou nao foi possivel obter os limites) —
      // nada a buscar.
      if (min !== null && max !== null) {
        await fetchAllPagesByIdRange<BancoDadosRow>(
          buildRangeQuery,
          { min, max },
          (row) => Number(row.id_parcela),
          {
            pageSize: COLLECTIONS_PAGE_SIZE,
            concurrency: COLLECTIONS_CONCURRENCY,
            accumulate: false,
            onBatch,
          },
        );
      }

      // Faixa por id_parcela: cada linha pertence a exatamente uma faixa
      // pelo seu proprio id, entao nao ha o que deduplicar aqui (ao contrario
      // do OFFSET antigo, que podia repetir linha sob escrita concorrente).
      const transformedData = buffer;

      const quitadosDoCobrador = await quitadosPromise;

      // Sessao trocou durante a carga: o resultado e de outro usuario (ou de
      // ninguem). Nao publica, nao guarda em cache, nao mexe no escopo.
      if (!sessaoAtiva()) {
        console.log("Carga de collections de uma sessão anterior descartada.");
        return;
      }

      // Mesmo lugar do complemento do filtro "Pago" (settledCollections):
      // so o gestor usa aquele, e so o cobrador de carteira usa este.
      if (quitadosDoCobrador) setSettledCollections(quitadosDoCobrador);

      if (transformedData.length === 0) {
        console.warn("Nenhum dado retornado do Supabase");
        setAllCollections([]);
        return;
      }

      setAllCollections(transformedData);

      // Cache the data using dedicated collections cache
      collectionsCache.set(cacheKey, transformedData);

      // As derivacoes (client-groups, dashboard-stats, performance) se cacheiam
      // sozinhas na primeira chamada. Se alguma rodou sobre um lote parcial,
      // esse resultado ficaria valendo por minutos — descarta.
      invalidateCollections();

      // So confirma o escopo depois que a carga deu certo, e usa o efetivo: se
      // caiu para a tabela cheia, o estado nao pode dizer que esta em "active".
      applyCollectionsScope(effectiveScope);

      console.log(
        `Collections carregadas: ${transformedData.length} (${effectiveScope}) em ${Date.now() - started}ms`,
      );
    } catch (err) {
      console.error("Erro ao carregar collections:", err);
      // Falha de uma sessao que ja acabou (tipico: o logout derrubou a
      // permissao no meio da carga) nao e erro da sessao atual.
      if (!sessaoAtiva()) return;
      setError(
        "Não foi possível carregar todos os títulos (instabilidade na conexão). Atualize a página em instantes.",
      );
    } finally {
      if (sessaoAtiva()) setLoading(false);
    }
  };

  // Promove o escopo para a tabela inteira.
  //
  // Desempenho, Dashboard, Lojas e Clientes somam recebimentos de clientes que
  // ja quitaram tudo — inclusive quem quitou no mes corrente, que o escopo
  // "active" exclui. Sem isso os numeros dessas telas ficam subestimados.
  // Carga sob demanda da Cobranca do gestor. Idempotente: se os dados ja foram
  // pedidos (por aqui ou por uma aba que promoveu o escopo), nao refaz nada.
  //
  // `semTelaCheia`: `loading` vira o "Carregando" do app inteiro, que desmonta
  // a pagina de baixo (perde a aba e o clique que pediu a carga). Quem so quer
  // abrir a Ficha carrega sem isso e mostra o proprio indicador no botao.
  const requestCollections = (
    opcoes: { semTelaCheia?: boolean } = {},
  ): Promise<void> => {
    // Carga em voo: devolve a MESMA promise em vez de uma ja resolvida, senao
    // quem faz `await requestCollections()` (ensureSettledCollections) acha
    // que terminou antes da hora.
    if (requestCollectionsPromiseRef.current) {
      // Carga discreta em voo e agora uma tela precisa da carteira: sobe o
      // "Carregando" (a propria carga o baixa no finally).
      if (!opcoes.semTelaCheia) setLoading(true);
      return requestCollectionsPromiseRef.current;
    }
    if (collectionsRequestedRef.current) return Promise.resolve();

    // Trava a reentrada no ref (efeito imediato, ao contrario do estado), mas
    // NAO publica `collectionsRequested` ainda: trocar a tela agora exibiria
    // uma tabela vazia durante toda a carga. A troca acontece no fim.
    collectionsRequestedRef.current = true;

    // fetchCollections so baixa o loading no finally e nunca o sobe — sem isto
    // o botao nao teria como indicar que a consulta esta em andamento.
    if (!opcoes.semTelaCheia) setLoading(true);
    const sessao = sessaoRef.current;
    const promise = (async () => {
      try {
        await fetchCollections();
      } finally {
        // Logout no meio: o logout ja zerou estas travas para a proxima
        // sessao, e marcar "pedido" agora faria o proximo login pular a carga.
        if (sessao === sessaoRef.current) {
          setCollectionsRequested(true);
          requestCollectionsPromiseRef.current = null;
        }
      }
    })();
    requestCollectionsPromiseRef.current = promise;
    return promise;
  };

  const ensureAllCollections = async () => {
    // Cobrador ja carrega a carteira dele inteira; nao ha o que promover.
    if (user?.type === "collector") return;
    // Promover o escopo tambem conta como "os dados foram pedidos": sem isto a
    // Cobranca voltaria a oferecer o botao de consulta depois de o gestor
    // passar pelo Desempenho, que ja carregou tudo.
    markCollectionsRequested();
    if (collectionsScopeRef.current === "all") return;
    if (loadingFullScopeRef.current) return;

    loadingFullScopeRef.current = true;
    setLoadingFullScope(true);

    // Assume o alvo antes de buscar: se uma recarga do realtime for drenada no
    // meio desta carga, ela precisa buscar "all" tambem — nao voltar a "active"
    // e desfazer a promocao.
    collectionsScopeRef.current = "all";
    const sessao = sessaoRef.current;

    try {
      await fetchCollections(true, "all");
      // "all" ja inclui os quitados; o complemento em separado ficaria
      // duplicado dentro de `collections` (useMemo soma os dois arrays).
      if (sessao === sessaoRef.current) setSettledCollections([]);
    } finally {
      // Sessao trocada: o logout ja liberou a trava; liberar de novo aqui
      // poderia soltar a de uma carga da sessao nova.
      if (sessao === sessaoRef.current) {
        loadingFullScopeRef.current = false;
        setLoadingFullScope(false);
      }
    }
  };

  // Carrega os clientes 100% quitados (view banco_dados_clientes_quitados,
  // migration 20261029000003) em `settledCollections`, sem tocar em
  // allCollections nem promover o escopo para "all". So o filtro "Pago" da
  // Cobranca precisa disso: o escopo "active" ja exclui justamente quem
  // quitou tudo.
  const ensureSettledCollections = async () => {
    if (user?.type === "collector") return;

    // Garante o escopo "active" carregado, em paralelo com o complemento
    // abaixo (idempotente: se o gestor ja clicou "Consultar cobrancas", ou
    // outra chamada ja estiver em voo, isto so devolve essa promessa).
    // SEM ISTO: marcar "dados pedidos" aqui e so buscar o complemento faria
    // `collectionsRequested` virar true com os dados incompletos (so
    // quitados, sem quem ainda deve) sempre que o gestor abrisse uma aba
    // promovida (Desempenho/Lojas/Clientes) antes de clicar no botao da
    // Cobranca — o botao sumia e a tabela vinha truncada.
    const activeLoad = requestCollections();

    // "all" ja inclui os quitados; nao ha o que buscar a mais.
    if (
      collectionsScopeRef.current === "all" ||
      settledCollectionsLoadedRef.current ||
      loadingSettledCollectionsRef.current
    ) {
      await activeLoad;
      return;
    }

    loadingSettledCollectionsRef.current = true;
    setLoadingSettledCollections(true);
    // Trava antes de buscar, mesma razao do ensureAllCollections: duas
    // chamadas concorrentes nao podem disparar duas varreduras da view.
    settledCollectionsLoadedRef.current = true;
    const sessao = sessaoRef.current;
    const sessaoAtiva = () => sessao === sessaoRef.current;

    try {
      // Gestor (item 94, 27/11): os quitados saem da base guardada no
      // navegador, da mesma copia dos ativos -- sem rede. Qualquer falha cai
      // na busca pela view logo abaixo, como antes.
      if (user?.type === "manager" && baseLocalDisponivel()) {
        try {
          const inicio = Date.now();
          await activeLoad;
          if (!sessaoAtiva()) return;
          const guardado = quitadosDaBaseRef.current;
          const linhas =
            guardado && guardado.sessao === sessao
              ? guardado.linhas
              : separarPorSaldo((await carregarBaseGestor()).linhas).quitadas;
          quitadosDaBaseRef.current = null;
          const registryLocal = await loadClientesRegistry();
          if (!sessaoAtiva()) return;
          setSettledCollections(
            linhas.map((row) => mapRowToCollection(row, registryLocal)),
          );
          invalidateCollections();
          console.log(
            `Quitados da base local: ${linhas.length}, ${guardado ? "mesma carga dos ativos" : "base relida"}, ${Date.now() - inicio}ms`,
          );
          return;
        } catch (err) {
          console.warn("Base local indisponível para os quitados; carregando pela rede.", err);
        }
      }

      const source = SETTLED_COLLECTIONS_SOURCE as "BANCO_DADOS";
      const registry = await loadClientesRegistry();

      // Faixa por id_parcela em vez de OFFSET -- mesma razao de
      // fetchCollections: index range scan, custo independente da
      // profundidade (ver fetchAllPagesByIdRange).
      const buildRangeQuery = (gte: number, lt: number | null) => {
        const base = supabase
          .from(source)
          .select("*")
          .order("id_parcela", { ascending: true })
          .gte("id_parcela", gte)
          .limit(COLLECTIONS_PAGE_SIZE);
        return lt === null ? base : base.lt("id_parcela", lt);
      };

      const [minRes, maxRes] = await Promise.all([
        comRetentativa(() =>
          supabase
            .from(source)
            .select("id_parcela")
            .order("id_parcela", { ascending: true })
            .limit(1),
        ),
        comRetentativa(() =>
          supabase
            .from(source)
            .select("id_parcela")
            .order("id_parcela", { ascending: false })
            .limit(1),
        ),
      ]);
      if (minRes.error || maxRes.error) throw minRes.error || maxRes.error;
      const min = (minRes.data?.[0]?.id_parcela as number | undefined) ?? null;
      const max = (maxRes.data?.[0]?.id_parcela as number | undefined) ?? null;

      const buffer: Collection[] = [];
      const onBatch = (batchRows: BancoDadosRow[]) => {
        for (const row of batchRows)
          buffer.push(mapRowToCollection(row, registry));
      };

      if (min !== null && max !== null) {
        await fetchAllPagesByIdRange<BancoDadosRow>(
          buildRangeQuery,
          { min, max },
          (row) => Number(row.id_parcela),
          {
            pageSize: COLLECTIONS_PAGE_SIZE,
            concurrency: COLLECTIONS_CONCURRENCY,
            accumulate: false,
            onBatch,
          },
        );
      }

      // So libera o loading depois que o escopo "active" tambem terminar:
      // senao Desempenho/Lojas/Clientes renderizariam com os quitados prontos
      // mas o resto da carteira ainda faltando (numero subestimado por um
      // instante).
      await activeLoad;

      // Faixa por id_parcela: cada linha pertence a exatamente uma faixa, nao
      // ha o que deduplicar (ao contrario do OFFSET antigo).
      // Sessao trocada no meio: quitados do usuario anterior, descarta (o
      // logout ja zerou as travas para a proxima sessao).
      if (!sessaoAtiva()) return;
      setSettledCollections(buffer);
      invalidateCollections();
    } catch (err) {
      console.error("Erro ao carregar clientes quitados:", err);
      if (!sessaoAtiva()) return;
      // Permite tentar de novo na proxima vez que o filtro "Pago" for aberto.
      settledCollectionsLoadedRef.current = false;
    } finally {
      if (sessaoAtiva()) {
        loadingSettledCollectionsRef.current = false;
        setLoadingSettledCollections(false);
      }
    }
  };

  const fetchUsers = async (useCache = true) => {
    try {
      const cacheKey = "users";

      // Try to get from cache first
      if (useCache) {
        const cachedData = userCache.get<User[]>(cacheKey);
        if (cachedData) {
          console.log("Dados de usuários carregados do cache");
          setUsers(cachedData);
          return;
        }
      }

      console.log("Buscando usuários...");

      const { data, error: supabaseError } = await comRetentativa(() =>
        supabase.from("users").select("*").order("name", { ascending: true }),
      );

      if (supabaseError) {
        console.error("Erro ao buscar usuários:", supabaseError);
        throw supabaseError;
      }

      const transformedUsers: User[] = (data || []).map((user) => ({
        id: user.id,
        name: user.name,
        login: user.login,
        type: user.type as UserType,
        createdAt: user.created_at || new Date().toISOString(),
        active: user.active ?? true,
        diasQuitadoNaCarteira: user.dias_quitado_na_carteira ?? 7,
      }));

      setUsers(transformedUsers);

      // Cache the data
      userCache.set(cacheKey, transformedUsers);

      console.log("Usuários carregados:", transformedUsers.length);
    } catch (err) {
      console.error("Erro ao carregar usuários:", err);
    }
  };

  const updateCollection = async (id: number, updates: Partial<Collection>) => {
    try {
      // Converter updates para formato do banco
      const dbUpdates: any = {};

      if (updates.status !== undefined) dbUpdates.status = updates.status;
      if (updates.valor_recebido !== undefined)
        dbUpdates.valor_recebido = updates.valor_recebido;
      if (updates.data_de_recebimento !== undefined)
        dbUpdates.data_de_recebimento = toYYYYMMDD(
          updates.data_de_recebimento,
        );
      if (updates.obs !== undefined) dbUpdates.obs = updates.obs;
      if (updates.user_id !== undefined) dbUpdates.user_id = updates.user_id;
      if (updates.desconto !== undefined) dbUpdates.desconto = updates.desconto; // Added this line
      if (updates.situacao !== undefined) dbUpdates.situacao = updates.situacao;

      const { error: supabaseError } = await supabase
        .from("BANCO_DADOS")
        .update(dbUpdates)
        .eq("id_parcela", id);

      if (supabaseError) {
        throw supabaseError;
      }

      // Atualizar estado local
      setAllCollections((prev) =>
        prev.map((collection) =>
          collection.id_parcela === id
            ? { ...collection, ...updates }
            : collection,
        ),
      );

      console.log("Collection atualizada:", id, updates);
    } catch (err) {
      console.error("Erro ao atualizar collection:", err);
      setError(
        err instanceof Error ? err.message : "Erro ao atualizar cobrança",
      );
    }
  };

  // --- Acordos de renegociacao (perfis carteira: Interno/Terceirizado/
  // Juridico) --- ver supabase/migrations/20261030000005_criar_acordos_renegociacao.sql.

  type AcordoRow = Database["public"]["Tables"]["acordos"]["Row"];
  type AcordoTituloRow = Database["public"]["Tables"]["acordo_titulos"]["Row"];
  type AcordoParcelaRow =
    Database["public"]["Tables"]["acordo_parcelas"]["Row"];
  type AcordoPagamentoRow =
    Database["public"]["Tables"]["acordo_pagamentos"]["Row"];

  const mapAcordoRow = (row: AcordoRow): Acordo => ({
    id: row.id,
    clientDocument: row.client_document,
    clientName: row.client_name,
    collectorId: row.collector_id,
    valorNegociado: Number(row.valor_negociado),
    numeroParcelas: row.numero_parcelas,
    status: row.status as AcordoStatus,
    motivoCancelamento: row.motivo_cancelamento,
    acordoOrigemId: row.acordo_origem_id,
    createdById: row.created_by_id,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
    formaPagamentoParcelas: row.forma_pagamento_parcelas,
    testemunha1Nome: row.testemunha1_nome,
    testemunha1Cpf: row.testemunha1_cpf,
    testemunha2Nome: row.testemunha2_nome,
    testemunha2Cpf: row.testemunha2_cpf,
    multaPercentualAplicado: Number(row.multa_percentual_aplicado),
    jurosPercentualAmAplicado: Number(row.juros_percentual_am_aplicado),
    descontoPercentualAplicado: Number(row.desconto_percentual_aplicado),
    descontoBase: row.desconto_base === "encargos" ? "encargos" : "total",
    acrescimoAPartirParcelaAplicado: row.acrescimo_a_partir_parcela_aplicado,
    acrescimoMultaPercentualAplicado:
      row.acrescimo_multa_percentual_aplicado == null
        ? null
        : Number(row.acrescimo_multa_percentual_aplicado),
    acrescimoJurosPercentualAmAplicado:
      row.acrescimo_juros_percentual_am_aplicado == null
        ? null
        : Number(row.acrescimo_juros_percentual_am_aplicado),
    enviadoFinanceiroEm: row.enviado_financeiro_em ?? null,
    enviadoFinanceiroPor: row.enviado_financeiro_por ?? null,
  });

  /**
   * Parcelas em aberto dos acordos ATIVOS, em lote (não por cliente) -- usada
   * por clientMaxOverdueDays para o atraso refletir o cronograma do acordo em
   * vez do título original (ver migration 20261104000001). Só os acordos
   * ativos entram aqui (lista naturalmente pequena); detalhe completo de um
   * acordo específico continua em fetchAcordoDetalhe.
   */
  const fetchAcordoAtivoOverdueMap = async (
    acordosAtivos: Acordo[],
    aindaVale: () => boolean,
  ): Promise<boolean> => {
    if (acordosAtivos.length === 0) {
      if (aindaVale()) setAcordoAtivoOverdueMap(new Map());
      return true;
    }

    const acordoIdParaDocumento = new Map(
      acordosAtivos.map((a) => [a.id, a.clientDocument]),
    );

    const { data: parcelasData, error: parcelasError } = await supabase
      .from("acordo_parcelas")
      .select("id, acordo_id, data_vencimento, valor_parcela")
      .in(
        "acordo_id",
        acordosAtivos.map((a) => a.id),
      );
    if (parcelasError) {
      console.error("Erro ao buscar parcelas de acordos ativos:", parcelasError);
      return false;
    }

    const parcelaIds = (parcelasData ?? []).map((p) => p.id);
    const { data: pagamentosData, error: pagamentosError } = parcelaIds.length
      ? await supabase
          .from("acordo_pagamentos")
          .select("acordo_parcela_id, valor_pago")
          .in("acordo_parcela_id", parcelaIds)
      : { data: [] as { acordo_parcela_id: string; valor_pago: number }[], error: null };
    if (pagamentosError) {
      console.error(
        "Erro ao buscar pagamentos de acordos ativos:",
        pagamentosError,
      );
      return false;
    }

    // 16/12: parcela quitada no titulo do Ciclone nao e atraso (migration
    // 20261216000002). Falha aqui so loga: fica a conta antiga (so o app),
    // como era antes.
    const { data: quitadasTitulo, error: quitadasError } = await supabase.rpc(
      "acordo_parcelas_quitadas_no_titulo",
      { p_acordo_ids: acordosAtivos.map((a) => a.id) },
    );
    if (quitadasError)
      console.error("Erro ao conferir parcelas no título do Ciclone:", quitadasError);
    const quitadaNoTitulo = new Set(
      (quitadasError ? [] : (quitadasTitulo ?? [])).map((r) => r.acordo_parcela_id),
    );

    const pagoPorParcela = new Map<string, number>();
    (pagamentosData ?? []).forEach((pg) => {
      pagoPorParcela.set(
        pg.acordo_parcela_id,
        (pagoPorParcela.get(pg.acordo_parcela_id) ?? 0) + Number(pg.valor_pago),
      );
    });

    const map = new Map<string, { dataVencimento: string; saldo: number }[]>();
    // Entrada (mesmo vazia) para TODO cliente com acordo ativo -- e o que
    // diferencia "sem acordo ativo" (usa titulo) de "acordo ativo sem
    // parcela em aberto" em clientMaxOverdueDays.
    acordosAtivos.forEach((a) => {
      if (!map.has(a.clientDocument)) map.set(a.clientDocument, []);
    });
    (parcelasData ?? []).forEach((p) => {
      const documento = acordoIdParaDocumento.get(p.acordo_id);
      if (!documento) return;
      const saldo = quitadaNoTitulo.has(p.id)
        ? 0
        : Number(p.valor_parcela) - (pagoPorParcela.get(p.id) ?? 0);
      map.get(documento)!.push({ dataVencimento: p.data_vencimento, saldo });
    });

    // Acordo por venda (17/12, migration 20261217000007): quais titulos sao
    // de cada acordo. O titulo de fora segue cobrado como titulo normal.
    // Falha aqui so loga: sem o mapa, fica a conta antiga (so o acordo).
    const { data: cobertosData, error: cobertosError } = await supabase.rpc(
      "titulos_cobertos_por_acordo",
      { p_acordo_ids: acordosAtivos.map((a) => a.id) },
    );
    if (cobertosError)
      console.error("Erro ao buscar os títulos dos acordos ativos:", cobertosError);
    const resultado: AcordoAtivoOverdueMap = map;
    if (!cobertosError) {
      resultado.titulosEmAcordo = new Map(
        (cobertosData ?? []).map(
          (r) => [Number(r.id_parcela), r.acordo_id],
        ),
      );
    }
    if (aindaVale()) setAcordoAtivoOverdueMap(resultado);
    return true;
  };

  // Ordem das buscas de acordo (22/12): so a ULTIMA grava na tela. Uma busca
  // que saiu antes de o acordo nascer e voltou depois apagava o acordo novo.
  const acordosBuscaRef = React.useRef(0);
  const acordosAtualizadosEmRef = React.useRef(0);

  /** Devolve false se alguma consulta falhou (a tela fica com o que tinha). */
  const fetchAcordos = async (): Promise<boolean> => {
    const busca = ++acordosBuscaRef.current;
    const aindaVale = () => busca === acordosBuscaRef.current;
    try {
      const { data, error: fetchError } = await supabase
        .from("acordos")
        .select("*")
        .order("created_at", { ascending: false });

      if (fetchError) throw fetchError;
      const acordosMapeados = (data ?? []).map(mapAcordoRow);
      if (!aindaVale()) return true;
      setAcordos(acordosMapeados);
      const ok = await fetchAcordoAtivoOverdueMap(
        acordosMapeados.filter((a) => a.status === "ativo"),
        aindaVale,
      );
      if (ok) acordosAtualizadosEmRef.current = Date.now();
      return ok;
    } catch (err) {
      console.error("Erro ao buscar acordos:", err);
      return false;
    }
  };

  /** Ao abrir a ficha (22/12): busca os acordos se a ultima carga tem mais de
   * 1 minuto. Sem realtime, o acordo feito por outra pessoa so aparecia
   * depois do F5. */
  const atualizarAcordosSeAntigos = () => {
    if (Date.now() - acordosAtualizadosEmRef.current > 60_000)
      void fetchAcordos();
  };

  /** Acordo ATIVO do cliente, se houver -- o MAIS RECENTE (acordos vem por
   * created_at desc). Desde 17/12 (acordo por venda, migration
   * 20261217000007) o cliente pode ter mais de um: quem precisa de todos usa
   * getAcordosAtivosDoCliente. */
  // useCallback nestes getters (e em getFilteredCollections /
  // getCollectorCollections): o `value` do contexto nao e memoizado, entao
  // funcao declarada solta ganha identidade nova a CADA render do provider.
  // Quem usa em deps de useMemo/useEffect (a carteira do cobrador, a fila)
  // recalculava tudo -- e relia os contatos no servidor -- a cada mudanca
  // de qualquer estado do contexto (loading, pagamentos, agendamentos...).
  const getAcordoAtivoDoCliente = React.useCallback(
    (clientDocument: string): Acordo | undefined =>
      acordos.find(
        (a) => a.clientDocument === clientDocument && a.status === "ativo",
      ),
    [acordos],
  );
  /** Todos os acordos ATIVOS do cliente, o mais recente primeiro (17/12). */
  const getAcordosAtivosDoCliente = React.useCallback(
    (clientDocument: string): Acordo[] =>
      acordos.filter(
        (a) => a.clientDocument === clientDocument && a.status === "ativo",
      ),
    [acordos],
  );

  /** Acordo QUEBRADO mais recente do cliente, se houver — pode haver mais
   * de um historicamente (renegociar apos quebra cria um acordo novo), por
   * isso pega o mais recente por resolvedAt (quando a quebra foi marcada)
   * ou createdAt como fallback. Leitura paralela a getAcordoAtivoDoCliente,
   * nao reaproveita — statuses diferentes, nao e so trocar um filtro. */
  const getAcordoQuebradoDoCliente = React.useCallback(
    (clientDocument: string): Acordo | undefined =>
      acordos
        .filter((a) => a.clientDocument === clientDocument && a.status === "quebrado")
        .sort(
          (a, b) =>
            new Date(b.resolvedAt ?? b.createdAt).getTime() -
            new Date(a.resolvedAt ?? a.createdAt).getTime(),
        )[0],
    [acordos],
  );

  const criarAcordo = async (params: {
    clientDocument: string;
    titulos: {
      collectionId: number;
      saldoNoMomento: number;
      diasAtrasoNoMomento: number;
      multaValor: number;
      jurosValor: number;
      descontoValor: number;
    }[];
    parcelas: {
      numero: number;
      /** Valor devido (base + acrescimo de parcelamento). */
      valorParcela: number;
      /** Valor sem o acrescimo (07/12): o banco refaz a conta. */
      valorBase: number;
      /** Acrescimo do gestor (21/12/2026): valor fechado acima da divida. */
      acrescimoGestor?: number;
      dataVencimento: string;
    }[];
    multaPercentualAplicado: number;
    jurosPercentualAmAplicado: number;
    descontoPercentualAplicado: number;
    descontoBase?: "total" | "encargos" | "fechado";
    formaPagamentoParcelas: string;
    testemunha1Nome: string;
    testemunha1Cpf: string;
    testemunha2Nome: string;
    testemunha2Cpf: string;
    emNomeDe?: string | null;
  }): Promise<Acordo> => {
    const { data, error: rpcError } = await supabase
      .rpc("criar_acordo", {
        p_client_document: params.clientDocument,
        p_titulos: params.titulos.map((t) => ({
          collection_id: t.collectionId,
          saldo_no_momento: t.saldoNoMomento,
          dias_atraso_no_momento: t.diasAtrasoNoMomento,
          multa_valor: t.multaValor,
          juros_valor: t.jurosValor,
          desconto_valor: t.descontoValor,
        })),
        p_parcelas: params.parcelas.map((p) => ({
          numero: p.numero,
          valor_parcela: p.valorParcela,
          valor_base: p.valorBase,
          acrescimo_gestor: p.acrescimoGestor ?? 0,
          data_vencimento: p.dataVencimento,
        })),
        p_multa_percentual_aplicado: params.multaPercentualAplicado,
        p_juros_percentual_am_aplicado: params.jurosPercentualAmAplicado,
        p_desconto_percentual_aplicado: params.descontoPercentualAplicado,
        p_forma_pagamento_parcelas: params.formaPagamentoParcelas,
        p_testemunha1_nome: params.testemunha1Nome,
        p_testemunha1_cpf: params.testemunha1Cpf,
        p_testemunha2_nome: params.testemunha2Nome,
        p_testemunha2_cpf: params.testemunha2Cpf,
        // Gestor fazendo pelo cobrador (migration 20261110000004).
        p_em_nome_de: params.emNomeDe ?? undefined,
        // Desconto so em multa e juros -- todos os perfis desde 07/12
        // (migration 20261207000005 recusa 'total' em acordo novo).
        p_desconto_base: params.descontoBase ?? "encargos",
      })
      .single();

    if (rpcError) {
      console.error("Erro ao criar acordo:", rpcError);
      throw rpcError;
    }

    const acordo = mapAcordoRow(data);
    // Descarta busca que saiu antes de o acordo existir.
    acordosBuscaRef.current++;
    setAcordos((prev) => [acordo, ...prev]);
    // situacao do cliente mudou para "Em acordo" no banco (trigger) —
    // refletir no estado local sem esperar um refetch de collections.
    applyLocalStatus(
      params.titulos.map((t) => t.collectionId),
      "Em acordo",
    );

    // Fechar o acordo E um contato real com o cliente (visita, ligacao etc.),
    // mas sem isto nao sobra rastro em collection_attempts: o cliente
    // reaparecia em "Sem contato ha 7+ dias" como se tivesse sido ignorado.
    // Mesma convencao do LogContactModal (uma linha por titulo), recortada
    // aos titulos DESTE acordo em vez de todo titulo aberto do cliente.
    const ordenadas = [...params.parcelas].sort((a, b) =>
      a.dataVencimento.localeCompare(b.dataVencimento),
    );
    const primeiraParcela = ordenadas[0];
    // Retorno ("Acompanhar parcela do acordo") = 1a parcela DEPOIS da
    // entrada. A entrada (numero 1) ja sai paga da criacao -- o AcordoModal
    // so cria o acordo com o Pix dela confirmado. Antes o retorno era a
    // propria entrada (vence hoje) e o cliente caia em "Marcados para hoje"
    // logo depois de fechar o acordo (2026-11-12). Acordo so de entrada: sem
    // retorno.
    const proximaParcela = ordenadas.find((p) => p.numero !== 1);
    const notesAcordo =
      `Acordo criado: ${params.parcelas.length}x — 1ª parcela em ` +
      `${primeiraParcela ? primeiraParcela.dataVencimento.split("-").reverse().join("/") : "-"}` +
      ` — valor negociado ${formatCurrency(
        params.parcelas.reduce((sum, p) => sum + p.valorParcela, 0),
      )}`;
    const { error: attemptError } = await supabase
      .from("collection_attempts")
      .insert(
        params.titulos.map((t) => ({
          collection_id: t.collectionId.toString(),
          date: todayLocalStr(),
          type: "visit" as const,
          result: "agreement" as const,
          notes: notesAcordo,
          next_action: "Acompanhar parcela do acordo",
          next_action_date: proximaParcela?.dataVencimento ?? null,
          collector_id: user?.id ?? null,
        })),
      );
    if (attemptError) {
      // Nao interrompe o fluxo: o acordo em si ja foi criado com sucesso.
      console.error(
        "Erro ao registrar contato automatico do acordo:",
        attemptError,
      );
    }

    // Confere com o banco antes de devolver (22/12): alem da lista, o saldo
    // do cliente passa a seguir as parcelas do acordo. Uma nova tentativa se
    // a rede falhar; o acordo ja esta na lista de qualquer jeito.
    if (!(await fetchAcordos())) {
      await new Promise((r) => setTimeout(r, 1500));
      await fetchAcordos();
    }

    return acordo;
  };

  const fetchAcordoDetalhe = async (
    acordoId: string,
  ): Promise<{
    acordo: Acordo;
    titulos: AcordoTitulo[];
    parcelas: AcordoParcela[];
    pagamentos: AcordoPagamento[];
    noTitulo: AcordoParcelaNoTitulo[];
    noTituloFalhou: boolean;
  }> => {
    const [acordoRes, titulosRes, parcelasRes, pagamentosRes, noTituloRes] =
      await Promise.all([
        supabase.from("acordos").select("*").eq("id", acordoId).single(),
        supabase
          .from("acordo_titulos")
          .select("*")
          .eq("acordo_id", acordoId),
        supabase
          .from("acordo_parcelas")
          .select("*")
          .eq("acordo_id", acordoId)
          .order("numero"),
        supabase
          .from("acordo_pagamentos")
          .select("*, acordo_parcelas!inner(acordo_id)")
          .eq("acordo_parcelas.acordo_id", acordoId),
        // Parcela paga no titulo do Ciclone conta como paga no acordo
        // (migration 20261216000001). Acordo sem lancamento: lista vazia.
        supabase.rpc("acordo_parcelas_erp", { p_acordo_id: acordoId }),
      ]);

    if (acordoRes.error) throw acordoRes.error;
    if (titulosRes.error) throw titulosRes.error;
    if (parcelasRes.error) throw parcelasRes.error;
    if (pagamentosRes.error) throw pagamentosRes.error;
    // Falha na conferencia do titulo NAO derruba o detalhe (o AcordoModal
    // usa esta carga para registrar a entrada logo apos criar o acordo):
    // volta noTituloFalhou e a tela avisa. Pagar de novo pelo acordo segue
    // barrado no banco (registrar_pagamento_acordo).
    if (noTituloRes.error)
      console.error("Erro ao conferir parcelas no título do Ciclone:", noTituloRes.error);

    const titulosRows = (titulosRes.data ?? []) as AcordoTituloRow[];

    // acordo_titulos so guarda saldo_no_momento (fato historico); venda/titulo
    // de origem vem de BANCO_DADOS por leitura, pra tela de detalhe poder
    // mostrar QUAIS titulos/vendas foram consolidados, nao so a contagem.
    interface TituloOrigemInfo {
      id_parcela: number;
      venda_n: number | null;
      numero_titulo: number | null;
      descricao: string | null;
      data_vencimento: string | null;
      nome_da_loja: string | null;
    }
    const collectionIds = titulosRows.map((row) => row.collection_id);
    const titulosInfoRes = collectionIds.length
      ? await supabase
          .from("BANCO_DADOS")
          .select(
            "id_parcela, venda_n, numero_titulo, descricao, data_vencimento, nome_da_loja",
          )
          .in("id_parcela", collectionIds)
      : { data: [] as TituloOrigemInfo[], error: null };
    if (titulosInfoRes.error) throw titulosInfoRes.error;
    const infoByCollectionId = new Map(
      ((titulosInfoRes.data ?? []) as TituloOrigemInfo[]).map((row) => [
        row.id_parcela,
        row,
      ]),
    );

    return {
      acordo: mapAcordoRow(acordoRes.data),
      titulos: titulosRows.map((row) => {
        const info = infoByCollectionId.get(row.collection_id);
        return {
          id: row.id,
          acordoId: row.acordo_id,
          collectionId: row.collection_id,
          saldoNoMomento: Number(row.saldo_no_momento),
          diasAtrasoNoMomento: row.dias_atraso_no_momento,
          multaValor: Number(row.multa_valor),
          jurosValor: Number(row.juros_valor),
          descontoValor: Number(row.desconto_valor),
          createdAt: row.created_at,
          saleNumber: info ? resolveSaleKey(info) : undefined,
          // 17/12: "Venda 1150" / "Título N" (antes a descricao, igual
          // para todas as vendas da SSOtica: "Venda Crediario").
          saleLabel: info
            ? rotuloDaVenda(resolveSaleKey(info), [info])
            : undefined,
          vencimentoOriginal: info?.data_vencimento ?? null,
          nomeDaLoja: info?.nome_da_loja ?? null,
        };
      }),
      parcelas: ((parcelasRes.data ?? []) as AcordoParcelaRow[]).map(
        (row) => ({
          id: row.id,
          acordoId: row.acordo_id,
          numero: row.numero,
          valorParcela: Number(row.valor_parcela),
          valorBase: Number(row.valor_base ?? row.valor_parcela),
          acrescimoMulta: Number(row.acrescimo_multa ?? 0),
          acrescimoJuros: Number(row.acrescimo_juros ?? 0),
          acrescimoGestor: Number(row.acrescimo_gestor ?? 0),
          dataVencimento: row.data_vencimento,
          createdAt: row.created_at,
        }),
      ),
      pagamentos: ((pagamentosRes.data ?? []) as AcordoPagamentoRow[]).map(
        (row) => ({
          id: row.id,
          acordoParcelaId: row.acordo_parcela_id,
          valorPago: Number(row.valor_pago),
          dataPagamento: row.data_pagamento,
          collectorId: row.collector_id,
          notes: row.notes,
          estornoDe: row.estorno_de,
          motivo: row.motivo,
          registradoPorId: row.registrado_por_id,
          createdAt: row.created_at,
        }),
      ),
      noTituloFalhou: Boolean(noTituloRes.error),
      noTitulo: (noTituloRes.error ? [] : (noTituloRes.data ?? [])).map((row) => ({
        acordoParcelaId: row.acordo_parcela_id,
        numeroTitulo: row.numero_titulo_erp,
        quitada: Boolean(row.quitada_titulo),
        recebido: Number(row.recebido_titulo ?? 0),
        dataRecebimento: row.data_recebimento_titulo ?? null,
      })),
    };
  };

  // Parcelas do titulo gerado pelo proprio acordo no Ciclone (16/12): na
  // Ficha elas sao o acordo, nao divida renegociada por ele.
  const fetchParcelasTituloDoAcordo = async (
    acordoId: string,
  ): Promise<number[]> => {
    const { data, error: rpcError } = await supabase.rpc(
      "acordo_parcelas_erp",
      { p_acordo_id: acordoId },
    );
    if (rpcError) throw rpcError;
    return (data ?? []).map((r) => Number(r.id_parcela_erp));
  };

  // Conferencia so-leitura do acordo contra o lancamento no ERP Ciclone
  // (RPC acordo_lancamento_ciclone, migration 20261106000002) ou na SSOtica
  // (acordo_lancamento_ssotica, migration 20261112000003) -- mesmo formato.
  const fetchAcordoLancamentoCiclone = async (
    acordoId: string,
    sistema: SistemaLancamentoAcordo = "ciclone",
  ): Promise<AcordoLancamentoCiclone> => {
    const { data, error: rpcError } = await supabase.rpc(
      sistema === "ssotica"
        ? "acordo_lancamento_ssotica"
        : "acordo_lancamento_ciclone",
      { p_acordo_id: acordoId },
    );
    if (rpcError) throw rpcError;
    interface ParcelaRow {
      ordem: number;
      numero_app: number | null;
      valor_app: number | null;
      vencimento_app: string | null;
      valor_erp: number | null;
      vencimento_erp: string | null;
      recebido_erp: number | null;
      bate: boolean;
    }
    const raw = (data ?? {}) as {
      status?: AcordoLancamentoCicloneStatus;
      novo_documento?: string;
      data_baixa?: string;
      divergencias?: string[];
      parcelas?: ParcelaRow[];
    };
    const num = (v: number | null | undefined) =>
      v === null || v === undefined ? null : Number(v);
    return {
      status: raw.status ?? "nao_lancado",
      novoDocumento: raw.novo_documento,
      dataBaixa: raw.data_baixa,
      divergencias: raw.divergencias ?? [],
      parcelas: (raw.parcelas ?? []).map((p) => ({
        ordem: p.ordem,
        numeroApp: p.numero_app,
        valorApp: num(p.valor_app),
        vencimentoApp: p.vencimento_app,
        valorErp: num(p.valor_erp),
        vencimentoErp: p.vencimento_erp,
        recebidoErp: num(p.recebido_erp),
        bate: Boolean(p.bate),
      })),
    };
  };

  const marcarAcordoEnviadoFinanceiro = async (acordoId: string) => {
    const { error } = await supabase.rpc("marcar_acordo_enviado_financeiro", {
      p_acordo_id: acordoId,
    });
    if (error) throw error;
  };

  const registrarPagamentoAcordo = async (params: {
    acordoParcelaId: string;
    valorPago: number;
    dataPagamento: string;
    notes?: string;
    creditoPara?: string | null;
  }): Promise<AcordoPagamento> => {
    const { data, error: rpcError } = await supabase
      .rpc("registrar_pagamento_acordo", {
        p_acordo_parcela_id: params.acordoParcelaId,
        p_valor_pago: params.valorPago,
        p_data_pagamento: params.dataPagamento,
        p_notes: params.notes,
        p_credito_para: params.creditoPara ?? undefined,
      })
      .single();

    if (rpcError) {
      console.error("Erro ao registrar pagamento de acordo:", rpcError);
      throw rpcError;
    }

    // O acordo pode ter virado "cumprido" dentro da RPC — refetch da lista
    // leve pra refletir o status novo (sem refazer o fetch pesado geral).
    await fetchAcordos();

    const row = data as AcordoPagamentoRow;
    return {
      id: row.id,
      acordoParcelaId: row.acordo_parcela_id,
      valorPago: Number(row.valor_pago),
      dataPagamento: row.data_pagamento,
      collectorId: row.collector_id,
      notes: row.notes,
      estornoDe: row.estorno_de,
      motivo: row.motivo,
      registradoPorId: row.registrado_por_id,
      createdAt: row.created_at,
    };
  };

  // Item 129: gestor troca para quem conta um pagamento de acordo (migration
  // 20261209000001). Os números das telas leem collector_id direto.
  const corrigirCreditoPagamentoAcordo = async (params: {
    acordoPagamentoId: string;
    creditoPara: string;
    motivo: string;
  }) => {
    const { error: rpcError } = await supabase.rpc(
      "corrigir_credito_pagamento_acordo",
      {
        p_acordo_pagamento_id: params.acordoPagamentoId,
        p_credito_para: params.creditoPara,
        p_motivo: params.motivo,
      },
    );
    if (rpcError) {
      console.error("Erro ao trocar o crédito do pagamento de acordo:", rpcError);
      throw rpcError;
    }
  };

  const cancelarAcordo = async (
    acordoId: string,
    motivo: string,
    destinoPagamentos?: "estornar" | "manter",
  ) => {
    const { error: rpcError } = await supabase.rpc("cancelar_acordo", {
      p_acordo_id: acordoId,
      p_motivo: motivo,
      p_destino_pagamentos: destinoPagamentos,
    });

    if (rpcError) {
      console.error("Erro ao cancelar acordo:", rpcError);
      throw rpcError;
    }

    await fetchAcordos();
  };

  type AcordoConfiguracaoPadraoRow =
    Database["public"]["Tables"]["acordo_configuracao_padrao"]["Row"];

  const mapAcordoConfiguracaoPadraoRow = (
    row: AcordoConfiguracaoPadraoRow,
  ): AcordoConfiguracaoPadrao => ({
    id: row.id,
    multaPercentual: Number(row.multa_percentual),
    jurosPercentualAm: Number(row.juros_percentual_am),
    descontoPadraoPercentual: Number(row.desconto_padrao_percentual),
    descontoMaximoPercentual: Number(row.desconto_maximo_percentual),
    diasEntreParcelas: row.dias_entre_parcelas,
    empresaNome: row.empresa_nome,
    empresaCnpj: row.empresa_cnpj,
    empresaEndereco: row.empresa_endereco,
    empresaChavePix: row.empresa_chave_pix,
    whatsappFinanceiro: row.whatsapp_financeiro ?? null,
    acrescimoAPartirParcela: row.acrescimo_a_partir_parcela ?? 7,
    acrescimoMultaPercentual: Number(row.acrescimo_multa_percentual ?? 0),
    acrescimoJurosPercentualAm: Number(row.acrescimo_juros_percentual_am ?? 0),
    maxParcelas: row.max_parcelas ?? 24,
    vigenteDesde: row.vigente_desde,
    vigenteAte: row.vigente_ate,
    createdBy: row.created_by,
    createdAt: row.created_at,
  });

  const fetchAcordoConfiguracaoPadrao = async () => {
    try {
      const { data, error: fetchError } = await supabase
        .from("acordo_configuracao_padrao")
        .select("*")
        .is("vigente_ate", null)
        .maybeSingle();

      if (fetchError) throw fetchError;
      setAcordoConfiguracaoPadrao(
        data ? mapAcordoConfiguracaoPadraoRow(data) : null,
      );
    } catch (err) {
      console.error("Erro ao buscar configuração padrão de acordo:", err);
    }
  };

  const definirConfiguracaoPadraoAcordo = async (params: {
    multaPercentual: number;
    jurosPercentualAm: number;
    descontoPadraoPercentual: number;
    descontoMaximoPercentual: number;
    diasEntreParcelas: number;
    empresaNome: string;
    empresaCnpj: string;
    empresaEndereco: string;
    empresaChavePix: string;
    whatsappFinanceiro?: string;
    acrescimoAPartirParcela: number;
    acrescimoMultaPercentual: number;
    acrescimoJurosPercentualAm: number;
    maxParcelas: number;
  }): Promise<AcordoConfiguracaoPadrao> => {
    const { data, error: rpcError } = await supabase
      .rpc("definir_configuracao_padrao_acordo", {
        p_multa_percentual: params.multaPercentual,
        p_juros_percentual_am: params.jurosPercentualAm,
        p_desconto_padrao_percentual: params.descontoPadraoPercentual,
        p_desconto_maximo_percentual: params.descontoMaximoPercentual,
        p_dias_entre_parcelas: params.diasEntreParcelas,
        p_empresa_nome: params.empresaNome,
        p_empresa_cnpj: params.empresaCnpj,
        p_empresa_endereco: params.empresaEndereco,
        p_empresa_chave_pix: params.empresaChavePix,
        p_whatsapp_financeiro: params.whatsappFinanceiro ?? "",
        p_acrescimo_a_partir_parcela: params.acrescimoAPartirParcela,
        p_acrescimo_multa_percentual: params.acrescimoMultaPercentual,
        p_acrescimo_juros_percentual_am: params.acrescimoJurosPercentualAm,
        p_max_parcelas: params.maxParcelas,
      })
      .single();

    if (rpcError) {
      console.error("Erro ao definir configuração padrão de acordo:", rpcError);
      throw rpcError;
    }

    const nova = mapAcordoConfiguracaoPadraoRow(data);
    setAcordoConfiguracaoPadrao(nova);
    return nova;
  };

  // Credor do acordo por marca/loja (item 91, migrations 20261124000008/9).
  const LOGOS_BUCKET = "logos-lojas";

  const urlLogo = (path: string | null) =>
    path ? supabase.storage.from(LOGOS_BUCKET).getPublicUrl(path).data.publicUrl : null;

  type CredorLojaRow = Database["public"]["Tables"]["acordo_credor_loja"]["Row"];
  type CredorMarcaRow = Database["public"]["Tables"]["marca_credor"]["Row"];

  const mapCredorLojaRow = (row: CredorLojaRow): CredorLoja => ({
    id: row.id,
    nomeDaLoja: row.nome_da_loja,
    empresaNome: row.empresa_nome,
    empresaCnpj: row.empresa_cnpj,
    empresaEndereco: row.empresa_endereco,
    empresaChavePix: row.empresa_chave_pix,
    logoPath: row.logo_path,
    logoUrl: urlLogo(row.logo_path),
    vigenteAte: row.vigente_ate,
    createdAt: row.created_at,
  });

  const mapCredorMarcaRow = (row: CredorMarcaRow): CredorMarca => ({
    id: row.id,
    marcaId: row.marca_id,
    empresaNome: row.empresa_nome,
    empresaCnpj: row.empresa_cnpj,
    empresaEndereco: row.empresa_endereco,
    empresaChavePix: row.empresa_chave_pix,
    logoPath: row.logo_path,
    logoUrl: urlLogo(row.logo_path),
    vigenteAte: row.vigente_ate,
    createdAt: row.created_at,
  });

  const fetchCadastroCredor = async () => {
    try {
      // Tabelas pequenas (poucas linhas por marca/loja): carrega o historico
      // todo para o Termo antigo achar o registro vigente na data do acordo.
      const [marcasRes, credMarcaRes, credLojaRes, lojaMarcaRes] =
        await Promise.all([
          supabase
            .from("marcas")
            .select("id, nome")
            .is("excluida_em", null)
            .order("nome")
            .order("id"),
          supabase
            .from("marca_credor")
            .select("*")
            .order("created_at")
            .order("id"),
          supabase
            .from("acordo_credor_loja")
            .select("*")
            .order("created_at")
            .order("id"),
          supabase
            .from("loja_marca")
            .select("nome_da_loja, marca_id")
            .order("nome_da_loja"),
        ]);
      for (const r of [marcasRes, credMarcaRes, credLojaRes, lojaMarcaRes]) {
        if (r.error) throw r.error;
      }
      setMarcas((marcasRes.data ?? []) as Marca[]);
      setCredoresMarca((credMarcaRes.data ?? []).map(mapCredorMarcaRow));
      setCredoresLoja((credLojaRes.data ?? []).map(mapCredorLojaRow));
      setLojaMarca(
        new Map(
          (lojaMarcaRes.data ?? []).map((r) => [r.nome_da_loja, r.marca_id]),
        ),
      );
    } catch (err) {
      // Sem as migrations aplicadas, tudo segue no padrao.
      console.error("Erro ao buscar marcas/lojas do acordo:", err);
    }
  };

  const cadastroCredor = useMemo<CadastroCredor>(
    () => ({
      padrao: acordoConfiguracaoPadrao,
      marcas,
      credoresMarca,
      credoresLoja,
      lojaMarca,
    }),
    [acordoConfiguracaoPadrao, marcas, credoresMarca, credoresLoja, lojaMarca],
  );

  const criarMarca = async (nome: string): Promise<Marca> => {
    const { data, error: rpcError } = await supabase.rpc("criar_marca", {
      p_nome: nome,
    });
    if (rpcError) {
      console.error("Erro ao criar marca:", rpcError);
      throw rpcError;
    }
    await fetchCadastroCredor();
    const nova = data as { id: string; nome: string };
    return { id: nova.id, nome: nova.nome };
  };

  const definirCredorMarca = async (params: {
    marcaId: string;
    empresaNome: string;
    empresaCnpj: string;
    empresaEndereco: string;
    empresaChavePix: string;
    logoPath: string;
  }): Promise<void> => {
    const { error: rpcError } = await supabase.rpc("definir_credor_marca", {
      p_marca_id: params.marcaId,
      p_empresa_nome: params.empresaNome,
      p_empresa_cnpj: params.empresaCnpj,
      p_empresa_endereco: params.empresaEndereco,
      p_empresa_chave_pix: params.empresaChavePix,
      p_logo_path: params.logoPath,
    });
    if (rpcError) {
      console.error("Erro ao salvar dados da marca:", rpcError);
      throw rpcError;
    }
    await fetchCadastroCredor();
  };

  const excluirMarca = async (marcaId: string): Promise<void> => {
    const { error: rpcError } = await supabase.rpc("excluir_marca", {
      p_marca_id: marcaId,
    });
    if (rpcError) {
      console.error("Erro ao apagar marca:", rpcError);
      throw rpcError;
    }
    await fetchCadastroCredor();
  };

  const definirMarcaDaLoja = async (
    nomeDaLoja: string,
    marcaId: string | null,
  ): Promise<void> => {
    const { error: rpcError } = await supabase.rpc("definir_marca_da_loja", {
      p_nome_da_loja: nomeDaLoja,
      p_marca_id: marcaId,
    });
    if (rpcError) {
      console.error("Erro ao definir a marca da loja:", rpcError);
      throw rpcError;
    }
    await fetchCadastroCredor();
  };

  const definirCredorAcordoLoja = async (params: {
    nomeDaLoja: string;
    empresaNome: string;
    empresaCnpj: string;
    empresaEndereco: string;
    empresaChavePix: string;
    logoPath: string;
  }): Promise<void> => {
    const { error: rpcError } = await supabase.rpc("definir_credor_acordo_loja", {
      p_nome_da_loja: params.nomeDaLoja,
      p_empresa_nome: params.empresaNome,
      p_empresa_cnpj: params.empresaCnpj,
      p_empresa_endereco: params.empresaEndereco,
      p_empresa_chave_pix: params.empresaChavePix,
      p_logo_path: params.logoPath,
    });
    if (rpcError) {
      console.error("Erro ao salvar a exceção da loja:", rpcError);
      throw rpcError;
    }
    await fetchCadastroCredor();
  };

  const enviarLogo = async (pasta: string, arquivo: File): Promise<string> => {
    const ext = arquivo.type === "image/png" ? "png" : "jpg";
    const slug =
      pasta
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^A-Za-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .toLowerCase() || "logo";
    // Nome unico: o arquivo antigo nunca e sobrescrito (Termo antigo segue
    // com o logo da epoca).
    const caminho = `${slug}/${Date.now()}.${ext}`;
    const { error: upError } = await supabase.storage
      .from(LOGOS_BUCKET)
      .upload(caminho, arquivo, { contentType: arquivo.type, upsert: false });
    if (upError) {
      console.error("Erro ao enviar logo:", upError);
      throw upError;
    }
    return caminho;
  };

  const addUser = async (
    user: Pick<User, "name" | "login" | "type">,
    senha: string,
  ) => {
    try {
      // Cria o perfil e a conta de login (Supabase Auth) numa transação só,
      // no servidor — só gestor (migration 20261110000001).
      const { error: supabaseError } = await supabase.rpc(
        "criar_usuario_com_login",
        {
          p_name: user.name,
          p_login: user.login,
          p_type: user.type,
          p_senha: senha,
        },
      );

      if (supabaseError) {
        // A mensagem vem da função (validação em português).
        throw new Error(supabaseError.message);
      }

      invalidateUsers(); // Invalidate cache before fetching
      await fetchUsers(false); // Force fresh fetch
    } catch (err) {
      console.error("Erro ao adicionar usuário:", err);
      const message =
        err instanceof Error ? err.message : "Erro ao adicionar usuário";
      setError(message);
      throw err;
    }
  };

  const redefinirSenhaUsuario = async (userId: string, senha: string) => {
    // Só troca o hash da senha no Auth (migration 20261110000002). Sem
    // setError global: o erro aparece no próprio modal.
    const { error: rpcError } = await supabase.rpc("redefinir_senha_usuario", {
      p_user_id: userId,
      p_senha: senha,
    });
    if (rpcError) {
      console.error("Erro ao redefinir senha:", rpcError);
      throw new Error(rpcError.message);
    }
  };

  const updateUser = async (id: string, updates: Partial<User>) => {
    try {
      const dbUpdates: any = {};
      if (updates.name !== undefined) dbUpdates.name = updates.name;
      if (updates.login !== undefined) dbUpdates.login = updates.login;
      if (updates.type !== undefined) dbUpdates.type = updates.type;
      if (updates.active !== undefined) dbUpdates.active = updates.active;
      if (updates.diasQuitadoNaCarteira !== undefined)
        dbUpdates.dias_quitado_na_carteira = updates.diasQuitadoNaCarteira;

      const { error: supabaseError } = await supabase
        .from("users")
        .update(dbUpdates)
        .eq("id", id);

      if (supabaseError) {
        throw supabaseError;
      }

      invalidateUsers(); // Invalidate cache before fetching
      await fetchUsers(false); // Force fresh fetch
    } catch (err) {
      console.error("Erro ao atualizar usuário:", err);
      const message =
        err instanceof Error ? err.message : "Erro ao atualizar usuário";
      setError(message);
      throw err;
    }
  };

  const deleteUser = async (id: string) => {
    try {
      const { error: supabaseError } = await supabase
        .from("users")
        .delete()
        .eq("id", id);

      if (supabaseError) {
        throw supabaseError;
      }

      invalidateUsers(); // Invalidate cache before fetching
      await fetchUsers(false); // Force fresh fetch
    } catch (err) {
      console.error("Erro ao deletar usuário:", err);
      const message =
        err instanceof Error ? err.message : "Erro ao deletar usuário";
      setError(message);
      throw err;
    }
  };

  // Venda cancelada no ERP: as parcelas ficam como 'Cancelado' (saem da
  // cobranca ativa) e o cancelamento e registrado com motivo. Nada e apagado:
  // antes, "excluir" dava DELETE em parcelas, pagamentos (merito do cobrador)
  // e visitas. Ver migration 20261006000002.
  const cancelarVendas: CollectionContextType["cancelarVendas"] = async (
    clientDocument,
    saleNumbers,
    motivo,
  ) => {
    if (!isOnline) {
      throw new Error("Não é possível cancelar vendas offline.");
    }
    if (!user?.id) {
      throw new Error("Usuário não autenticado.");
    }
    if (saleNumbers.length === 0) return;
    setGlobalLoading(true, `Cancelando ${saleNumbers.length} venda(s)...`);
    try {
      const { error } = await supabase.rpc("cancelar_vendas", {
        p_documento: clientDocument,
        p_motivo: motivo,
        p_usuario_id: user.id,
        p_chaves: saleNumbers,
      });
      if (error) throw new Error(`Erro ao cancelar vendas: ${error.message}`);
      await refreshData();
    } catch (err) {
      console.error("Erro ao cancelar vendas:", err);
      setError(err instanceof Error ? err.message : "Erro ao cancelar vendas");
      throw err;
    } finally {
      setGlobalLoading(false);
    }
  };

  // Cancela todas as vendas ativas dos clientes (todos cancelados no ERP).
  const cancelarClientes: CollectionContextType["cancelarClientes"] = async (
    clientDocuments,
    motivo,
  ) => {
    if (!isOnline) {
      throw new Error("Não é possível cancelar clientes offline.");
    }
    if (!user?.id) {
      throw new Error("Usuário não autenticado.");
    }
    if (clientDocuments.length === 0) return { pulados: [] };
    setGlobalLoading(
      true,
      `Cancelando as vendas de ${clientDocuments.length} cliente(s)...`,
    );
    try {
      const { data, error } = await supabase.rpc("cancelar_clientes", {
        p_documentos: clientDocuments,
        p_motivo: motivo,
        p_usuario_id: user.id,
      });
      if (error) throw new Error(`Erro ao cancelar clientes: ${error.message}`);
      await refreshData();
      // Item 89: cliente com acordo ativo e pulado pelo banco.
      const pulados = (data as { pulados?: string[] } | null)?.pulados ?? [];
      return { pulados };
    } catch (err) {
      console.error("Erro ao cancelar clientes:", err);
      setError(
        err instanceof Error ? err.message : "Erro ao cancelar clientes",
      );
      throw err;
    } finally {
      setGlobalLoading(false);
    }
  };

  const fetchMonthlyGoals = async (useCache = true) => {
    try {
      const cacheKey = "monthly_goals";
      if (useCache) {
        const cachedData = dataCache.get<MonthlyGoal[]>(cacheKey);
        if (cachedData) {
          setMonthlyGoals(cachedData);
          return;
        }
      }

      // Paginar para evitar o limite de ~1000 linhas por requisicao.
      let data: any[] = [];
      {
        const pageSize = 1000;
        let from = 0;
        let hasMore = true;
        while (hasMore) {
          const { data: pageData, error } = await supabase
            .from("monthly_goals")
            .select("*")
            .order("id", { ascending: true })
            .range(from, from + pageSize - 1);

          if (error) {
            throw error;
          }

          if (pageData && pageData.length > 0) {
            data = data.concat(pageData);
            if (pageData.length < pageSize) hasMore = false;
            else from += pageSize;
          } else {
            hasMore = false;
          }
        }
      }

      setMonthlyGoals(data || []);
      dataCache.set(cacheKey, data || []);
    } catch (err) {
      console.error("Erro ao carregar metas mensais:", err);
      setError(
        err instanceof Error ? err.message : "Erro ao carregar metas mensais",
      );
    }
  };

  const setMonthlyGoal = async (
    goal: Omit<MonthlyGoal, "id" | "created_at" | "updated_at">,
  ) => {
    try {
      const { data, error } = await supabase
        .from("monthly_goals")
        .upsert(
          {
            user_id: goal.user_id,
            month: goal.month,
            visits_goal: goal.visits_goal,
            payments_goal: goal.payments_goal,
          },
          { onConflict: "user_id,month" },
        )
        .select();

      if (error) {
        throw error;
      }

      // Refresh local state
      await fetchMonthlyGoals(false);

      return data;
    } catch (err) {
      console.error("Erro ao salvar meta mensal:", err);
      setError(
        err instanceof Error ? err.message : "Erro ao salvar meta mensal",
      );
      throw err;
    }
  };

  // Item 72: meta de atendimentos + faixas de comissao do mes numa chamada
  // so (RPC definir_metas_mes; tambem grava monthly_goals.payments_goal = meta
  // da 1a faixa). Erro sobe para o modal mostrar -- nao vai para setError.
  const salvarMetasDoMes = async (
    userId: string,
    month: string,
    visitsGoal: number,
    forma: "percentual" | "fixo",
    faixas: { metaValor: number; valor: number }[],
  ) => {
    const { error } = await supabase.rpc("definir_metas_mes", {
      p_user_id: userId,
      p_month: month,
      p_visits_goal: visitsGoal,
      p_forma: forma,
      p_faixas: faixas.map((f) => ({
        meta_valor: f.metaValor,
        valor: f.valor,
      })),
    });
    if (error) throw new Error(error.message);
    await fetchMonthlyGoals(false);
  };

  const getFilteredCollections = React.useCallback((
    filters: FilterOptions,
    userType: UserType,
    collectorId?: string,
  ): Collection[] => {
    // O filtro "Cancelado" e o unico que enxerga os titulos cancelados (que
    // ficam fora da cobranca ativa). So entram aqui clientes 100% cancelados:
    // se o cliente ainda tem algum titulo ativo, ele aparece nas categorias
    // ativas (Pago/Parcial/Pendente), nunca em Cancelado. Assim cada cliente
    // cai em uma unica categoria e a soma fecha com o total.
    // Status de pagamento (multi-select): classifica por CLIENTE (agregado).
    // "cancelado" puxa de uma base separada (clientes 100% cancelados, fora da
    // base ativa); Em atraso/Pago/Parcial saem da base ativa: Pago e Parcial
    // somam, "Em atraso" cruza com eles (clientMatchesPaymentStatus).
    const rawStatusList = Array.isArray(filters.status)
      ? filters.status
      : filters.status
        ? [filters.status]
        : [];
    // "cancelado" precisa ser detectado ANTES de normalizar: normalizePaymentStatus
    // so conhece pago/parcial/pendente (cancelado cairia em "pendente"). Os demais
    // sao normalizados para o vocabulario canonico.
    const isCanceladoValue = (s: string) =>
      (s || "").trim().toLowerCase() === "cancelado";
    const wantCancelados = rawStatusList.some(isCanceladoValue);
    const activeWanted = rawStatusList
      .filter((s) => !isCanceladoValue(s))
      .map((s) => normalizePaymentStatus(s));

    const baseActiveClientKeys = new Set(
      collections.map(clientKey).filter(Boolean),
    );
    const canceladoCollections = wantCancelados
      ? rawCollections.filter(
          (c) =>
            isCancelado(c.status) && !baseActiveClientKeys.has(clientKey(c)),
        )
      : [];

    let activeCollections: Collection[];
    if (rawStatusList.length === 0) {
      activeCollections = collections; // sem filtro de status
    } else if (activeWanted.length === 0) {
      activeCollections = []; // somente cancelado
    } else {
      const statusGroups = new Map<string, Collection[]>();
      collections.forEach((c) => {
        const key = clientKey(c);
        if (!key) return;
        if (!statusGroups.has(key)) statusGroups.set(key, []);
        statusGroups.get(key)!.push(c);
      });
      const matchingClientKeys = new Set<string>();
      // Pago/Parcial somam; "Em atraso" cruza com eles (clientStatus, 02/12).
      statusGroups.forEach((cols, key) => {
        if (
          clientMatchesPaymentStatus(
            cols[0]?.documento || key,
            cols,
            activeWanted,
            acordoAtivoOverdueMap,
          )
        ) {
          matchingClientKeys.add(key);
        }
      });
      activeCollections = collections.filter((c) =>
        matchingClientKeys.has(clientKey(c)),
      );
    }

    let filtered: Collection[] = [
      ...activeCollections,
      ...canceladoCollections,
    ];

    // Filtrar por cobrador se o usuário for cobrador
    if (userType !== "manager" && collectorId) {
      // Obter lojas atribuídas a este cobrador
      const assignedStores: string[] = [];
      filtered = filtered.filter(
        (c) =>
          c.user_id === collectorId ||
          assignedStores.includes(c.nome_da_loja || ""),
      );

      // Carteira ativa: sem filtro de status, o cobrador ve so quem ainda deve
      // (hasOpenBalance). Quem quitou continua atribuido e aparece se ele pedir
      // explicitamente o status "Pago".
      if (rawStatusList.length === 0) {
        const byClient = new Map<string, Collection[]>();
        filtered.forEach((c) => {
          const key = clientKey(c);
          if (!byClient.has(key)) byClient.set(key, []);
          byClient.get(key)!.push(c);
        });
        const openClients = new Set(
          [...byClient]
            .filter(([, cols]) => hasOpenBalance(getClientPending(cols)))
            .map(([key]) => key),
        );
        filtered = filtered.filter((c) => openClients.has(clientKey(c)));
      }
    }

    // Helper function to parse date strings (supports multiple formats)
    const parseDate = (dateStr: string): Date | null => {
      if (!dateStr) return null;

      try {
        const cleanDateStr = dateStr.trim();

        // Match DD/MM/YYYY or DD-MM-YYYY
        const brazilMatch = cleanDateStr.match(
          /^(\d{2})[\/-](\d{2})[\/-](\d{4})$/,
        );
        if (brazilMatch) {
          const day = parseInt(brazilMatch[1], 10);
          const month = parseInt(brazilMatch[2], 10);
          const year = parseInt(brazilMatch[3], 10);
          // Create date in UTC to avoid timezone shifts
          return new Date(Date.UTC(year, month - 1, day));
        }

        // Match YYYY-MM-DD (from filter input)
        const isoMatch = cleanDateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (isoMatch) {
          const year = parseInt(isoMatch[1], 10);
          const month = parseInt(isoMatch[2], 10);
          const day = parseInt(isoMatch[3], 10);
          // Create date in UTC
          return new Date(Date.UTC(year, month - 1, day));
        }

        // Fallback for other standard formats
        const date = new Date(cleanDateStr);
        if (!isNaN(date.getTime())) {
          return new Date(
            Date.UTC(
              date.getUTCFullYear(),
              date.getUTCMonth(),
              date.getUTCDate(),
            ),
          );
        }

        return null;
      } catch {
        return null;
      }
    };

    // Apply overdueOnly filter
    if (filters.overdueOnly) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      filtered = filtered.filter((c) => {
        const dueDate = parseDate(c.data_vencimento || "");
        if (!dueDate) return false;
        dueDate.setHours(0, 0, 0, 0);

        const isOverdue = dueDate < today;
        // Desconto quita (mesma regra das notificacoes e da carteira).
        return isOverdue && hasInstallmentBalance(c);
      });
    }

    // Apply highValueOnly filter
    if (filters.highValueOnly) {
      filtered = filtered.filter((c) => (c.valor_original || 0) > 1000);
    }

    // Apply amount range filters - based on total client amount, not individual installments
    if (
      (filters.minAmount !== undefined && filters.minAmount > 0) ||
      (filters.maxAmount !== undefined && filters.maxAmount > 0)
    ) {
      // Group collections by client to calculate total pending amount
      const clientGroups = new Map<string, Collection[]>();
      filtered.forEach((c) => {
        const key = `${c.documento}-${c.cliente}`;
        if (!clientGroups.has(key)) {
          clientGroups.set(key, []);
        }
        clientGroups.get(key)!.push(c);
      });

      // Filter clients based on their total pending amount
      const targetClientKeys = new Set<string>();
      clientGroups.forEach((clientCollections, clientKey) => {
        const totalValue = clientCollections.reduce(
          (sum, c) => sum + c.valor_original,
          0,
        );
        const totalReceived = clientCollections.reduce(
          (sum, c) => sum + c.valor_recebido,
          0,
        );
        const pendingValue = Math.max(0, totalValue - totalReceived);

        let includeClient = true;

        // Check minimum amount
        if (filters.minAmount !== undefined && filters.minAmount > 0) {
          includeClient = includeClient && pendingValue >= filters.minAmount;
        }

        // Check maximum amount
        if (filters.maxAmount !== undefined && filters.maxAmount > 0) {
          includeClient = includeClient && pendingValue <= filters.maxAmount;
        }

        if (includeClient) {
          targetClientKeys.add(clientKey);
        }
      });

      // Filter collections of clients that meet the criteria
      filtered = filtered.filter((c) => {
        const key = `${c.documento}-${c.cliente}`;
        return targetClientKeys.has(key);
      });
    }

    // (O filtro de status de pagamento — incluindo multi-select e cancelado — ja
    // foi aplicado acima, na montagem da base `filtered`.)

    if (filters.dueDate) {
      // Normaliza os dois lados: filters.dueDate vem do date picker (sempre
      // YYYY-MM-DD), mas data_vencimento e text e 29% das linhas estao em
      // DD/MM/YYYY — a igualdade textual crua nunca casava com elas.
      const target = toYYYYMMDD(filters.dueDate);
      filtered = filtered.filter(
        (c) => toYYYYMMDD(c.data_vencimento) === target,
      );
    }

    if (filters.collector) {
      filtered = filtered.filter((c) => c.user_id === filters.collector);
    }

    if (filters.store) {
      filtered = filtered.filter((c) => c.nome_da_loja === filters.store);
    }

    if (filters.city && filters.city.length > 0) {
      filtered = filtered.filter((c) => cidadeCombina(c.cidade, filters.city));
    }

    if (filters.neighborhood) {
      filtered = filtered.filter((c) => c.bairro === filters.neighborhood);
    }

    // Filtro por período de data de vencimento (dateFrom/dateTo)
    if (filters.dateFrom || filters.dateTo) {
      // toYYYYMMDD vem de ../filters/dates (era duplicado inline aqui, com o
      // mesmo corpo, em duas copias).
      filtered = filtered.filter((c) => {
        // Skip items where data_vencimento is null
        if (!c.data_vencimento) return false;

        const comparableDueDate = toYYYYMMDD(c.data_vencimento);
        if (!comparableDueDate) return false;

        let matches = true;
        if (filters.dateFrom) {
          matches = matches && comparableDueDate >= filters.dateFrom;
        }
        if (filters.dateTo) {
          matches = matches && comparableDueDate <= filters.dateTo;
        }
        return matches;
      });
    }

    // Filtro por período de data de lançamento (launchDateFrom/launchDateTo)
    if (filters.launchDateFrom || filters.launchDateTo) {
      filtered = filtered.filter((c) => {
        if (!c.data_lancamento) return false;

        const comparableLaunchDate = toYYYYMMDD(c.data_lancamento);
        if (!comparableLaunchDate) return false;

        let matches = true;
        if (filters.launchDateFrom) {
          matches = matches && comparableLaunchDate >= filters.launchDateFrom;
        }
        if (filters.launchDateTo) {
          matches = matches && comparableLaunchDate <= filters.launchDateTo;
        }
        return matches;
      });
    }

    if (filters.search) {
      const searchLower = filters.search.toLowerCase();
      filtered = filtered.filter(
        (c) =>
          c.cliente?.toLowerCase().includes(searchLower) ||
          documentoCombina(c.documento, filters.search) ||
          c.apelido?.toLowerCase().includes(searchLower) ||
          c.razao_social?.toLowerCase().includes(searchLower) ||
          c.codigo_cliente_erp?.includes((filters.search ?? "").trim()) ||
          codigoClienteCombina(c.codigo_cliente, filters.search) ||
          c.nome_da_loja?.toLowerCase().includes(searchLower) ||
          c.cidade?.toLowerCase().includes(searchLower) ||
          c.numero_titulo?.toString().includes(searchLower) ||
          c.venda_n?.toString().includes(searchLower) ||
          c.id_parcela?.toString().includes(searchLower),
      );
    }

    // Acordo ativo (21/12/2026): recorta por CLIENTE. O criar_acordo marca
    // "Em acordo" nos titulos do acordo (acordo por venda: so os da venda),
    // entao o cliente com qualquer titulo assim tem acordo ativo -- e todos
    // os titulos dele ficam. Conferido no banco: os mesmos clientes.
    if (filters.acordo) {
      // Da carteira inteira, nao do ja filtrado: um filtro anterior (status,
      // vencimento) pode ter tirado justamente os titulos do acordo.
      const comAcordo = new Set(
        collections
          .filter((c) => c.situacao === SITUACAO_EM_ACORDO && c.documento)
          .map((c) => c.documento as string),
      );
      filtered = filtered.filter((c) =>
        filters.acordo === "com"
          ? !!c.documento && comAcordo.has(c.documento)
          : !c.documento || !comAcordo.has(c.documento),
      );
    }

    // Filtro por observacao da ULTIMA visita realizada do cliente. Recorta por
    // CLIENTE (o desfecho e do cliente, nao do titulo), entao todos os titulos
    // dos clientes cujo ultimo desfecho casa permanecem no resultado.
    if (filters.visitOutcome) {
      const outcomes = lastVisitOutcomeByClient(scheduledVisits);
      filtered = filtered.filter((c) =>
        c.documento
          ? outcomes.get(c.documento) === filters.visitOutcome
          : false,
      );
    }

    // Apply visitsOnly filter - show only clients with scheduled visits
    if (filters.visitsOnly && userType !== "manager" && collectorId) {
      const collectorVisits = scheduledVisits.filter(
        (visit) =>
          visit.collectorId === collectorId && visit.status === "agendada",
      );

      const clientsWithVisits = new Set(
        collectorVisits.map((visit) => visit.clientDocument),
      );

      filtered = filtered.filter(
        (c) => c.documento && clientsWithVisits.has(c.documento),
      );
    }

    return filtered;
  }, [collections, rawCollections, scheduledVisits, acordoAtivoOverdueMap]);

  // Derivacoes (grupos por cliente, estatisticas, desempenho): o resultado
  // vale so para os dados de AGORA -- o Map vive dentro do useMemo e e
  // recriado sempre que `collections`/`users` mudam. Antes ficava no
  // dataCache/statsCache por 2-10 min (as estatisticas em sessionStorage,
  // sobrevivendo ao F5), e a invalidacao usava nomes errados: um calculo
  // feito com dados incompletos continuava valendo depois da carga completa.
  const getClientGroups = useMemo(() => {
    const memo = new Map<string, ClientGroup[]>();
    return (collectorId?: string): ClientGroup[] => {
        // Sem collections carregadas ainda não dá pra saber se é "sem
        // cliente mesmo" ou "dados a caminho" — nunca ler nem gravar cache
        // aqui, senão uma chamada antecipada (antes do fetch terminar)
        // grava um resultado vazio que fica preso no localStorage até o
        // cache ser limpo na mão (ex.: só reaparece depois de um logout).
        if (collections.length === 0) return [];

        const cacheKey = `client-groups-${collectorId || "all"}`;

        const cachedData = memo.get(cacheKey);
        if (cachedData) {
          return cachedData;
        }

        let filteredCollections = collections;

        if (collectorId) {
          const profileUser = users.find((u) => u.id === collectorId);
          const profileType = profileUser?.type;
          const assignedStores: string[] = [];

          filteredCollections = collections.filter((c) => {
            const isAssigned =
              c.user_id === collectorId ||
              assignedStores.includes(c.nome_da_loja || "");

            // Non-external collectors see only clients assigned directly to them
            if (profileType !== "collector") {
              return isAssigned;
            }

            // External collectors don't see clients that moved to a later phase
            const movedToLaterPhase =
              c.situacao != null &&
              (situacoesOutsideProfile("collector") as string[]).includes(
                c.situacao,
              );

            return isAssigned && !movedToLaterPhase;
          });
        }

        const clientMap = new Map<string, ClientGroup>();
        let skippedCollectionsCount = 0;

        filteredCollections.forEach((collection) => {
          const clientId = collection.documento?.trim();
          if (!clientId) {
            skippedCollectionsCount++;
            return;
          }

          if (!clientMap.has(clientId)) {
            clientMap.set(clientId, {
              clientId,
              client: collection.cliente || "Cliente sem nome",
              document: clientId,
              apelido: collection.apelido || undefined,
              razaoSocial: razaoSocialDistinta(
                collection.razao_social,
                collection.cliente,
              ),
              codigoErp: collection.codigo_cliente_erp || undefined,
              phone: collection.telefone || undefined,
              mobile: collection.celular || undefined,
              address: collection.endereco || "",
              number: collection.numero || "",
              neighborhood: collection.bairro || "",
              city: collection.cidade || "",
              state: collection.estado || "",
              complemento: collection.complemento || undefined,
              cep: collection.cep || undefined,
              sales: [],
              totalValue: 0,
              totalReceived: 0,
              totalDiscount: 0,
              pendingValue: 0,
            });
          }

          const clientGroup = clientMap.get(clientId)!;

          const saleKey = resolveSaleKey(collection);
          let saleGroup = clientGroup.sales.find(
            (s) => s.saleNumber === saleKey,
          );
          if (!saleGroup) {
            saleGroup = {
              saleNumber: saleKey,
              titleNumber: collection.numero_titulo || 0,
              description: collection.descricao || "",
              installments: [],
              totalValue: 0,
              totalReceived: 0,
              pendingValue: 0,
              saleStatus: "pending",
              payments: [],
              clientDocument: collection.documento || "",
            };
            clientGroup.sales.push(saleGroup!);
          }

          saleGroup.installments.push(collection);
        });

        clientMap.forEach((clientGroup) => {
          const roundTo2Decimals = (num: number) =>
            Math.round((num + Number.EPSILON) * 100) / 100;

          let clientTotalDiscount = 0;

          clientGroup.sales.forEach((saleGroup) => {
            const saleTotalValue = saleGroup.installments.reduce(
              (sum, inst) => sum + (inst.valor_original || 0),
              0,
            );
            const saleTotalReceived = saleGroup.installments.reduce(
              (sum, inst) => sum + (inst.valor_recebido || 0),
              0,
            );
            const saleTotalDiscount = saleGroup.installments.reduce(
              (sum, inst) => sum + (inst.desconto || 0),
              0,
            );

            saleGroup.totalValue = roundTo2Decimals(saleTotalValue);
            saleGroup.totalReceived = roundTo2Decimals(saleTotalReceived);
            saleGroup.totalDiscount = roundTo2Decimals(saleTotalDiscount);
            saleGroup.pendingValue = roundTo2Decimals(
              saleTotalValue - saleTotalReceived - saleTotalDiscount,
            );

            const effectiveSalePaid = saleTotalReceived + saleTotalDiscount;
            saleGroup.saleStatus =
              effectiveSalePaid === 0
                ? "pending"
                : saleGroup.pendingValue <= 0.01
                  ? "fully_paid"
                  : "partially_paid";

            clientTotalDiscount += saleGroup.totalDiscount;
          });

          const clientTotalValue = clientGroup.sales.reduce(
            (sum, sale) => sum + sale.totalValue,
            0,
          );
          const clientTotalReceived = clientGroup.sales.reduce(
            (sum, sale) => sum + sale.totalReceived,
            0,
          );

          clientGroup.totalValue = roundTo2Decimals(clientTotalValue);
          clientGroup.totalReceived = roundTo2Decimals(clientTotalReceived);
          clientGroup.totalDiscount = roundTo2Decimals(clientTotalDiscount);
          clientGroup.pendingValue = roundTo2Decimals(
            clientTotalValue - clientTotalReceived - clientTotalDiscount,
          );
        });

        if (skippedCollectionsCount > 0) {
          console.warn(
            `[getClientGroups] Skipped ${skippedCollectionsCount} collection entries because they were missing a 'documento'.`,
          );
        }

        const result = Array.from(clientMap.values()).sort((a, b) =>
          a.client.localeCompare(b.client),
        );

        memo.set(cacheKey, result);

        return result;
    };
    // `users` define o perfil do cobrador filtrado (ver profileType acima).
  }, [collections, users]);

  const getDashboardStats = useMemo(() => {
    let memo: DashboardStats | null = null;
    return (): DashboardStats => {
      // Idem getClientGroups: nunca ler/gravar cache com collections ainda
      // vazio (chamada antecipada antes do fetch terminar gravaria zero em
      // sessionStorage e isso sobrevive a um F5).
      if (collections.length === 0) {
        return {
          totalPending: 0,
          totalOverdue: 0,
          totalReceived: 0,
          totalAmount: 0,
          receivedAmount: 0,
          pendingAmount: 0,
          conversionRate: 0,
          collectorsCount: users.filter((u) => isCollectorType(u.type))
            .length,
        };
      }

      if (memo) return memo;

      const totalPending = collections.filter(
        (c) => c.status?.toLowerCase() === "pendente",
      ).length;
      const totalOverdue = collections.filter((c) => {
        const isPending =
          (c.valor_original || 0) - (c.valor_recebido || 0) > 0.01;
        return isPending && calculateOverdueDays(c.data_vencimento) > 0;
      }).length;
      const totalReceived = collections.filter(
        (c) => c.status?.toLowerCase() === "recebido" || c.valor_recebido > 0,
      ).length;
      const totalAmount = collections.reduce(
        (sum, c) => sum + c.valor_original,
        0,
      );
      const receivedAmount = collections.reduce(
        (sum, c) => sum + c.valor_recebido,
        0,
      );
      const pendingAmount = totalAmount - receivedAmount;
      const conversionRate =
        collections.length > 0 ? (totalReceived / collections.length) * 100 : 0;
      const collectorsCount = users.filter((u) =>
        isCollectorType(u.type),
      ).length;

      const result = {
        totalPending,
        totalOverdue,
        totalReceived,
        totalAmount,
        receivedAmount,
        pendingAmount,
        conversionRate,
        collectorsCount,
      };

      memo = result;

      return result;
    };
  }, [collections, users]);

  const getCollectorPerformance = useMemo(() => {
    let memo: CollectorPerformance[] | null = null;
    return (): CollectorPerformance[] => {
      // Idem getClientGroups/getDashboardStats.
      if (collections.length === 0) return [];

      if (memo) return memo;

      const collectors = users.filter((u) => isCollectorType(u.type));

      const result = collectors.map((collector) => {
        const assignedStores: string[] = [];
        const collectorCollections = collections.filter(
          (c) =>
            c.user_id === collector.id ||
            assignedStores.includes(c.nome_da_loja || ""),
        );

        // Contar clientes únicos usando documento (CPF) como identificador
        const uniqueClients = new Set<string>();
        collectorCollections.forEach((collection) => {
          if (collection.documento && collection.documento.trim()) {
            uniqueClients.add(collection.documento.trim());
          }
        });
        const clientCount = uniqueClients.size;

        // Agrupar por venda (numero_titulo, fallback venda_n) + documento
        const salesMap = new Map<
          string,
          {
            totalValue: number;
            receivedValue: number;
            discountValue: number;
            status: "pendente" | "parcial" | "pago";
            installments: Collection[];
          }
        >();

        collectorCollections.forEach((collection) => {
          const saleKey = `${resolveSaleKey(collection)}-${collection.documento}`;
          if (!salesMap.has(saleKey)) {
            salesMap.set(saleKey, {
              totalValue: 0,
              receivedValue: 0,
              discountValue: 0,
              status: "pendente",
              installments: [],
            });
          }

          const sale = salesMap.get(saleKey)!;
          sale.totalValue =
            Number(sale.totalValue) + Number(collection.valor_original);
          sale.receivedValue =
            Number(sale.receivedValue) + Number(collection.valor_recebido);
          sale.discountValue =
            Number(sale.discountValue) + Number(collection.desconto || 0);
          sale.installments.push(collection);
        });

        // Determinar status das vendas. Desconto quita junto com o recebido
        // (mesma regra de getClientPaymentStatus/calculateSaleBalance) — sem
        // isso, venda quitada com desconto ficava presa em "parcial/pendente".
        salesMap.forEach((sale) => {
          const effectivePaid = sale.receivedValue + sale.discountValue;
          const pendingValue = Math.max(0, sale.totalValue - effectivePaid);
          if (effectivePaid === 0) {
            sale.status = "pendente";
          } else if (pendingValue > 0.01) {
            sale.status = "parcial";
          } else {
            sale.status = "pago";
          }
        });

        const salesArray = Array.from(salesMap.values());
        const totalAssigned = salesArray.length; // Total de vendas atribuídas
        const totalReceived = salesArray.filter(
          (s) => s.status === "pago",
        ).length; // Vendas totalmente pagas
        const totalAmount = salesArray.reduce(
          (sum, s) => sum + s.totalValue,
          0,
        );
        const receivedAmount = salesArray.reduce(
          (sum, s) => sum + s.receivedValue,
          0,
        );
        const conversionRate =
          totalAssigned > 0 ? (totalReceived / totalAssigned) * 100 : 0;

        // Calcular tempo médio (simplificado)
        const averageTime = 15; // Valor mock

        return {
          collectorId: collector.id,
          collectorName: collector.name,
          totalAssigned,
          totalReceived,
          totalAmount,
          receivedAmount,
          conversionRate,
          averageTime,
          clientCount,
        };
      });

      // Sort by conversionRate descending before caching and returning
      result.sort((a, b) => b.conversionRate - a.conversionRate);

      memo = result;

      return result;
    };
  }, [collections, users]);

  const getCollectorCollections = React.useCallback((collectorId: string): Collection[] => {
    const profileUser = users.find((u) => u.id === collectorId);
    const profileType = profileUser?.type;
    const assignedStores: string[] = [];

    return collections.filter((c) => {
      const isAssigned =
        c.user_id === collectorId ||
        assignedStores.includes(c.nome_da_loja || "");

      if (profileType !== "collector") return isAssigned;

      const movedToLaterPhase =
        c.situacao != null &&
        (situacoesOutsideProfile("collector") as string[]).includes(c.situacao);

      return isAssigned && !movedToLaterPhase;
    });
  }, [users, collections]);

  const getAvailableStores = (): string[] => {
    const stores = new Set<string>();
    collections.forEach((c) => {
      if (c.nome_da_loja) {
        stores.add(c.nome_da_loja);
      }
    });
    return Array.from(stores).sort();
  };

  const refreshData = async (showLoading = true) => {
    if (showLoading) setGlobalLoading(true, "Atualizando dados...");
    try {
      invalidateCollections(); // Ensure collections are fresh
      invalidatePayments(); // Ensure sale payments are fresh
      invalidateUsers(); // Ensure users are fresh
      invalidateVisits(); // Ensure visits are fresh
      await Promise.all([
        // So recarrega a carteira se ela ja foi pedida (ver refreshCollections).
        collectionsRequestedRef.current
          ? fetchCollections(false)
          : Promise.resolve(),
        fetchUsers(false), // Force fetch
        fetchSalePayments(false), // Force fetch
        fetchScheduledVisits(false), // Force fetch
        fetchMonthlyGoals(false), // Force fetch monthly goals
        fetchActiveAddressHistory(),
        fetchReincidenciaResets(),
        fetchAcordos(),
      ]);
    } finally {
      if (showLoading) setGlobalLoading(false);
    }
  };

  const assignCollectorToClients = async (
    collectorId: string,
    clientIdentifiers: { document?: string; clientName?: string }[],
    skipRefresh = false,
    onBatchProgress?: (completed: number, total: number) => void,
    agendamentos: AgendamentosNaAtribuicao = "travar",
  ): Promise<AtribuicaoResultado> => {
    const transferidos = new Set<string>();
    const cancelados = new Set<string>();
    const bloqueados = new Set<string>();
    try {
      console.log(
        `Iniciando atribuição de ${clientIdentifiers.length} clientes ao cobrador ${collectorId}`,
      );

      const targetUser = users.find((u) => u.id === collectorId);
      const targetType = targetUser?.type;
      // A situacao e confirmada por linha no servidor: mantem-se a atual quando
      // ela ja pertence ao perfil de destino (ver assignmentSituacaoRule).
      const situacaoRule = assignmentSituacaoRule(targetType);

      // Lotes grandes: a RPC recebe os identificadores no corpo da requisicao
      // (sem risco de URL gigante) e faz UPDATE + historico numa unica transacao
      // no servidor (atomico). Substitui o antigo fluxo client-side de
      // SELECT + UPDATE + INSERT em requisicoes separadas e nao-transacionais.
      const batchSize = 500;
      let totalParcelasAtualizadas = 0;
      const totalBatches = Math.ceil(clientIdentifiers.length / batchSize);
      let batchesCompleted = 0;

      for (let i = 0; i < clientIdentifiers.length; i += batchSize) {
        const batch = clientIdentifiers.slice(i, i + batchSize);

        const documentBatch = batch
          .filter((id) => id.document)
          .map((id) => id.document as string);
        const clientNameBatch = batch
          .filter((id) => !id.document && id.clientName)
          .map((id) => id.clientName as string);

        const { data, error } = await supabase.rpc(
          "atribuir_clientes_em_lote",
          {
            p_user_id: collectorId,
            p_documentos: documentBatch,
            p_clientes: clientNameBatch,
            p_situacao: situacaoRule.confirm,
            p_gerente_id: user?.id,
            p_manter_situacoes: [...situacaoRule.keep],
            // "travar" = comportamento antigo (cliente com agendamento em
            // aberto nao muda). Transferir/cancelar acontece no servidor, na
            // mesma transacao da troca de cobrador (02/12).
            p_agendamentos: agendamentos === "travar" ? undefined : agendamentos,
          },
        );

        if (error) {
          console.error("Erro ao atribuir clientes (RPC):", error);
          throw error;
        }

        const r = (data ?? {}) as {
          parcelas?: number;
          transferidos?: string[];
          cancelados?: string[];
          bloqueados?: string[];
        };
        r.transferidos?.forEach((d) => transferidos.add(d));
        r.cancelados?.forEach((d) => cancelados.add(d));
        r.bloqueados?.forEach((d) => bloqueados.add(d));
        totalParcelasAtualizadas += r.parcelas ?? 0;
        batchesCompleted++;
        onBatchProgress?.(batchesCompleted, totalBatches);
        console.log(
          `Lote ${batchesCompleted}/${totalBatches} concluído. Parcelas atualizadas até agora: ${totalParcelasAtualizadas}`,
        );
      }

      if (!skipRefresh) await refreshData();
      console.log(
        `✅ Atribuição concluída: ${clientIdentifiers.length} clientes (${totalParcelasAtualizadas} parcelas) atribuídos ao cobrador ${collectorId}`,
      );
      return {
        parcelas: totalParcelasAtualizadas,
        transferidos: Array.from(transferidos),
        cancelados: Array.from(cancelados),
        bloqueados: Array.from(bloqueados),
      };
    } catch (err) {
      console.error("Erro ao atribuir cobrador aos clientes:", err);
      setError(
        err instanceof Error ? err.message : "Erro ao atribuir cobrador",
      );
      throw err;
    } finally {
      setLoading(false);
      setGlobalLoading(false);
    }
  };

  const removeCollectorFromClients = async (
    clientIdentifiers: { document?: string; clientName?: string }[],
    skipRefresh = false,
    onBatchProgress?: (completed: number, total: number) => void,
    agendamentos: "cancelar" | "travar" = "travar",
  ): Promise<AtribuicaoResultado> => {
    const cancelados = new Set<string>();
    const bloqueados = new Set<string>();
    try {
      console.log(`Removendo cobrador de ${clientIdentifiers.length} clientes`);

      const batchSize = 200;
      let totalParcelasAtualizadas = 0;
      const totalBatches = Math.ceil(clientIdentifiers.length / batchSize);
      let batchesCompleted = 0;

      for (let i = 0; i < clientIdentifiers.length; i += batchSize) {
        const batch = clientIdentifiers.slice(i, i + batchSize);
        console.log(
          `Processando lote ${Math.floor(i / batchSize) + 1} de ${Math.ceil(clientIdentifiers.length / batchSize)} (${batch.length} identificadores)`,
        );

        const documentBatch = batch
          .filter((id) => id.document)
          .map((id) => id.document);
        const clientNameBatch = batch
          .filter((id) => !id.document && id.clientName)
          .map((id) => id.clientName);

        // A RPC remove numa transacao e o gatilho registra em
        // atribuicoes_historico o cobrador anterior e quem removeu. Sem esse
        // registro o Desempenho nao reconstroi a carteira de meses passados.
        const { data, error: updateError } = await supabase.rpc(
          "remover_cobrador_em_lote",
          {
            p_documentos: documentBatch as string[],
            p_clientes: clientNameBatch as string[],
            p_usuario_id: user?.id,
            // "cancelar": agendamento em aberto e cancelado no servidor, na
            // mesma transacao (02/12). "travar" = comportamento antigo.
            p_agendamentos: agendamentos === "travar" ? undefined : agendamentos,
          },
        );

        if (updateError) {
          console.error("Erro ao atualizar parcelas do lote:", updateError);
          throw updateError;
        }

        const r = (data ?? {}) as {
          parcelas?: number;
          cancelados?: string[];
          bloqueados?: string[];
        };
        r.cancelados?.forEach((d) => cancelados.add(d));
        r.bloqueados?.forEach((d) => bloqueados.add(d));
        totalParcelasAtualizadas += r.parcelas ?? 0;
        batchesCompleted++;
        onBatchProgress?.(batchesCompleted, totalBatches);
        console.log(
          `Lote processado com sucesso. Total de parcelas atualizadas até agora: ${totalParcelasAtualizadas}`,
        );
      }

      if (!skipRefresh) await refreshData();
      console.log(
        `✅ Remoção concluída: ${clientIdentifiers.length} clientes (${totalParcelasAtualizadas} parcelas) removidos do cobrador`,
      );
      return {
        parcelas: totalParcelasAtualizadas,
        transferidos: [],
        cancelados: Array.from(cancelados),
        bloqueados: Array.from(bloqueados),
      };
    } catch (err) {
      console.error("Erro ao remover cobrador dos clientes:", err);
      setError(err instanceof Error ? err.message : "Erro ao remover cobrador");
      throw err;
    } finally {
      setLoading(false);
      setGlobalLoading(false);
    }
  };

  // === PATCHES LOCAIS OTIMISTAS (sem refetch) ===
  // Aplicam no estado as MESMAS mudancas que o banco acabou de receber, para a
  // UI refletir a atribuicao sem recarregar tudo. Preserva filtros, paginacao,
  // scroll e contadores (que sao derivados de `collections`). O casamento espelha
  // a RPC: documento em docSet OU cliente em nameSet.
  const buildIdentifierSets = (
    identifiers: { document?: string; clientName?: string }[],
  ) => {
    const docSet = new Set(
      identifiers.map((i) => i.document).filter((d): d is string => !!d),
    );
    const nameSet = new Set(
      identifiers
        .filter((i) => !i.document && i.clientName)
        .map((i) => i.clientName as string),
    );
    return { docSet, nameSet };
  };

  const collectionMatchesIdentifiers = (
    c: Collection,
    docSet: Set<string>,
    nameSet: Set<string>,
  ) =>
    (!!c.documento && docSet.has(c.documento)) ||
    (!!c.cliente && nameSet.has(c.cliente));

  const applyLocalAssignment = (
    collectorId: string,
    identifiers: { document?: string; clientName?: string }[],
    resultado?: AtribuicaoResultado,
  ) => {
    // Cliente barrado no servidor (acordo ativo / agendamento travado)
    // continua com o cobrador atual: nao entra no patch otimista.
    const bloqueados = new Set(resultado?.bloqueados ?? []);
    const { docSet, nameSet } = buildIdentifierSets(
      identifiers.filter((id) => !id.document || !bloqueados.has(id.document)),
    );
    const targetType = users.find((u) => u.id === collectorId)?.type;
    // Espelha exatamente a regra que a RPC aplica no servidor, para o estado
    // otimista nao divergir do que sera persistido.
    const situacaoRule = assignmentSituacaoRule(targetType);

    setAllCollections((prev) =>
      prev.map((c) =>
        collectionMatchesIdentifiers(c, docSet, nameSet) &&
        !(c.documento && bloqueados.has(c.documento))
          ? {
              ...c,
              user_id: collectorId,
              situacao:
                resolveSituacaoOnAssign(c.situacao, situacaoRule) ?? null,
            }
          : c,
      ),
    );

    // Agendamentos: espelha o que a RPC fez (atribuir_clientes_em_lote,
    // 20261202000001) -- canal compativel transferido, o resto cancelado.
    const transferidos = new Set(resultado?.transferidos ?? []);
    const cancelados = new Set(resultado?.cancelados ?? []);
    if (transferidos.size === 0 && cancelados.size === 0) return;
    const canais = channelsForCollectorType(targetType);
    const agora = new Date().toISOString();
    setScheduledVisits((prev) =>
      prev.map((v) => {
        if (!v.clientDocument || v.status !== "agendada") return v;
        if (
          transferidos.has(v.clientDocument) &&
          canais.includes(v.channel ?? "presencial")
        ) {
          return { ...v, collectorId };
        }
        if (cancelados.has(v.clientDocument)) {
          return {
            ...v,
            status: "cancelada",
            cancellationRequestDate: agora,
            cancellationRequestReason: "Troca de cobrador",
          };
        }
        return v;
      }),
    );
  };

  const applyLocalRemoval = (
    identifiers: { document?: string; clientName?: string }[],
    resultado?: AtribuicaoResultado,
  ) => {
    // Cliente barrado no servidor continua com o cobrador.
    const bloqueados = new Set(resultado?.bloqueados ?? []);
    const { docSet, nameSet } = buildIdentifierSets(identifiers);
    setAllCollections((prev) =>
      prev.map((c) =>
        collectionMatchesIdentifiers(c, docSet, nameSet) &&
        !(c.documento && bloqueados.has(c.documento))
          ? {
              ...c,
              user_id: null,
              // Espelha o gatilho do banco (item 106): sem cobrador, situacao
              // de cobrador trabalhando vira vazio.
              situacao: situacaoAoSairDaCarteira(c.situacao),
            }
          : c,
      ),
    );
    const cancelados = new Set(resultado?.cancelados ?? []);
    if (cancelados.size === 0) return;
    const agora = new Date().toISOString();
    setScheduledVisits((prev) =>
      prev.map((v) =>
        v.clientDocument &&
        v.status === "agendada" &&
        cancelados.has(v.clientDocument)
          ? {
              ...v,
              status: "cancelada",
              cancellationRequestDate: agora,
              cancellationRequestReason: "Troca de cobrador",
            }
          : v,
      ),
    );
  };

  const applyLocalStatus = (idParcelas: number[], situacao: string | null) => {
    if (idParcelas.length === 0) return;
    const idSet = new Set(idParcelas);
    setAllCollections((prev) =>
      prev.map((c) => (idSet.has(c.id_parcela) ? { ...c, situacao } : c)),
    );
  };

  // === SALE PAYMENT FUNCTIONS ===

  const fetchSalePayments = async (useCache = true) => {
    try {
      const cacheKey = "sale-payments";

      // Try to get from cache first
      if (useCache) {
        const cachedData = dataCache.get<SalePayment[]>(cacheKey);
        if (cachedData) {
          console.log("Dados de sale payments carregados do cache");
          setSalePayments(cachedData);
          return;
        }
      }

      console.log("Buscando pagamentos de venda da tabela sale_payments...");

      // Paginar para nao ficar limitado a ~1000 linhas por requisicao do
      // Supabase (sistemas com muitos pagamentos perdiam registros).
      let payments: any[] = [];
      {
        const pageSize = 1000;
        let from = 0;
        let hasMore = true;
        while (hasMore) {
          const { data: pageData, error } = await comRetentativa(() =>
            supabase
              .from("sale_payments")
              .select("*")
              .order("payment_date", { ascending: false })
              // Desempate unico: varios pagamentos na mesma data deixavam a
              // ordem entre paginas instavel (pagamento pulado ou duplicado).
              .order("id", { ascending: true })
              .range(from, from + pageSize - 1),
          );

          if (error) {
            console.error("Erro ao buscar pagamentos:", error);
            throw error;
          }

          if (pageData && pageData.length > 0) {
            payments = payments.concat(pageData);
            if (pageData.length < pageSize) hasMore = false;
            else from += pageSize;
          } else {
            hasMore = false;
          }
        }
      }

      // Converter para o formato esperado pela aplicação
      const convertedPayments = (payments || []).map(
        (payment) =>
          ({
            id: payment.id,
            saleNumber: payment.sale_number,
            clientDocument: payment.client_document,
            paymentAmount: payment.payment_amount,
            paymentDate: payment.payment_date,
            paymentMethod: payment.payment_method,
            notes: payment.notes,
            collectorId: payment.collector_id,
            collectorName: payment.collector_name,
            createdAt: payment.created_at,
            distribution_details: payment.distribution_details || [], // Corrected casing
            discountAmount: payment.discount_amount, // Added this line
            jurosAmount: Number(payment.juros_amount) || 0,
            clientName: payment.client_name,
            estornoDe: payment.estorno_de,
            desfazEstorno: payment.desfaz_estorno,
            motivo: payment.motivo,
          }) as unknown as SalePayment,
      );

      // Estorno grava juros 0: na leitura ele passa a desfazer os juros do
      // original na proporcao estornada (filters/sales jurosDosEstornos).
      const paymentsComJuros = jurosDosEstornos(convertedPayments);

      setSalePayments(paymentsComJuros);
      pagamentosLidosEmRef.current = Date.now();

      // Cache the data
      dataCache.set(cacheKey, paymentsComJuros);

      console.log(
        `✅ ${convertedPayments.length} pagamentos carregados da tabela sale_payments`,
      );
    } catch (err) {
      console.error("Erro ao carregar pagamentos de venda:", err);
      // Mantem a lista anterior: zerar mostrava "Recuperação do mês R$ 0" e
      // pagamentos sumidos por causa de uma falha passageira.
      setError(
        "Não foi possível carregar os pagamentos (instabilidade na conexão). Atualize a página em instantes.",
      );
    }
  };

  const processSalePayment = async (
    payment: SalePaymentInput & { discountAmount?: number },
    collectorId: string,
    recarregar = true,
  ) => {
    setGlobalLoading(true, "Processando pagamento...");
    try {
      // OFFLINE LOGIC
      if (!isOnline) {
        console.log("Modo offline: Adicionando pagamento à fila");
        addToOfflineQueue({
          type: "DISTRIBUTE_PAYMENT",
          data: {
            saleNumber: payment.saleNumber,
            clientDocument: payment.clientDocument,
            paymentAmount: payment.paymentAmount || 0,
            discountAmount: payment.discountAmount || 0,
            jurosAmount: payment.jurosAmount || 0,
            paymentMethod: payment.paymentMethod,
            notes: payment.notes,
            collectorId: collectorId,
            paymentDate: payment.paymentDate ?? todayLocalStr(),
            parcelas: payment.parcelas,
          },
        });
        console.log("✅ Pagamento adicionado à fila offline");
        return; // Exit early
      }

      // ONLINE LOGIC
      console.log("Chamando RPC process_payment para venda:", payment);
      const { error } = await supabase.rpc("process_payment", {
        p_collector_id: collectorId,
        p_client_document: payment.clientDocument,
        p_payment_amount: payment.paymentAmount || 0,
        p_discount_amount: payment.discountAmount || 0,
        p_payment_method: payment.paymentMethod || "default",
        p_notes: payment.notes || "",
        p_sale_number: payment.saleNumber ?? undefined,
        p_juros_amount: payment.jurosAmount || 0,
        p_payment_date: payment.paymentDate ?? undefined,
        // Boleto pago fora de ordem; ausente = ordem de vencimento.
        p_parcelas: payment.parcelas ?? undefined,
      });

      if (error) {
        console.error("Erro ao chamar RPC process_payment:", error);
        throw new Error(`Erro no processamento do pagamento: ${error.message}`);
      }

      console.log("✅ RPC process_payment executado com sucesso.");
      // Pagamento de varias vendas: quem chama recarrega uma vez no fim, em
      // vez de baixar a carteira inteira a cada venda (item 65).
      if (recarregar) await refreshData();
    } catch (err) {
      console.error("Erro ao processar pagamento de venda:", err);
      setError(
        err instanceof Error ? err.message : "Erro ao processar pagamento",
      );
      throw err;
    } finally {
      setGlobalLoading(false);
    }
  };

  const processGeneralPayment = async (
    clientDocument: string,
    paymentAmount: number,
    paymentMethod: string,
    notes: string,
    collectorId: string,
    discountAmount?: number,
    saleNumber?: number | null,
  ) => {
    setGlobalLoading(true, "Processando pagamento...");
    try {
      // OFFLINE LOGIC
      if (!isOnline) {
        console.log("Modo offline: Adicionando pagamento geral à fila");
        addToOfflineQueue({
          type: "DISTRIBUTE_PAYMENT",
          data: {
            saleNumber: 0, // Garantir que seja 0 e nunca null
            clientDocument: clientDocument,
            paymentAmount: paymentAmount,
            discountAmount: discountAmount || 0, // Use new parameter
            paymentMethod: paymentMethod,
            notes: notes,
            collectorId: collectorId,
            paymentDate: todayLocalStr(),
          },
        });
        console.log("✅ Pagamento geral adicionado à fila offline");
        return; // Exit early
      }

      // ONLINE LOGIC
      console.log(
        "Chamando RPC process_payment para pagamento geral:",
        clientDocument,
      );
      const { error } = await supabase.rpc("process_payment", {
        p_collector_id: collectorId,
        p_client_document: clientDocument,
        p_payment_amount: paymentAmount || 0,
        p_discount_amount: discountAmount || 0, // Use new parameter
        p_payment_method: paymentMethod || "default",
        p_notes: notes || "",
        p_sale_number:
          saleNumber === null
            ? undefined
            : typeof saleNumber === "number"
              ? saleNumber
              : 0,
      });

      if (error) {
        console.error(
          "Erro ao chamar RPC process_payment para pagamento geral:",
          error,
        );
        throw new Error(
          `Erro no processamento do pagamento geral: ${error.message}`,
        );
      }

      console.log("✅ RPC process_payment (geral) executado com sucesso.");
      await refreshData();
    } catch (err) {
      console.error("Erro ao processar pagamento geral via RPC:", err);
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao processar pagamento geral",
      );
      throw err;
    } finally {
      setGlobalLoading(false);
    }
  };

  const registrarAjusteRecebimento: CollectionContextType["registrarAjusteRecebimento"] =
    async ({
      saleNumber,
      clientDocument,
      clientName,
      diferenca,
      motivo,
      usuarioId,
      pagamentoEstornadoId,
    }) => {
      if (Math.abs(diferenca) < 0.01) return;
      setGlobalLoading(true, "Registrando correção do recebido...");
      try {
        // A RPC valida motivo, cliente e o saldo disponivel do pagamento
        // estornado, e grava tudo numa transacao.
        const { error } = await supabase.rpc("registrar_ajuste_recebimento", {
          p_client_document: clientDocument,
          p_client_name: clientName,
          p_sale_number: saleNumber,
          p_diferenca: Math.round(diferenca * 100) / 100,
          p_motivo: motivo,
          p_usuario_id: usuarioId,
          p_pagamento_estornado: pagamentoEstornadoId ?? undefined,
        });
        if (error) {
          throw new Error(`Erro ao registrar correção: ${error.message}`);
        }
        invalidatePayments();
        await fetchSalePayments(false);
      } catch (err) {
        console.error("Erro ao registrar correção do recebido:", err);
        setError(
          err instanceof Error ? err.message : "Erro ao registrar correção",
        );
        throw err;
      } finally {
        setGlobalLoading(false);
      }
    };

  // Item 138: desfaz um estorno (RPC desfazer_estorno, migration
  // 20261211000002).
  const desfazerEstorno: CollectionContextType["desfazerEstorno"] = async ({
    estornoId,
    motivo,
  }) => {
    setGlobalLoading(true, "Desfazendo estorno...");
    try {
      const { data, error } = await supabase.rpc("desfazer_estorno", {
        p_estorno: estornoId,
        p_motivo: motivo,
      });
      if (error) throw new Error(error.message);
      const r = (data ?? {}) as {
        valor?: number;
        parcelas?: number;
        nao_reaplicado?: number;
      };
      invalidatePayments();
      await fetchSalePayments(false);
      return {
        valor: Number(r.valor ?? 0),
        parcelas: Number(r.parcelas ?? 0),
        naoReaplicado: Number(r.nao_reaplicado ?? 0),
      };
    } finally {
      setGlobalLoading(false);
    }
  };

  // Item 62: estorno de um pagamento do app (RPC estornar_pagamento, migration
  // 20261113000006). A RPC valida gestor, motivo e saldo do pagamento, grava o
  // estorno e desfaz nas parcelas so o que ele aplicou, numa transacao.
  const estornarPagamento: CollectionContextType["estornarPagamento"] = async ({
    pagamentoId,
    valor,
    motivo,
  }) => {
    setGlobalLoading(true, "Registrando estorno...");
    try {
      const { data, error } = await supabase.rpc("estornar_pagamento", {
        p_pagamento: pagamentoId,
        p_valor: Math.round(valor * 100) / 100,
        p_motivo: motivo,
      });
      if (error) throw new Error(error.message);
      const r = (data ?? {}) as {
        valor?: number;
        revertido_parcelas?: number;
        parcelas?: number;
        desconto_revertido?: number;
      };
      invalidatePayments();
      await fetchSalePayments(false);
      return {
        valor: Number(r.valor ?? valor),
        revertidoParcelas: Number(r.revertido_parcelas ?? 0),
        parcelas: Number(r.parcelas ?? 0),
        descontoRevertido: Number(r.desconto_revertido ?? 0),
      };
    } finally {
      setGlobalLoading(false);
    }
  };

  const decidirPedidoCorrecao: CollectionContextType["decidirPedidoCorrecao"] =
    async ({ pedidoId, aprovar, valor, resposta }) => {
      setGlobalLoading(true, aprovar ? "Registrando estorno..." : "Recusando pedido...");
      try {
        const { data, error } = await supabase.rpc("decidir_pedido_correcao", {
          p_pedido: pedidoId,
          p_aprovar: aprovar,
          p_valor: valor == null ? undefined : Math.round(valor * 100) / 100,
          p_resposta: resposta?.trim() || undefined,
        });
        if (error) throw new Error(error.message);
        avisarPendenciasMudaram();
        if (!aprovar) return null;
        const r = (data ?? {}) as {
          valor?: number;
          revertido_parcelas?: number;
          parcelas?: number;
          desconto_revertido?: number;
        };
        invalidatePayments();
        await fetchSalePayments(false);
        return {
          valor: Number(r.valor ?? valor ?? 0),
          revertidoParcelas: Number(r.revertido_parcelas ?? 0),
          parcelas: Number(r.parcelas ?? 0),
          descontoRevertido: Number(r.desconto_revertido ?? 0),
        };
      } finally {
        setGlobalLoading(false);
      }
    };

  // useCallback: identidade estavel entre renders, para os useMemo de quem
  // consome (getSalesByClient, Detalhes do Cliente) nao recalcularem a toa.
  const getSalePayments = React.useCallback(
    (saleNumber: number, clientDocument: string): SalePayment[] => {
      return salePayments.filter(
        (payment) =>
          payment.saleNumber === saleNumber &&
          payment.clientDocument === clientDocument,
      );
    },
    [salePayments],
  );

  const calculateSaleBalance = React.useCallback((
    saleNumber: number,
    clientDocument: string,
  ): SaleBalance => {
    // So as parcelas ativas do cliente (indice), em vez da base inteira.
    const saleInstallments = (
      collectionsByDocument.get(clientDocument) ?? []
    ).filter(
      (collection) =>
        // Identidade da venda = numero_titulo (fallback venda_n); 0 = avulsa.
        resolveSaleKey(collection) === saleNumber,
    );

    const roundTo2Decimals = (num: number) =>
      Math.round((num + Number.EPSILON) * 100) / 100;

    const totalValue = roundTo2Decimals(
      saleInstallments.reduce(
        (sum, inst) => sum + (inst.valor_original || 0),
        0,
      ),
    );
    const totalPaid = roundTo2Decimals(
      saleInstallments.reduce(
        (sum, inst) => sum + (inst.valor_recebido || 0),
        0,
      ),
    );
    const totalDiscount = roundTo2Decimals(
      saleInstallments.reduce((sum, inst) => sum + (inst.desconto || 0), 0),
    );

    const effectiveTotalPaid = totalPaid + totalDiscount;
    const remainingBalance = roundTo2Decimals(totalValue - effectiveTotalPaid);

    let status: "pending" | "partially_paid" | "fully_paid" = "pending";
    if (effectiveTotalPaid === 0) {
      status = "pending";
    } else if (remainingBalance > 0.01) {
      status = "partially_paid";
    } else {
      status = "fully_paid";
    }

    const installmentBreakdown = saleInstallments.map((inst) => {
      const paidValue = inst.valor_recebido || 0;
      const discountValue = inst.desconto || 0;
      const originalValue = inst.valor_original || 0;
      const remainingValue = originalValue - paidValue - discountValue;

      return {
        installmentId: inst.id_parcela,
        originalValue: originalValue,
        paidValue: paidValue,
        remainingValue: roundTo2Decimals(Math.max(0, remainingValue)),
        status: inst.status || "pendente",
      };
    });

    return {
      totalValue,
      totalPaid,
      totalDiscount,
      remainingBalance,
      status,
      installmentBreakdown,
    };
  }, [collectionsByDocument]);

  const getSalesByClient = React.useCallback(
    (clientDocument: string): SaleGroup[] => {
      // Agrupar collections por venda. Usa rawCollections (inclui canceladas
      // e os quitados de settledCollections) para que as parcelas canceladas
      // apareçam no DETALHE do título; os totais abaixo, porém, ignoram as
      // canceladas.
      const salesMap = new Map<number, Collection[]>();
      const individualInstallments: Collection[] = [];

      (rawCollectionsByDocument.get(clientDocument) ?? [])
        .forEach((collection) => {
          // Identidade da venda = numero_titulo (com fallback venda_n). Ver
          // src/filters/sales. Key 0 = parcela avulsa (sem título e sem venda_n).
          const saleKey = resolveSaleKey(collection);

          if (saleKey === 0) {
            individualInstallments.push(collection);
          } else {
            if (!salesMap.has(saleKey)) {
              salesMap.set(saleKey, []);
            }
            salesMap.get(saleKey)!.push(collection);
          }
        });

      // Converter vendas agrupadas para SaleGroup
      const saleGroups = Array.from(salesMap.entries()).map(
        ([saleNumber, installments]) => {
          // Arredondar para 2 casas decimais para evitar problemas de precisão
          const roundTo2Decimals = (num: number) =>
            Math.round((num + Number.EPSILON) * 100) / 100;
          // Totais ignoram parcelas canceladas/agrupadas (mas elas seguem em
          // `installments` para exibicao com selo no detalhe).
          const active = installments.filter(
            (inst) => !isForaDaCobranca(inst.status),
          );
          const totalValue = roundTo2Decimals(
            active.reduce((sum, inst) => sum + inst.valor_original, 0),
          );
          // Limitar o valor recebido ao valor original para evitar valores negativos
          const totalReceived = roundTo2Decimals(
            Math.min(
              totalValue,
              active.reduce((sum, inst) => sum + inst.valor_recebido, 0),
            ),
          );
          // Desconto ja concedido tambem fecha a parcela (mesma conta do
          // saldo por parcela: original - recebido - desconto). Sem isso uma
          // venda quitada com desconto aparecia com saldo no Receber
          // pagamento ("Quitar com desconto" sobre um total inflado).
          const totalDiscount = roundTo2Decimals(
            active.reduce((sum, inst) => sum + (inst.desconto || 0), 0),
          );
          const pendingValue = Math.max(
            0,
            roundTo2Decimals(totalValue - totalReceived - totalDiscount),
          );
          const balance = calculateSaleBalance(saleNumber, clientDocument);
          const payments = getSalePayments(saleNumber, clientDocument);
          return {
            saleNumber: saleNumber || 0, // Ensure saleNumber is always a number
            titleNumber: installments[0]?.numero_titulo || 0,
            description: installments[0]?.descricao || `Venda ${saleNumber}`,
            installments,
            totalValue,
            totalReceived,
            pendingValue,
            saleStatus: balance.status,
            payments,
            clientDocument,
          };
        },
      );

      // Parcelas sem número de venda (sem numero_titulo E sem venda_n) viram uma
      // única "Venda Renegociada" (#0). Totais ignoram parcelas canceladas; elas
      // seguem em `installments` para aparecerem com selo no detalhe.
      const renegotiatedSaleGroups = (() => {
        if (individualInstallments.length === 0) return [];
        const activeIndividual = individualInstallments.filter(
          (inst) => !isForaDaCobranca(inst.status),
        );
        const totalValue = activeIndividual.reduce(
          (sum, inst) => sum + inst.valor_original,
          0,
        );
        const totalReceived = Math.min(
          totalValue,
          activeIndividual.reduce((sum, inst) => sum + inst.valor_recebido, 0),
        );
        const pendingValue = Math.max(0, totalValue - totalReceived);
        const saleStatus =
          totalReceived === 0
            ? ("pending" as const)
            : pendingValue <= 0.01
              ? ("fully_paid" as const)
              : ("partially_paid" as const);
        return [
          {
            saleNumber: 0, // 0 identifica o balde de parcelas sem número de venda
            titleNumber: individualInstallments[0]?.numero_titulo || 0,
            description: `Renegociada (${individualInstallments.length} parcela${individualInstallments.length !== 1 ? "s" : ""})`,
            installments: individualInstallments,
            totalValue,
            totalReceived,
            pendingValue,
            saleStatus,
            payments: getSalePayments(0, clientDocument), // Usar 0 para buscar pagamentos da renegociada
            clientDocument,
          },
        ];
      })();

      // Retornar vendas agrupadas + venda renegociada
      return [...saleGroups, ...renegotiatedSaleGroups];
    },
    [rawCollectionsByDocument, calculateSaleBalance, getSalePayments],
  );
  // Endereco atual por documento (~15 mil linhas): busca O(1) em vez de
  // `activeAddressHistory.find` (varredura) por cliente.
  const activeAddressByDoc = useMemo(() => {
    const m = new Map<string, (typeof activeAddressHistory)[number]>();
    for (const h of activeAddressHistory) {
      if (!m.has(h.cliente_documento)) m.set(h.cliente_documento, h);
    }
    return m;
  }, [activeAddressHistory]);

  // NOVO: Função para pré-carregar dados dos clientes em batch
  const prefetchClientsData = React.useCallback(
    async (clientDocuments: string[]) => {
      try {
        // Filtrar apenas clientes que não estão no cache (usando o REF para ter o valor mais atualizado sem loop)
        const clientsToFetch = clientDocuments.filter(
          (doc) => !clientDataCacheRef.current.has(doc),
        );

        if (clientsToFetch.length === 0) {
          return;
        }

        console.log(
          `🔄 Pré-carregando dados de ${clientsToFetch.length} clientes em batch...`,
        );

        // O cadastro ja esta em memoria: `clientesRegistry` e carregado uma vez
        // junto com as collections. Antes cada lote de clientes visiveis
        // disparava um `.in()` na tabela `clientes` (com fallback em `.or()`
        // quando a lista de documentos estourava o tamanho da URL).
        const clientesMap = clientesRegistryRef.current;

        const newEntries = new Map();
        // Indice por documento uma vez so: com `.find` dentro do forEach
        // eram clientes x grupos comparacoes (travava o Agendamento).
        const groupsByDoc = new Map(
          getClientGroups().map((g) => [g.document, g] as const),
        );
        // Carteira ainda carregando: nao grava "vazio" no cache, que ficaria
        // preso ate recarregar a tela (sem apelido, complemento, endereco).
        if (groupsByDoc.size === 0) return;

        clientsToFetch.forEach((doc) => {
          const clienteInfo = clientesMap.get(doc);
          const clientGroup = groupsByDoc.get(doc);

          if (!clientGroup) {
            newEntries.set(doc, { empty: true });
            return;
          }

          const clientSales = getSalesByClient(doc);
          const totalPending = clientSales.reduce(
            (sum, sale) => sum + sale.pendingValue,
            0,
          );

          // Mesma regra do saldo vencido: sem cancelada nem fechada por
          // desconto; com acordo ativo, as parcelas dele.
          const overdueCount = clientOverdueInstallmentCount(
            clientGroup,
            acordoAtivoOverdueMap,
          );

          const addressHistory = activeAddressByDoc.get(doc);

          let addressUpdateDays: number | undefined;
          // "Endereço novo" so para mudanca real (tela ou sistema da loja);
          // o 1o endereco de cliente importado nao e mudanca.
          if (
            addressHistory?.created_at &&
            addressHistory.origem !== "importacao"
          ) {
            const updateDate = new Date(addressHistory.created_at);
            const today = new Date();
            const todayMidnight = new Date(
              today.getFullYear(),
              today.getMonth(),
              today.getDate(),
            );
            const updateDateMidnight = new Date(
              updateDate.getFullYear(),
              updateDate.getMonth(),
              updateDate.getDate(),
            );
            const diffTime = Math.abs(
              todayMidnight.getTime() - updateDateMidnight.getTime(),
            );
            addressUpdateDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
          }

          const currentAddress = addressHistory
            ? `${addressHistory.logradouro || ""}, ${addressHistory.numero || "s/n"}`
            : clientGroup.address;

          const currentNumber = addressHistory
            ? addressHistory.numero || "s/n"
            : clientGroup.number || "s/n";

          const currentNeighborhood = addressHistory
            ? addressHistory.bairro || ""
            : clientGroup.neighborhood;

          const currentCity = addressHistory
            ? addressHistory.cidade || ""
            : clientGroup.city;

          const currentComplemento = addressHistory
            ? addressHistory.complemento || ""
            : clientGroup.complemento;

          const result = {
            name: clientGroup.client,
            document: clientGroup.document,
            apelido: clientGroup.apelido,
            address: currentAddress,
            number: currentNumber,
            neighborhood: currentNeighborhood,
            city: currentCity,
            complemento: currentComplemento,
            phone: clientGroup.phone,
            mobile: clientGroup.mobile,
            totalPendingValue: totalPending,
            overdueCount: overdueCount,
            addressUpdateDays,
            created_at: clienteInfo?.created_at,
            data_nascimento: clienteInfo?.data_nascimento ?? null,
          };

          newEntries.set(doc, result);
        });

        // Atualizar cache usando atualização funcional para evitar dependência direta
        setClientDataCache((prev) => {
          const next = new Map(prev);
          newEntries.forEach((v, k) => next.set(k, v));
          return next;
        });
      } catch (error) {
        console.error("❌ Erro ao pré-carregar dados dos clientes:", error);
      }
    },
    [
      activeAddressByDoc,
      getClientGroups,
      getSalesByClient,
      acordoAtivoOverdueMap,
      supabase,
    ],
  );

  const scheduleVisit = async (
    visitData: Omit<ScheduledVisit, "id" | "createdAt" | "updatedAt">,
  ): Promise<ScheduledVisit> => {
    // If offline, add to queue and update UI locally
    if (!isOnline) {
      const tempId = `offline_${crypto.randomUUID()}`;
      const newVisit: ScheduledVisit = {
        ...visitData,
        id: tempId,
        status: "pending_sync", // Marcar como pendente de sincronização
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Add to local state immediately for UI responsiveness
      setScheduledVisits((prev) => [...prev, newVisit]);

      // Add to offline queue for later sync
      addToOfflineQueue({
        type: "SCHEDULE_VISIT",
        data: visitData,
      });

      return newVisit;
    }

    // If online, proceed with Supabase insert
    try {
      console.log("Online: Agendando visita no Supabase:", visitData);

      const { data, error } = await supabase
        .from("scheduled_visits")
        .insert([
          {
            collector_id: visitData.collectorId,
            client_document: visitData.clientDocument,
            client_name: visitData.clientName,
            scheduled_date: visitData.scheduledDate,
            scheduled_time: visitData.scheduledTime,
            status: visitData.status,
            notes: visitData.notes,
            client_address: visitData.clientAddress,
            client_neighborhood: visitData.clientNeighborhood,
            client_city: visitData.clientCity,
            total_pending_value: visitData.totalPendingValue,
            overdue_count: visitData.overdueCount,
            scheduled_by_manager_id: visitData.scheduled_by_manager_id,
            reschedule_count: 0, // Initialize rescheduleCount to 0
            ...(visitData.channel ? { channel: visitData.channel } : {}),
          },
        ])
        .select()
        .single();

      if (error) {
        console.error("Erro ao inserir visita no Supabase:", error);
        throw error;
      }

      const newVisit: ScheduledVisit = {
        id: data.id,
        collectorId: data.collector_id,
        clientDocument: data.client_document,
        clientName: data.client_name,
        scheduledDate: data.scheduled_date,
        scheduledTime: data.scheduled_time,
        status: data.status,
        notes: data.notes,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
        dataVisitaRealizada: data.data_visita_realizada,
        clientAddress: data.client_address,
        clientNeighborhood: data.client_neighborhood,
        clientCity: data.client_city,
        totalPendingValue: data.total_pending_value,
        overdueCount: data.overdue_count,
        cancellationRequestDate: data.cancellation_request_date,
        cancellationRequestReason: data.cancellation_request_reason,
        cancellationApprovedBy: data.cancellation_approved_by,
        cancellationApprovedAt: data.cancellation_approved_at,
        cancellationRejectedBy: data.cancellation_rejected_by,
        cancellationRejectedAt: data.cancellation_rejected_at,
        cancellationRejectionReason: data.cancellation_rejection_reason,
        rescheduleCount: data.reschedule_count, // Include rescheduleCount
        rescheduledTo: data.rescheduled_to,
        channel: data.channel as ScheduledVisit["channel"],
        // Fronteira DB->dominio: colunas nullable mapeadas para campos opcionais
      } as ScheduledVisit;

      // Update local state
      setScheduledVisits((prev) => [...prev, newVisit]);

      // Invalidate cache
      invalidateVisits();

      console.log("Visita agendada com sucesso no Supabase:", newVisit.id);
      return newVisit;
    } catch (error) {
      console.error("Erro ao agendar visita:", error);
      throw error;
    }
  };

  const updateVisitStatus = async (
    visitId: string,
    status: ScheduledVisit["status"],
    notes?: string,
  ) => {
    try {
      console.log("Atualizando status da visita:", visitId, status);

      const currentVisit = scheduledVisits.find(
        (visit) => visit.id === visitId,
      );
      const clientDocument = currentVisit?.clientDocument;
      // Desfecho que tira o cliente da carteira: "nao encontrado" (vai para a
      // fila da Cobranca Interna) ou observacao terminal como SPC/falecido.
      // A regra e unica (config/visitOutcomes) e liberar sempre significa
      // gravar a situacao E zerar user_id — aqui, no estado local e no offline.
      const releaseSituacao = visitReleaseSituacao(status, notes);
      // 21/12/2026: a liberacao falhava calada (banco so aceitava SPC vindo
      // do cobrador) e a tela dizia "saiu da carteira". Agora, se falhar, o
      // estado local nao tira o cliente e o erro sobe para a tela.
      let releaseFalhou: string | null = null;
      // Para múltiplos internos, não atribuir automaticamente - deixar para o gerente decidir
      // const internalCollectorId = isTransferToInternal
      //   ? users.find((u) => u.type === "internal_collector")?.id || null
      //   : null;

      // Tentar atualizar no Supabase
      const updateData: any = {
        status,
        updated_at: new Date().toISOString(),
      };

      if (notes !== undefined) {
        updateData.notes = notes;
      }

      // Se o status for "realizada" ou "nao_encontrado", sempre definir a data atual como data da visita realizada
      if (status === "realizada" || status === "nao_encontrado") {
        updateData.data_visita_realizada = todayLocalStr();
      }

      // Se estiver offline, adicionar à fila e retornar
      if (!isOnline) {
        console.log(
          "Offline: Adicionando atualização de status de visita à fila",
        );
        addToOfflineQueue({
          type: "UPDATE_VISIT_STATUS",
          data: { visitId, status, notes },
        });
        // A atualização local do estado já acontece abaixo, fora deste bloco
      } else {
        // Se estiver online, tentar atualizar no Supabase
        const { error } = await supabase
          .from("scheduled_visits")
          .update(updateData)
          .eq("id", visitId);

        if (error) {
          console.error(
            "Erro ao atualizar visita no Supabase. Adicionando à fila offline.",
            error,
          );
          // Se a atualização online falhar, adicionar à fila para tentar mais tarde
          addToOfflineQueue({
            type: "UPDATE_VISIT_STATUS",
            data: { visitId, status, notes },
          });
        } else if (releaseSituacao && clientDocument) {
          // Sai da carteira: volta para a fila geral de atribuicao para o
          // gerente escolher o proximo responsavel. A RPC registra o motivo
          // no historico de carteira.
          const { error: releaseError } = await supabase.rpc(
            "liberar_cliente_da_carteira",
            {
              p_documento: clientDocument,
              p_situacao: releaseSituacao,
              p_usuario_id: user?.id,
            },
          );

          if (releaseError) {
            console.error(
              `Erro ao liberar cliente da carteira (${releaseSituacao}):`,
              releaseError,
            );
            releaseFalhou = releaseError.message || "erro desconhecido";
          } else {
            console.log(
              `Cliente ${clientDocument} liberado da carteira como "${releaseSituacao}"`,
            );
          }
        }
      }

      // Atualizar estado local
      setScheduledVisits((prev) =>
        prev.map((visit) =>
          visit.id === visitId
            ? {
                ...visit,
                status,
                notes: notes || visit.notes,
                updatedAt: new Date().toISOString(),
                // Se o status for "realizada" ou "nao_encontrado", definir a data atual como data da visita realizada
                ...((status === "realizada" || status === "nao_encontrado") && {
                  dataVisitaRealizada: todayLocalStr(),
                }),
              }
            : visit,
        ),
      );

      if (releaseSituacao && clientDocument && !releaseFalhou) {
        setAllCollections((prev) =>
          prev.map((collection) =>
            collection.documento === clientDocument
              ? {
                  ...collection,
                  situacao: releaseSituacao,
                  user_id: null,
                }
              : collection,
          ),
        );
        // A carteira do cobrador e derivada de user_id; sem invalidar, os grupos
        // de cliente em cache continuariam mostrando o cliente ja liberado.
        invalidateCollections();
      }

      // Invalidate cache
      invalidateVisits();

      if (releaseFalhou) {
        throw new Error(
          `A visita foi salva, mas o cliente não saiu da sua carteira (${releaseFalhou}). Avise o gestor.`,
        );
      }

      console.log("Status da visita atualizado com sucesso");
    } catch (error) {
      console.error("Erro ao atualizar status da visita:", error);
      throw error;
    }
  };

  // "Pediu para ligar" (21/12/2026, docs/PLANO_LIGACAO_COBRADOR_EXTERNO.md):
  // a visita fecha e a ligacao nasce no banco, numa transacao. So online:
  // na fila offline a ligacao podia nascer atrasada ou bater em outro
  // agendamento do cliente.
  const concluirVisitaPedindoLigacao = async (
    visitId: string,
    dataLigacao: string,
    notasLigacao?: string,
  ) => {
    if (!isOnline) {
      throw new Error("Sem internet: o pedido de ligação precisa de conexão.");
    }
    const { error } = await supabase.rpc("concluir_visita_pedindo_ligacao", {
      p_visita_id: visitId,
      p_data_ligacao: dataLigacao,
      p_notas_ligacao: notasLigacao?.trim() || undefined,
    });
    if (error) throw error;
    // A ligacao nova tem id do banco: rele as visitas em vez de montar a
    // linha aqui (mesmo caminho do registrar_contato no LogContactModal).
    invalidateVisits();
    await fetchScheduledVisits(false);
  };

  // Redesenho da visita (21/12/2026): as duas operacoes mexem em duas linhas
  // de scheduled_visits numa transacao, entao so online (mesma regra do
  // "Pediu para ligar").
  const concluirVisitaComVolta = async (
    visitId: string,
    dataVolta: string,
    horario?: string,
    observacao?: string,
  ) => {
    if (!isOnline) {
      throw new Error("Sem internet: marcar a volta precisa de conexão.");
    }
    const { error } = await supabase.rpc("concluir_visita_e_agendar_volta", {
      p_visita_id: visitId,
      p_data_volta: dataVolta,
      p_horario: horario || undefined,
      p_observacao: observacao?.trim() || undefined,
    });
    if (error) throw error;
    invalidateVisits();
    await fetchScheduledVisits(false);
  };

  const remarcarComoLigacao = async (params: {
    visitId: string;
    novaData: string;
    novoHorario?: string;
    motivoChave: string;
    notasOriginal: string;
    notasNova: string;
  }) => {
    if (!isOnline) {
      throw new Error("Sem internet: trocar por ligação precisa de conexão.");
    }
    const { error } = await supabase.rpc("remarcar_como_ligacao", {
      p_visit_id: params.visitId,
      p_nova_data: params.novaData,
      p_novo_horario: params.novoHorario || undefined,
      p_motivo_chave: params.motivoChave,
      p_notas_original: params.notasOriginal,
      p_notas_nova: params.notasNova,
    });
    if (error) throw error;
    invalidateVisits();
    await fetchScheduledVisits(false);
  };

  const requestVisitCancellation = async (visitId: string, reason: string) => {
    try {
      console.log("Solicitando cancelamento da visita:", visitId, reason);

      // Tentar atualizar no Supabase
      const updateData = {
        status: "cancelamento_solicitado" as const,
        cancellation_request_date: new Date().toISOString(),
        cancellation_request_reason: reason,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("scheduled_visits")
        .update(updateData)
        .eq("id", visitId);

      if (error) {
        // Não atualizar o estado local quando a escrita no banco falha: manter
        // local e banco em sincronia evita solicitações fantasmas/duplicadas.
        console.error("Erro ao solicitar cancelamento no Supabase:", error);
        throw error;
      }

      // Atualizar estado local
      setScheduledVisits((prev) =>
        prev.map((visit) =>
          visit.id === visitId
            ? {
                ...visit,
                status: "cancelamento_solicitado",
                cancellationRequestDate: new Date().toISOString(),
                cancellationRequestReason: reason,
                updatedAt: new Date().toISOString(),
              }
            : visit,
        ),
      );

      // Invalidate cache
      invalidateVisits();

      // Disparar evento para notificar outros componentes (e.g., VisitTracking)
      window.dispatchEvent(
        new CustomEvent("visitCancellationRequested", {
          detail: { visitId, reason },
        }),
      );

      console.log("Solicitação de cancelamento enviada com sucesso");
    } catch (error) {
      console.error("Erro ao solicitar cancelamento:", error);
      throw error;
    }
  };

  const approveVisitCancellation = async (
    visitId: string,
    managerId: string,
  ) => {
    try {
      console.log("Aprovando cancelamento da visita:", visitId);

      const updateData = {
        status: "cancelada" as const,
        cancellation_approved_by: managerId,
        cancellation_approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("scheduled_visits")
        .update(updateData)
        .eq("id", visitId);

      if (error) {
        console.error("Erro ao aprovar cancelamento no Supabase:", error);
        throw error;
      }

      // Atualizar estado local
      setScheduledVisits((prev) =>
        prev.map((visit) =>
          visit.id === visitId
            ? {
                ...visit,
                status: "cancelada",
                cancellationApprovedBy: managerId,
                cancellationApprovedAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
            : visit,
        ),
      );

      // Invalidate cache
      invalidateVisits();

      console.log("Cancelamento aprovado com sucesso");
    } catch (error) {
      console.error("Erro ao aprovar cancelamento:", error);
      throw error;
    }
  };

  const rejectVisitCancellation = async (
    visitId: string,
    managerId: string,
    rejectionReason: string,
  ) => {
    try {
      console.log("Rejeitando cancelamento da visita:", visitId);

      const updateData = {
        status: "agendada" as const,
        cancellation_rejected_by: managerId,
        cancellation_rejected_at: new Date().toISOString(),
        cancellation_rejection_reason: rejectionReason,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("scheduled_visits")
        .update(updateData)
        .eq("id", visitId);

      if (error) {
        console.error("Erro ao rejeitar cancelamento no Supabase:", error);
        throw error;
      }

      // Atualizar estado local
      setScheduledVisits((prev) =>
        prev.map((visit) =>
          visit.id === visitId
            ? {
                ...visit,
                status: "agendada",
                cancellationRejectedBy: managerId,
                cancellationRejectedAt: new Date().toISOString(),
                cancellationRejectionReason: rejectionReason,
                updatedAt: new Date().toISOString(),
              }
            : visit,
        ),
      );

      // Invalidate cache
      invalidateVisits();

      console.log("Cancelamento rejeitado com sucesso");
    } catch (error) {
      console.error("Erro ao rejeitar cancelamento:", error);
      throw error;
    }
  };

  // Cancelamento DIRETO (sem aprovacao do gestor) de um contato agendado
  // (ligacao/whatsapp) do cobrador de carteira -- diferente da visita
  // presencial (requestVisitCancellation acima), que tem custo de
  // deslocamento perdido e por isso passa por "cancelamento_solicitado" +
  // aprovacao. Item 16, docs/PROGRESSO.md: decisao confirmada com o
  // usuario foi cancelamento direto, so com motivo, pra ligacao/WhatsApp.
  const cancelScheduledContact = async (visitId: string, reason: string) => {
    try {
      console.log("Cancelando contato agendado:", visitId, reason);

      const currentVisit = scheduledVisits.find((v) => v.id === visitId);
      if (!currentVisit) {
        throw new Error("Contato não encontrado no estado local.");
      }
      if ((currentVisit.channel ?? "presencial") === "presencial") {
        throw new Error(
          "Visita presencial precisa de aprovação do gestor para cancelar.",
        );
      }

      // Confere o status REAL no banco antes de cancelar -- mesma cautela
      // do rescheduleVisit, evita cancelar duas vezes (ou um contato ja
      // concluido/reagendado por outra aba/dispositivo).
      const { data: latestVisitData, error: fetchError } = await supabase
        .from("scheduled_visits")
        .select("status")
        .eq("id", visitId)
        .single();

      if (fetchError) {
        console.error(
          "Erro ao buscar dados do contato para cancelamento:",
          fetchError,
        );
        throw fetchError;
      }

      if (latestVisitData?.status !== "agendada") {
        throw new Error(
          `Este contato não pode ser cancelado (status atual: ${latestVisitData?.status}). Atualize a lista e tente novamente.`,
        );
      }

      const updateData = {
        status: "cancelada" as const,
        cancellation_request_date: new Date().toISOString(),
        cancellation_request_reason: reason,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("scheduled_visits")
        .update(updateData)
        .eq("id", visitId);

      if (error) {
        console.error("Erro ao cancelar contato no Supabase:", error);
        throw error;
      }

      setScheduledVisits((prev) =>
        prev.map((visit) =>
          visit.id === visitId
            ? {
                ...visit,
                status: "cancelada",
                cancellationRequestDate: updateData.cancellation_request_date,
                cancellationRequestReason: reason,
                updatedAt: updateData.updated_at,
              }
            : visit,
        ),
      );

      invalidateVisits();

      console.log("Contato agendado cancelado com sucesso");
    } catch (error) {
      console.error("Erro ao cancelar contato agendado:", error);
      throw error;
    }
  };

  const getPendingCancellationRequests = React.useCallback(() => {
    return scheduledVisits.filter(
      (visit) => visit.status === "cancelamento_solicitado",
    );
  }, [scheduledVisits]);

  const getCancellationHistory = (days: number = 30) => {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - days);

    return scheduledVisits
      .filter((visit) => {
        // Incluir visitas que foram aprovadas ou rejeitadas nos últimos X dias
        const hasApproval =
          visit.cancellationApprovedAt &&
          new Date(visit.cancellationApprovedAt) >= cutoffDate;
        const hasRejection =
          visit.cancellationRejectedAt &&
          new Date(visit.cancellationRejectedAt) >= cutoffDate;

        return hasApproval || hasRejection;
      })
      .sort((a, b) => {
        // Ordenar por data mais recente primeiro
        const dateA = new Date(
          a.cancellationApprovedAt || a.cancellationRejectedAt || 0,
        );
        const dateB = new Date(
          b.cancellationApprovedAt || b.cancellationRejectedAt || 0,
        );
        return dateB.getTime() - dateA.getTime();
      });
  };

  const getVisitsByDate = (date: string, collectorId?: string) => {
    return scheduledVisits.filter((visit) => {
      const matchesDate = visit.scheduledDate === date;
      const matchesCollector =
        !collectorId || visit.collectorId === collectorId;
      return matchesDate && matchesCollector;
    });
  };

  const getClientDataForVisit = React.useCallback(
    async (clientDocument: string) => {
      console.log("🔍 getClientDataForVisit called for:", clientDocument);

      // Check cache first
      const cachedData = clientDataCache.get(clientDocument);
      if (cachedData) {
        console.log("💾 Cache hit for client:", clientDocument);
        return cachedData;
      }

      console.log("🌐 Cache miss, fetching data for client:", clientDocument);

      const clientGroups = getClientGroups();
      const clientGroup = clientGroups.find(
        (group) => group.document === clientDocument,
      );

      if (!clientGroup) return null;

      const clientSales = getSalesByClient(clientDocument);
      const totalPending = clientSales.reduce(
        (sum, sale) => sum + sale.pendingValue,
        0,
      );

      const overdueCount = clientOverdueInstallmentCount(
        clientGroup,
        acordoAtivoOverdueMap,
      );

      const addressHistory = activeAddressByDoc.get(clientDocument);
      let addressUpdateDays: number | undefined;

      if (
        addressHistory?.created_at &&
        addressHistory.origem !== "importacao"
      ) {
        const updateDate = new Date(addressHistory.created_at);
        const today = new Date();

        // Reset time for accurate day calculation
        const todayMidnight = new Date(
          today.getFullYear(),
          today.getMonth(),
          today.getDate(),
        );
        const updateDateMidnight = new Date(
          updateDate.getFullYear(),
          updateDate.getMonth(),
          updateDate.getDate(),
        );

        const diffTime = Math.abs(
          todayMidnight.getTime() - updateDateMidnight.getTime(),
        );
        addressUpdateDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      }

      const currentAddress = addressHistory
        ? `${addressHistory.logradouro || ""}, ${addressHistory.numero || "s/n"}`
        : clientGroup.address;

      const currentNumber = addressHistory
        ? addressHistory.numero || "s/n"
        : clientGroup.number || "s/n";

      const currentNeighborhood = addressHistory
        ? addressHistory.bairro || ""
        : clientGroup.neighborhood;

      const currentCity = addressHistory
        ? addressHistory.cidade || ""
        : clientGroup.city;

      const currentComplemento = addressHistory
        ? addressHistory.complemento || ""
        : clientGroup.complemento;

      // Data de cadastro e de nascimento saem do registro ja carregado, sem ida
      // ao banco por cliente.
      const clienteData = clientesRegistryRef.current.get(clientDocument);

      const result = {
        name: clientGroup.client,
        document: clientGroup.document,
        apelido: clientGroup.apelido,
        address: currentAddress,
        number: currentNumber,
        neighborhood: currentNeighborhood,
        city: currentCity,
        complemento: currentComplemento,
        phone: clientGroup.phone,
        mobile: clientGroup.mobile,
        totalPendingValue: totalPending,
        overdueCount: overdueCount,
        addressUpdateDays,
        created_at: clienteData?.created_at,
        data_nascimento: clienteData?.data_nascimento ?? null,
      };

      // Cache the result
      setClientDataCache((prev) => new Map(prev).set(clientDocument, result));

      return result;
    },
    [
      getClientGroups,
      getSalesByClient,
      activeAddressByDoc,
      acordoAtivoOverdueMap,
    ],
  );

  // Function to clear client data cache for a specific client
  const invalidateClientDataCache = (clientDocument: string) => {
    setClientDataCache((prev) => {
      const newCache = new Map(prev);
      newCache.delete(clientDocument);
      return newCache;
    });
  };

  // Função para atualizar visitas agendadas após processamento de pagamentos
  const updateScheduledVisitsAfterPayment = async (clientDocument: string) => {
    try {
      console.log("=== INÍCIO updateScheduledVisitsAfterPayment ===");
      console.log("Cliente:", clientDocument);

      // Buscar dados atualizados do cliente
      const clientData = await getClientDataForVisit(clientDocument);
      console.log("Dados do cliente recalculados:", clientData);

      if (!clientData) {
        console.log("❌ Dados do cliente não encontrados:", clientDocument);
        return;
      }

      // Ciclo de inadimplência encerrado: o cliente zerou o saldo. Marca a data
      // para que as remarcações deste ciclo parem de contar na reincidência —
      // se ele voltar a dever, começa de ficha limpa.
      //
      // Fica ANTES do early-return de "sem visita agendada" de propósito: quem
      // acabou de quitar tudo normalmente não tem mais visita aberta, que é
      // exatamente o caso que precisa ser marcado.
      if ((clientData.totalPendingValue ?? 0) <= 0) {
        const resetAt = new Date().toISOString();
        const { error: resetError } = await supabase
          .from("clientes")
          .update({ reincidencia_reset_at: resetAt })
          .eq("documento", clientDocument);

        if (resetError) {
          // Não interrompe o fluxo de pagamento: o marco é um indicador de
          // gestão, não parte da transação financeira.
          console.error(
            "Erro ao marcar fim de ciclo de reincidência:",
            resetError,
          );
        } else {
          setReincidenciaResets((prev) =>
            new Map(prev).set(clientDocument, resetAt),
          );
          console.log(
            `Ciclo de reincidência encerrado para ${clientDocument} (saldo zerado)`,
          );
        }
      }

      // Buscar visitas agendadas deste cliente
      const clientVisits = scheduledVisits.filter(
        (visit) =>
          visit.clientDocument === clientDocument &&
          visit.status === "agendada",
      );

      console.log(`Visitas agendadas encontradas: ${clientVisits.length}`);
      clientVisits.forEach((visit) => {
        console.log(
          `- Visita ${visit.id}: Pendente atual: R$ ${visit.totalPendingValue}, Atraso atual: ${visit.overdueCount}`,
        );
      });

      if (clientVisits.length === 0) {
        console.log(
          "❌ Nenhuma visita agendada encontrada para o cliente:",
          clientDocument,
        );
        return;
      }

      // Atualizar cada visita agendada no Supabase e estado local
      for (const visit of clientVisits) {
        const updateData = {
          total_pending_value: clientData.totalPendingValue,
          overdue_count: clientData.overdueCount,
          updated_at: new Date().toISOString(),
        };

        console.log(`📝 Atualizando visita ${visit.id}:`);
        console.log(
          `   - Pendente: R$ ${visit.totalPendingValue} → R$ ${clientData.totalPendingValue}`,
        );
        console.log(
          `   - Atraso: ${visit.overdueCount} → ${clientData.overdueCount}`,
        );

        // Atualizar no Supabase
        const { error } = await supabase
          .from("scheduled_visits")
          .update(updateData)
          .eq("id", visit.id);

        if (error) {
          console.error("❌ Erro ao atualizar visita no Supabase:", error);
        } else {
          console.log("✅ Visita atualizada no Supabase com sucesso");
        }

        // Atualizar estado local
        setScheduledVisits((prev) => {
          const updated = prev.map((v) =>
            v.id === visit.id
              ? {
                  ...v,
                  totalPendingValue: clientData.totalPendingValue,
                  overdueCount: clientData.overdueCount,
                  updatedAt: new Date().toISOString(),
                }
              : v,
          );
          console.log("✅ Estado local atualizado");
          return updated;
        });

        // Invalidate cache
        invalidateVisits();
        invalidateClientDataCache(clientDocument);
      }

      console.log(
        "✅ Visitas agendadas atualizadas com sucesso para cliente:",
        clientDocument,
      );
      console.log("=== FIM updateScheduledVisitsAfterPayment ===");
    } catch (error) {
      console.error("Erro ao atualizar visitas agendadas:", error);
    }
  };

  const rescheduleVisit = async (
    visitId: string,
    newDate: string,
    newTime?: string,
    reason?: string,
  ) => {
    try {
      console.log("Reagendando visita:", visitId, newDate, newTime);

      // Buscar o estado ATUAL da visita no banco. Não confiar apenas no estado
      // local (scheduledVisits), que pode estar defasado entre abas/dispositivos
      // e permitir que o mesmo reagendamento seja disparado mais de uma vez.
      const { data: latestVisitData, error: fetchError } = await supabase
        .from("scheduled_visits")
        .select("status, reschedule_count")
        .eq("id", visitId)
        .single();

      if (fetchError) {
        console.error(
          "Erro ao buscar dados da visita para reagendamento:",
          fetchError,
        );
        throw fetchError;
      }

      // Validar contra o status REAL do banco. Só é possível reagendar uma
      // visita que ainda esteja "agendada"; qualquer outro estado (já
      // reagendada, cancelada, realizada, etc.) significa que a operação já
      // foi concluída e seguir adiante criaria uma visita duplicada.
      if (latestVisitData?.status !== "agendada") {
        throw new Error(
          `Esta visita não pode ser reagendada (status atual: ${latestVisitData?.status}). Atualize a lista e tente novamente.`,
        );
      }

      const currentRescheduleCount = latestVisitData?.reschedule_count || 0;
      const newRescheduleCount = currentRescheduleCount + 1;

      // Buscar visita atual para manter histórico (demais campos vêm do estado local)
      const currentVisit = scheduledVisits.find((v) => v.id === visitId);
      if (!currentVisit) {
        throw new Error("Visita não encontrada no estado local");
      }

      // Notas da original e da nova: mesmo montador do registrar_contato
      // (config/rescheduleReasons.buildRescheduleNotes).
      const { original: updatedNotes, nova: newVisitNotes } =
        buildRescheduleNotes(currentVisit, newDate, newTime, reason);

      // Checagem de conflito, UPDATE da original, INSERT da nova e o vínculo
      // entre elas — tudo numa unica transacao no banco (RPC reagendar_visita,
      // migration 20261030000003). Antes eram ate 4 chamadas separadas do
      // navegador com reversao "best-effort" se uma falhasse no meio; 2.106
      // visitas "reagendada" sem rescheduled_to_id em 2026-10-02 vieram dessa
      // janela. SELECT ... FOR UPDATE dentro da funcao trava a linha, que
      // cobre a mesma corrida que o UPDATE condicional cobria aqui.
      const { data: newVisit, error: rpcError } = await supabase
        .rpc("reagendar_visita", {
          p_visit_id: visitId,
          p_nova_data: newDate,
          p_novo_horario: newTime || undefined,
          p_motivo_chave: reason ?? undefined,
          p_notas_original: updatedNotes,
          p_notas_nova: newVisitNotes,
        })
        .single();

      if (rpcError) {
        console.error("Erro ao reagendar visita (RPC):", rpcError);
        throw rpcError;
      }
      if (!newVisit) {
        throw new Error("Reagendamento não retornou a nova visita.");
      }

      // Atualizar estado local: marcar original como reagendada e adicionar nova
      setScheduledVisits((prev) => {
        const updated = prev.map((visit) =>
          visit.id === visitId
            ? {
                ...visit,
                status: "reagendada" as const,
                rescheduledTo: newDate,
                rescheduledToId: newVisit.id,
                rescheduleReason: reason ?? undefined,
                notes: updatedNotes,
                updatedAt: new Date().toISOString(),
                rescheduleCount: newRescheduleCount,
              }
            : visit,
        );
        // Adicionar a nova visita
        updated.push({
          id: newVisit.id,
          collectorId: newVisit.collector_id,
          clientDocument: newVisit.client_document,
          clientName: newVisit.client_name,
          scheduledDate: newVisit.scheduled_date,
          scheduledTime: newVisit.scheduled_time,
          status: newVisit.status,
          notes: newVisit.notes,
          createdAt: newVisit.created_at,
          updatedAt: newVisit.updated_at,
          rescheduleCount: newVisit.reschedule_count,
          // Sem isto a cadeia (rescheduleChain/countPriorReschedules) so voltaria
          // a existir apos um refresh — o aviso de reincidencia ao cobrador
          // deixaria de contar a remarcacao que ele acabou de fazer.
          rescheduledFromId: newVisit.rescheduled_from_id ?? visitId,
          scheduled_by_manager_id: newVisit.scheduled_by_manager_id,
          clientAddress: newVisit.client_address,
          clientNumber: newVisit.client_number,
          clientNeighborhood: newVisit.client_neighborhood,
          clientCity: newVisit.client_city,
          totalPendingValue: newVisit.total_pending_value,
          overdueCount: newVisit.overdue_count,
          channel: newVisit.channel as ScheduledVisit["channel"],
        } as ScheduledVisit);
        console.log("Estado local atualizado. Visitas:", updated.length);
        return updated;
      });

      // Invalidate cache
      invalidateVisits();

      console.log("Visita reagendada com sucesso");
    } catch (error) {
      console.error("Erro ao reagendar visita:", error);
      throw error;
    }
  };

  const value: CollectionContextType = {
    collections,
    users,
    reincidenciaResets,
    clientesRegistry,
    enderecosAtuais: activeAddressByDoc,
    atualizarCadastroLocal,
    mapearParcelas,
    recarregarEnderecosAtuais: fetchActiveAddressHistory,
    salePayments,
    scheduledVisits,
    monthlyGoals,
    allowedVisitDates,
    collectorOverdueRanges,
    managerCollectorLinks,
    loading,
    collectionsScope,
    loadingFullScope,
    ensureAllCollections,
    ensureSettledCollections,
    loadingSettledCollections,
    collectionsRequested,
    requestCollections,
    error,
    isOnline,
    fetchCollections,
    fetchUsers,
    fetchSalePayments,
    fetchAllowedVisitDates,
    fetchCollectorOverdueRanges,
    fetchManagerCollectorLinks,
    salvarRegraCarteira,
    definirRegraCarteiraAtiva,
    definirFilaCobranca,
    vincularCobradorAGerente,
    desvincularCobrador,
    encerrarRegraCarteira,
    definirCoberturaLoja,
    refreshData,
    refreshCollections,
    updateCollection,
    assignCollectorToClients,
    removeCollectorFromClients,
    applyLocalAssignment,
    applyLocalRemoval,
    applyLocalStatus,
    acordos,
    fetchAcordos,
    atualizarAcordosSeAntigos,
    getAcordoAtivoDoCliente,
    getAcordosAtivosDoCliente,
    getAcordoQuebradoDoCliente,
    acordoAtivoOverdueMap,
    acordoConfiguracaoPadrao,
    fetchAcordoConfiguracaoPadrao,
    definirConfiguracaoPadraoAcordo,
    cadastroCredor,
    fetchCadastroCredor,
    criarMarca,
    definirCredorMarca,
    excluirMarca,
    definirMarcaDaLoja,
    definirCredorAcordoLoja,
    enviarLogo,
    criarAcordo,
    fetchAcordoDetalhe,
    fetchAcordoLancamentoCiclone,
    fetchParcelasTituloDoAcordo,
    registrarPagamentoAcordo,
    corrigirCreditoPagamentoAcordo,
    marcarAcordoEnviadoFinanceiro,
    cancelarAcordo,
    addUser,
    redefinirSenhaUsuario,
    updateUser,
    deleteUser,
    setMonthlyGoal,
    salvarMetasDoMes,
    getDashboardStats,
    getCollectorPerformance,
    getCollectorCollections,
    getClientGroups,
    getFilteredCollections,
    getAvailableStores,
    // Sale payment methods
    processSalePayment,
    processGeneralPayment,
    registrarAjusteRecebimento,
    estornarPagamento,
    desfazerEstorno,
    decidirPedidoCorrecao,
    getSalePayments,
    calculateSaleBalance,
    getSalesByClient,
    // Visit scheduling methods
    fetchScheduledVisits,
    scheduleVisit,
    updateVisitStatus,
    requestVisitCancellation,
    concluirVisitaPedindoLigacao,
    concluirVisitaComVolta,
    remarcarComoLigacao,
    cancelScheduledContact,
    approveVisitCancellation,
    rejectVisitCancellation,
    getPendingCancellationRequests,
    getCancellationHistory,
    getVisitsByDate,
    getVisitsByCollector,
    deleteScheduledVisits,
    getClientDataForVisit,
    rescheduleVisit,
    cancelarVendas,
    cancelarClientes,
    updateScheduledVisitsAfterPayment,
    // NOVOS CAMPOS PARA OTIMIZAÇÃO:
    prefetchClientsData,
    clientDataCache,
  };

  return (
    <CollectionContext.Provider value={value}>
      {children}
    </CollectionContext.Provider>
  );
};
