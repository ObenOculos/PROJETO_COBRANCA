import React, { useEffect, useMemo, useRef, useState } from "react";
import ListaRolavel from "../common/ListaRolavel";
import OutraQuantidadeParcelas from "../common/OutraQuantidadeParcelas";
import JanelaSobreModal from "../common/JanelaSobreModal";
import {
  Calculator,
  ChevronRight,
  Handshake,
  Pencil,
  X,
} from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import EscolhaTitulosAcordo from "./EscolhaTitulosAcordo";
import AvisoTitulosAVencer from "./AvisoTitulosAVencer";
import AvisoOutroAcordo from "./AvisoOutroAcordo";
import { useAcordosAtivosDoCliente } from "../../hooks/useAcordosAtivosDoCliente";
import { useAuth } from "../../contexts/AuthContext";
import { ClientGroup } from "../../types";
import { todayLocalStr } from "../../config/visitStatus";
import {
  calculateOverdueDays,
  formatCurrency,
  formatDate,
} from "../../utils/formatters";
import {
  dataDaParcela,
  descontoMaximoDoPerfil,
  DESCONTOS_EXTERNO,
  opcoesDeDesconto,
  PERIODICIDADE_PLURAL,
  lerValorDigitado,
  PARCELA_MINIMA,
  DescontoBase,
  dividirEmParcelas,
  encargoDoTituloAcordo,
  lojasDosTitulos,
  montarCronograma,
  aplicarAcrescimo,
  regraAcrescimoDoPadrao,
  MAX_PARCELAS_PADRAO,
  Periodicidade,
  PERIODICIDADES,
  percentualDoAcordo,
  limitarDuasCasas,
  primeiraDataSugerida,
  titulosAbertosDoCliente,
  vendasDosTitulos,
  MAX_PARCELAS_LISTA,
  dataLimitePrazo,
  parcelasNoPrazo,
  quantidadeNaFrequencia,
  parcelasDeValorFixo,
  MAX_PARCELAS_VALOR_FIXO,
} from "../../filters/acordoCalculo";
import {
  buscarPedidoDescontoAcordo,
  liberacaoAcordoVigente,
} from "../../services/pedidosDesconto";
import {
  buscarPedidoPrazoAcordo,
  prazoLiberadoVigente,
} from "../../services/pedidosPrazoAcordo";
import type { SimulacaoAcordo } from "./AcordoModal";
import SeletorData from "../common/SeletorData";
import EnviarPdfWhatsApp, { BaixarPdf } from "../common/EnviarPdfWhatsApp";
import { resolverCredorAcordo } from "../../utils/credorAcordo";
import {
  gerarResumoAcordoPdf,
  nomeArquivoResumoAcordo,
} from "../../utils/termoAcordo";

/**
 * Simular acordo (01/12): tela unica para o cobrador mostrar ao cliente
 * quanto fica o acordo -- titulos, desconto, entrada, numero de parcelas e
 * Diario/Semanal/Quinzenal/Mensal, com o cronograma na hora. Mesmas contas
 * do "Fazer acordo" (filters/acordoCalculo): multa e juros do padrao do
 * gestor, desconto ate o maximo de quem simula. Nada e gravado; "Fechar
 * acordo com isto" abre o Fazer acordo ja preenchido.
 *
 * Mesmo desenho para todos os perfis (usuario, 01/12 -- nasceu para o
 * cobrador externo): desconto em botoes, parcelas numa lista de planos como
 * simulador de emprestimo de banco, so a entrada digitada (comeca vazia).
 * Para o externo e a porta do acordo: "Fechar acordo" vai direto a forma de
 * pagamento do externo. Para os demais (interno etc.) a simulacao e opcional
 * (botao Acordo > Simular / Fazer acordo) e "Fechar acordo" abre as etapas
 * de sempre a partir da 1a, ja preenchidas (usuario, 01/12). O que muda por perfil e so a regra do desconto: externo ate
 * 50% sem liberacao; demais ate o
 * maximo da configuracao/liberacao (+ "Outro"; acima disso, pedir
 * liberacao); gestor sem limite. Para todos o desconto vale so sobre
 * multa e juros (07/12).
 */
const PLURAL = PERIODICIDADE_PLURAL;
const lerValor = lerValorDigitado;

const inputClass =
  "w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg px-3 py-2 text-sm text-gray-900 dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500/50";

const SimularAcordoModal: React.FC<{
  client: ClientGroup;
  onClose: () => void;
  /** Ausente = quem simula nao pode criar acordo (so simula e copia). */
  onFecharAcordo?: (simulacao: SimulacaoAcordo) => void;
}> = ({ client, onClose, onFecharAcordo }) => {
  const { acordoConfiguracaoPadrao, cadastroCredor } = useCollection();
  const { user } = useAuth();
  const hoje = todayLocalStr();
  const isGestor = user?.type === "manager";
  const externo = user?.type === "collector";
  // Desconto so em multa e juros para todos (07/12).
  const descontoBase: DescontoBase = "encargos";
  // Acrescimo de parcelamento e limite de parcelas (07/12): do padrao do gestor.
  const regraPadrao = useMemo(
    () => regraAcrescimoDoPadrao(acordoConfiguracaoPadrao),
    [acordoConfiguracaoPadrao],
  );
  // Prazo maximo em MESES (21/12/2026: max_parcelas mudou de sentido); a
  // liberacao do gestor para este cliente estende (mesma regra do Fazer acordo).
  const prazoMesesCfg = acordoConfiguracaoPadrao?.maxParcelas ?? MAX_PARCELAS_PADRAO;
  const [mesesLiberados, setMesesLiberados] = useState<number | null>(null);
  useEffect(() => {
    if (isGestor) return;
    let cancelado = false;
    buscarPedidoPrazoAcordo(client.document)
      .then((p) => {
        if (!cancelado) setMesesLiberados(prazoLiberadoVigente(p));
      })
      .catch((e) => console.error("Erro ao carregar liberação de prazo:", e));
    return () => {
      cancelado = true;
    };
  }, [isGestor, client.document]);
  const prazoMeses = Math.max(prazoMesesCfg, mesesLiberados ?? 0);
  // "Seguir para o acordo" abre as etapas de sempre a partir da 1a, ja
  // preenchidas, para todos os perfis (21/12/2026: antes o externo fechava
  // direto na forma de pagamento).

  // Acordo por venda (17/12): titulo ja em outro acordo ativo nao entra.
  const outrosAcordos = useAcordosAtivosDoCliente(client);
  const titulos = useMemo(
    () =>
      titulosAbertosDoCliente(client, calculateOverdueDays).filter(
        (t) => !outrosAcordos.titulosEmAcordo?.has(t.collectionId),
      ),
    [client, outrosAcordos.titulosEmAcordo],
  );
  const lojas = useMemo(() => lojasDosTitulos(titulos), [titulos]);
  const [loja, setLoja] = useState(() => lojas[0]?.loja ?? "");
  const titulosDaLoja = useMemo(
    () =>
      titulos
        .filter((t) => (t.loja ?? "") === loja)
        .sort((a, b) => (a.vencimento ?? "").localeCompare(b.vencimento ?? "")),
    [titulos, loja],
  );
  const [selecionados, setSelecionados] = useState<Set<number>>(
    () =>
      new Set(
        titulos
          .filter((t) => (t.loja ?? "") === (lojas[0]?.loja ?? ""))
          .map((t) => t.collectionId),
      ),
  );
  const trocarLoja = (l: string) => {
    setLoja(l);
    setSelecionados(
      new Set(
        titulos.filter((t) => (t.loja ?? "") === l).map((t) => t.collectionId),
      ),
    );
  };

  // Desconto: ate o maximo do padrao ou o liberado pelo gestor para este
  // cliente (mesma regra do Fazer acordo). Gestor sem limite.
  const multa = acordoConfiguracaoPadrao?.multaPercentual ?? 0;
  const juros = acordoConfiguracaoPadrao?.jurosPercentualAm ?? 0;
  const [descontoInput, setDescontoInput] = useState(() =>
    externo ? "0" : String(acordoConfiguracaoPadrao?.descontoPadraoPercentual ?? 0),
  );
  const [liberado, setLiberado] = useState<number | null>(null);
  useEffect(() => {
    if (isGestor) return;
    let cancelado = false;
    buscarPedidoDescontoAcordo(client.document)
      .then((p) => {
        if (!cancelado) setLiberado(liberacaoAcordoVigente(p));
      })
      .catch((e) => console.error("Erro ao carregar liberação de desconto:", e));
    return () => {
      cancelado = true;
    };
  }, [isGestor, client.document]);
  const descontoMax = descontoMaximoDoPerfil({
    gestor: isGestor,
    externo,
    configuracao: acordoConfiguracaoPadrao?.descontoMaximoPercentual ?? 0,
    liberado,
  });
  const desconto = percentualDoAcordo(Math.min(lerValor(descontoInput), 100));
  const descontoExcede = desconto > descontoMax + 0.001;
  // Mesmo desenho para todos: botoes + "Outro" (externo desde 22/12) para digitar (acima do maximo = pedir liberacao ao gestor).
  const opcoesDesconto = externo ? DESCONTOS_EXTERNO : opcoesDeDesconto(descontoMax);
  const [outroAberto, setOutroAberto] = useState(false);
  const descontoNaLista = opcoesDesconto.some((d) => Math.abs(d - desconto) < 0.001);
  const mostrarOutro = outroAberto || !descontoNaLista;

  const conta = useMemo(() => {
    let saldo = 0;
    let encargos = 0;
    let descontoValor = 0;
    let total = 0;
    titulosDaLoja.forEach((t) => {
      if (!selecionados.has(t.collectionId)) return;
      const e = encargoDoTituloAcordo(
        t.saldo,
        t.diasAtraso,
        multa,
        juros,
        desconto,
        descontoBase,
      );
      saldo += t.saldo;
      encargos += e.multaValor + e.jurosValor;
      descontoValor += e.descontoValor;
      total += e.totalFinal;
    });
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      saldo: r2(saldo),
      encargos: r2(encargos),
      descontoValor: r2(descontoValor),
      total: r2(total),
    };
  }, [titulosDaLoja, selecionados, multa, juros, desconto, descontoBase]);

  const [nParcelas, setNParcelas] = useState(3);
  // Quantidade escolhida a mao pelo gestor (08/12): acima do limite do padrao
  // e da parcela minima. null = so os planos prontos.
  const [nManual, setNManual] = useState<number | null>(null);
  const [periodicidade, setPeriodicidade] = useState<Periodicidade>("mensal");
  const [primeiraData, setPrimeiraData] = useState(() =>
    primeiraDataSugerida(hoje, "mensal"),
  );
  const [dataEditada, setDataEditada] = useState(false);
  const escolherPeriodicidade = (p: Periodicidade) => {
    setPeriodicidade(p);
    const primeira = dataEditada ? primeiraData : primeiraDataSugerida(hoje, p);
    setPrimeiraData(primeira);
    const n = quantidadeNaFrequencia(
      nParcelas,
      primeira,
      p,
      dataLimitePrazo(hoje, prazoMeses),
    );
    if (n !== nParcelas) {
      setNParcelas(n);
      setNManual(null);
    }
  };

  // Entrada comeca vazia (01/12, todos): e o campo que se digita.
  const [entradaInput, setEntradaInput] = useState<string | null>("");
  const entradaSugerida = dividirEmParcelas(conta.total, nParcelas + 1)[0] ?? 0;
  const entrada =
    entradaInput === null
      ? entradaSugerida
      : lerValor(entradaInput);
  const entradaInvalida = !(entrada > 0) || entrada >= conta.total;

  // Valor fixo da parcela (21/12/2026, mesmo campo do Fazer acordo): todas
  // iguais, a ultima com o que sobra. No lugar da lista de planos.
  const [parcelaFixaInput, setParcelaFixaInput] = useState("");
  const parcelaFixaDigitada = lerValor(parcelaFixaInput);
  const restoFixo = Math.max(conta.total - (entradaInvalida ? 0 : entrada), 0);
  const valoresParcelaFixa = parcelasDeValorFixo(restoFixo, parcelaFixaDigitada);
  const parcelaFixaExcede = valoresParcelaFixa.length > MAX_PARCELAS_VALOR_FIXO;
  const parcelaFixa = parcelaFixaExcede ? 0 : parcelaFixaDigitada;
  // Gestor que fixa o valor: sem acrescimo de parcelamento (igual ao Fazer
  // acordo e ao criar_acordo); cobrador segue com o acrescimo.
  const regraAcrescimo = useMemo(
    () =>
      isGestor && parcelaFixa > 0
        ? { ...regraPadrao, multaPercentual: 0, jurosPercentualAm: 0 }
        : regraPadrao,
    [regraPadrao, isGestor, parcelaFixa],
  );

  // Planos prontos: todos com parcela de pelo menos
  // PARCELA_MINIMA (decisao 01/12: "16x R$ 8,51" nao serve), no maximo o
  // limite do gestor (24 fora a entrada, 07/12).
  // A lista mostra 4 e o marcado; "ver mais" abre todos.
  const restoPlanos = Math.max(conta.total - (entradaInvalida ? 0 : entrada), 0);
  // Prazo (21/12/2026): os planos vao ate onde a ultima parcela cabe no
  // prazo do gestor (meses), qualquer que seja a frequencia.
  const dataLimite = dataLimitePrazo(hoje, prazoMeses);
  const maxPlanos = Math.max(
    1,
    Math.min(
      MAX_PARCELAS_LISTA,
      Math.floor(restoPlanos / PARCELA_MINIMA),
      parcelasNoPrazo(primeiraData, periodicidade, dataLimite),
    ),
  );
  const planos = useMemo(() => {
    const ns = Array.from({ length: maxPlanos }, (_, i) => i + 1);
    if (nManual !== null && nManual > maxPlanos) ns.push(nManual);
    return ns.map((n) => {
      const valores = dividirEmParcelas(restoPlanos, n);
      // Acrescimo do plano (plano longo: todas as parcelas), so para mostrar.
      const comAcrescimo = aplicarAcrescimo(
        [
          { numero: 1, valor: 0, data: hoje },
          ...valores.map((v, k) => ({
            numero: k + 2,
            valor: v,
            data: dataDaParcela(primeiraData, k, periodicidade),
          })),
        ],
        regraAcrescimo,
      );
      const acrescimo = comAcrescimo.reduce((s, p) => s + p.multa + p.juros, 0);
      return {
        n,
        valor: valores[0] ?? 0,
        acrescimo: Math.round(acrescimo * 100) / 100,
        ultima: dataDaParcela(primeiraData, n - 1, periodicidade),
      };
    });
  }, [maxPlanos, nManual, restoPlanos, primeiraData, periodicidade, hoje, regraAcrescimo]);
  // Plano marcado acima do possivel (entrada maior, desconto): cai no maior.
  useEffect(() => {
    if (nParcelas > maxPlanos && nParcelas !== nManual) setNParcelas(maxPlanos);
  }, [nParcelas, maxPlanos, nManual]);
  // Acordo por venda (17/12): com mais de uma venda a lista ja abre, cada
  // venda em bloco proprio com o circulo que marca a venda inteira.
  const vendas = useMemo(() => vendasDosTitulos(titulosDaLoja), [titulosDaLoja]);
  // Duas etapas (22/12, usuario): 1 = titulos (a mesma do acordo), 2 = a
  // proposta. A pergunta dos titulos a vencer sai ao passar da 1.
  const [etapa, setEtapa] = useState<1 | 2>(1);
  const corpoRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    corpoRef.current?.scrollTo({ top: 0 });
  }, [etapa]);
  const [aVencerAberto, setAVencerAberto] = useState(false);
  const [aVencerConfirmados, setAVencerConfirmados] = useState<Set<number>>(
    () => new Set(),
  );
  const marcados = titulosDaLoja.filter((t) => selecionados.has(t.collectionId));
  const aVencerMarcados = marcados.filter((t) => !t.vencido);
  const continuar = () => {
    if (marcados.length === 0) return;
    if (aVencerMarcados.some((t) => !aVencerConfirmados.has(t.collectionId))) {
      setAVencerAberto(true);
      return;
    }
    setEtapa(2);
  };
  const vendasMarcadas = vendas.filter((v) =>
    v.titulos.some((t) => selecionados.has(t.collectionId)),
  ).length;
  const [verDatas, setVerDatas] = useState(false);
  // Leva o plano marcado para a vista (ao usar o + / −).
  // So quando o numero MUDA (ao abrir, nao: escondia o total no topo).
  const planoMarcadoRef = useRef<HTMLButtonElement | null>(null);
  const nParcelasAntes = useRef(nParcelas);
  useEffect(() => {
    if (nParcelasAntes.current === nParcelas) return;
    nParcelasAntes.current = nParcelas;
    planoMarcadoRef.current?.scrollIntoView({ block: "nearest" });
  }, [nParcelas]);

  const cronograma = useMemo(
    () =>
      conta.total > 0 && !entradaInvalida
        ? montarCronograma({
            total: conta.total,
            entrada,
            nParcelas,
            periodicidade,
            primeiraData,
            hoje,
            valorFixo: parcelaFixa,
          })
        : [],
    [conta.total, entrada, entradaInvalida, nParcelas, periodicidade, primeiraData, hoje, parcelaFixa],
  );
  // O que o cliente paga: base + acrescimo de parcelamento (07/12). O
  // cronograma acima (base) e o que segue para o Fazer acordo.
  const cronogramaFinal = useMemo(() => {
    const ac = aplicarAcrescimo(cronograma, regraAcrescimo);
    return cronograma.map((p, i) => ({
      ...p,
      valor: ac[i].valor,
      acrescimo: Math.round((ac[i].multa + ac[i].juros) * 100) / 100,
    }));
  }, [cronograma, regraAcrescimo]);
  const acrescimoTotal =
    Math.round(cronogramaFinal.reduce((s, p) => s + p.acrescimo, 0) * 100) / 100;
  const totalComAcrescimo = Math.round((conta.total + acrescimoTotal) * 100) / 100;
  const demais = cronogramaFinal.filter((p) => !p.entrada);
  const valoresDemais = Array.from(new Set(demais.map((p) => p.valor)));
  // Quantas parcelas o cronograma tem de fato (com valor fixo, sai da conta).
  const nDemais = demais.length;
  // Prazo (21/12/2026): passou, o Fazer acordo abre nas parcelas para pedir
  // ao gestor. Aqui so avisa.
  const ultimaDemais = demais[nDemais - 1];
  const prazoExcede = !isGestor && !!ultimaDemais && ultimaDemais.data > dataLimite;

  const textoCliente = useMemo(() => {
    if (cronograma.length === 0) return "";
    const ultima = demais[demais.length - 1];
    const linhas = [
      `Proposta de acordo – ${client.client}`,
      `Total: ${formatCurrency(totalComAcrescimo)}${conta.descontoValor > 0 ? ` (com ${formatCurrency(conta.descontoValor)} de desconto na multa e juros)` : ""}`,
      acrescimoTotal > 0
        ? `Inclui ${formatCurrency(acrescimoTotal)} de multa e juros do parcelamento (plano de ${regraAcrescimo.aPartirParcela} parcelas ou mais).`
        : "",
      `Entrada hoje: ${formatCurrency(entrada)}`,
      `+ ${nDemais > 1 ? `${nDemais} parcelas ${PLURAL[periodicidade]}` : "1 parcela"} de ${formatCurrency(demais[0]?.valor ?? 0)}${valoresDemais.length > 1 ? ` (a última de ${formatCurrency(ultima.valor)})` : ""}`,
      `1ª parcela em ${formatDate(primeiraData)}${ultima && nDemais > 1 ? `, última em ${formatDate(ultima.data)}` : ""}.`,
      `Valores válidos para hoje (${formatDate(hoje)}).`,
    ];
    return linhas.filter(Boolean).join("\n");
  }, [cronograma, demais, valoresDemais, client.client, conta, entrada, nDemais, periodicidade, primeiraData, hoje, acrescimoTotal, totalComAcrescimo, regraAcrescimo.aPartirParcela]);

  const telefoneCliente = (client.mobile || client.phone || "").replace(/\D/g, "");
  // PDF da proposta (padrao 07/12: Simulacao, Extrato e Acordo) -- o mesmo
  // "Resumo do Acordo" informativo do Fazer acordo, com os valores finais
  // (acrescimo de parcelamento incluido).
  const gerarPdfProposta = async () => {
    const pdf = await gerarResumoAcordoPdf({
      devedor: { nome: client.client, documento: client.document },
      empresa: resolverCredorAcordo(cadastroCredor, loja || null),
      totalNegociado: totalComAcrescimo,
      parcelas: cronogramaFinal.map((p) => ({
        numero: p.numero,
        valor: p.valor,
        data: p.data,
      })),
      formaPagamentoParcelas: "",
      pixCopiaECola: "",
    });
    return { blob: pdf.output("blob"), nomeArquivo: nomeArquivoResumoAcordo(client.client) };
  };

  const fechar = () => {
    if (!onFecharAcordo || cronograma.length === 0) return;
    onFecharAcordo({
      loja,
      titulos: Array.from(selecionados),
      aVencerConfirmados: Array.from(aVencerConfirmados),
      dataEditada,
      descontoPercentual: desconto,
      descontoBase,
      periodicidade,
      // Tudo escolhido aqui: o Fazer acordo abre na forma de pagamento. Acima
      // do maximo, abre na etapa do desconto, onde se pede a liberacao.
      // Sem isso, o acordo abre nas parcelas, ja preenchido (22/12, usuario).
      pedirLiberacao: descontoExcede,
      parcelaFixa: parcelaFixa > 0 ? parcelaFixa : undefined,
      parcelas: cronograma.map((p) => ({
        numero: p.numero,
        valor: p.valor,
        data: p.data,
      })),
    });
  };

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);


  return (
    <div
      className="fixed inset-0 z-[60] flex items-stretch sm:items-center justify-center bg-black/50 sm:p-4"
      onClick={onClose}
    >
      <div
        className={`relative w-full ${etapa === 1 ? "max-w-4xl" : "max-w-6xl"} h-[100dvh] sm:h-auto sm:max-h-[90vh] flex flex-col sm:rounded-2xl bg-white dark:bg-dark-bg-secondary shadow-xl`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecalho */}
        <div className="flex items-start justify-between gap-3 border-b border-gray-200 dark:border-dark-border px-4 sm:px-6 py-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base sm:text-lg font-semibold text-gray-900 dark:text-dark-text">
              <Calculator className="h-5 w-5 text-amber-600" />
              Simular acordo
              <span className="rounded-full border border-dashed border-amber-500 bg-amber-50 dark:bg-amber-900/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                Simulação · nada é gravado
              </span>
            </div>
            <div className="truncate text-xs text-gray-500 dark:text-dark-text-secondary">
              {client.client} · mostre ao cliente; se ele topar, feche o acordo
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-dark-bg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-4 pt-4 md:px-6">
          {(["Títulos", "Proposta"] as const).map((nome, i) => (
            <React.Fragment key={nome}>
              {i > 0 && <span className="h-px flex-1 bg-gray-200 dark:bg-dark-border" />}
              <span
                aria-current={etapa === i + 1 ? "step" : undefined}
                className={`flex shrink-0 items-center gap-1 text-[11px] font-bold ${etapa === i + 1 ? "text-amber-700 dark:text-amber-300" : "text-gray-500 dark:text-dark-text-secondary"}`}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${etapa === i + 1 ? "bg-amber-600 text-white" : "bg-gray-100 dark:bg-dark-bg-tertiary"}`}
                >
                  {i + 1}
                </span>
                {nome}
              </span>
            </React.Fragment>
          ))}
        </div>

        {etapa === 1 && (
          <div className="flex-1 space-y-4 overflow-y-auto minimal-scrollbar px-4 py-4 md:px-6">
            <AvisoOutroAcordo
              quantidade={outrosAcordos.acordos.length}
              vendas={outrosAcordos.vendasEmAcordo}
            />
            <EscolhaTitulosAcordo
              lojas={lojas}
              loja={loja}
              onTrocarLoja={trocarLoja}
              titulos={titulosDaLoja}
              vendas={vendas}
              selecionados={selecionados}
              onSelecionar={setSelecionados}
            />
          </div>
        )}
        {etapa === 2 && (
        <div ref={corpoRef} className="flex-1 overflow-y-auto minimal-scrollbar px-4 md:px-6 py-4 md:grid md:grid-cols-2 md:gap-4 md:items-start space-y-4 md:space-y-0">
          {/* Mesmo desenho da etapa Parcelas do acordo (22/12): total no topo
              e um bloco para cada assunto. */}
          <div className="md:col-span-2">
            <div className="flex flex-wrap items-baseline gap-x-3">
            <div className="text-sm font-medium text-gray-500 dark:text-dark-text-secondary">
              Total do acordo
            </div>
            <div className="text-3xl font-extrabold tracking-tight tabular-nums text-gray-900 dark:text-dark-text">
              {formatCurrency(totalComAcrescimo)}
            </div>
            </div>
            <button
              type="button"
              onClick={() => setEtapa(1)}
              title="Voltar à escolha dos títulos"
              className="mt-1 inline-flex items-center gap-1 text-left text-xs text-gray-600 dark:text-dark-text-secondary"
            >
              {vendas.length > 1 && `${vendasMarcadas} de ${vendas.length} vendas · `}
              {selecionados.size} {selecionados.size === 1 ? "parcela" : "parcelas"} ·{" "}
              {formatCurrency(conta.saldo)} + {formatCurrency(conta.encargos)} de multa e juros
              {conta.descontoValor > 0 && (
                <span className="text-green-700 dark:text-green-400">
                  {" "}− {formatCurrency(conta.descontoValor)}
                </span>
              )}
              {acrescimoTotal > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {" "}+ {formatCurrency(acrescimoTotal)} do parcelamento
                </span>
              )}
              <Pencil className="h-3 w-3 shrink-0" />
            </button>
          </div>

          {/* Coluna 1 (no computador): desconto, entrada e datas */}
          <div className="space-y-4">
          {/* Desconto: botoes + "Outro" */}
          <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                Desconto na multa e juros
              </div>
              <span className="text-[11px] text-gray-500 dark:text-dark-text-secondary">
                {isGestor
                  ? "sem limite"
                  : liberado != null && liberado >= descontoMax
                    ? `até ${descontoMax}% (liberado pelo gestor)`
                    : descontoMax <= 0
                      ? "só com autorização"
                      : `até ${descontoMax}%`}
              </span>
            </div>
            <div
              className="mt-1.5 grid gap-1 rounded-xl border border-gray-200 bg-gray-100 dark:border-dark-border dark:bg-dark-bg-tertiary p-1"
              style={{
                gridTemplateColumns: `repeat(${opcoesDesconto.length + 1}, minmax(0, 1fr))`,
              }}
            >
              {opcoesDesconto.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setDescontoInput(String(d));
                    setOutroAberto(false);
                  }}
                  className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                    !mostrarOutro && Math.abs(desconto - d) < 0.001
                      ? "bg-white dark:bg-dark-bg-secondary text-green-700 dark:text-green-400 shadow-sm"
                      : "text-gray-600 dark:text-dark-text-secondary"
                  }`}
                >
                  {d === 0 ? "Sem" : `${String(d).replace(".", ",")}%`}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setOutroAberto(true)}
                className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                  mostrarOutro
                    ? "bg-white dark:bg-dark-bg-secondary text-green-700 dark:text-green-400 shadow-sm"
                    : "text-gray-600 dark:text-dark-text-secondary"
                }`}
              >
                {!isGestor && descontoMax <= 0 ? "Pedir desconto" : "Outro"}
              </button>
            </div>
            {mostrarOutro && (
              <div className="relative mt-1.5">
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label="Desconto em %"
                  value={descontoInput}
                  onChange={(e) => setDescontoInput(limitarDuasCasas(e.target.value))}
                  className={`${inputClass} pr-8 py-2.5 text-base font-semibold tabular-nums ${descontoExcede ? "border-amber-400" : ""}`}
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400">
                  %
                </span>
              </div>
            )}
            {descontoExcede && (
              <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                Passa do seu máximo ({descontoMax}%). Para fechar com este
                desconto, peça a liberação ao gestor (botão embaixo).
              </p>
            )}
          </div>

          {/* Entrada: o unico campo digitado */}
          <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
            <label
              htmlFor="simular-entrada"
              className="text-sm font-semibold text-gray-800 dark:text-dark-text"
            >
              Entrada hoje
            </label>
            <div className="relative mt-1.5">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-lg text-gray-400">
                R$
              </span>
              <input
                id="simular-entrada"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={entradaInput ?? ""}
                placeholder="0,00"
                onChange={(e) => setEntradaInput(e.target.value)}
                className={`${inputClass} pl-10 py-3 text-xl font-semibold tabular-nums`}
              />
            </div>
            {conta.total > 0 && entradaInput !== "" && entradaInvalida && (
              <p className="mt-1 text-xs text-red-600">
                A entrada precisa ser maior que zero e menor que o total.
              </p>
            )}
          </div>

          {/* Datas (01/12): um cartao so -- 1a e ultima parcela; tocar na
              data abre o calendario; o cronograma abre embaixo. */}
          {conta.total > 0 && (
            <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                  Datas das parcelas
                </div>
                {cronograma.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setVerDatas(true)}
                    className="inline-flex items-center gap-0.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-300"
                  >
                    {demais.length > 1 ? `Ver as ${demais.length} datas` : "Ver a data"}
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary">1ª parcela em</div>
                  <div className="mt-1 [&>button]:h-12 [&>button]:bg-white dark:[&>button]:bg-dark-bg max-sm:[&_span_span]:hidden">
                    <SeletorData
                      campo
                      valor={primeiraData}
                      min={hoje}
                      titulo="Data da 1ª parcela"
                      ariaLabel="Mudar a data da 1ª parcela"
                      destaques={demais.map((p) => p.data)}
                      onChange={(d) => {
                        setPrimeiraData(d);
                        setDataEditada(true);
                      }}
                    />
                  </div>
                </div>
                {demais.length > 1 && (
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary">Última em</div>
                    <div className="mt-1 flex h-12 items-center text-sm tabular-nums text-gray-900 dark:text-dark-text">
                      {formatDate(demais[demais.length - 1].data)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          </div>

          {/* Coluna 2 (no computador): como paga, planos */}
          <div className="space-y-4">
          {/* Frequencia + planos */}
          <div className="rounded-2xl border border-gray-100 bg-gray-50 p-3.5 dark:border-dark-border dark:bg-dark-bg-secondary">
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-sm font-semibold text-gray-800 dark:text-dark-text">
                Como paga o resto
              </div>
              {entrada > 0 && entrada < totalComAcrescimo && (
                <strong className="text-sm tabular-nums text-gray-900 dark:text-dark-text">
                  {formatCurrency(totalComAcrescimo - entrada)}
                </strong>
              )}
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1 rounded-xl border border-gray-200 bg-gray-100 dark:border-dark-border dark:bg-dark-bg-tertiary p-1">
              {PERIODICIDADES.map((p) => (
                <button
                  key={p.valor}
                  type="button"
                  onClick={() => escolherPeriodicidade(p.valor)}
                  className={`rounded-lg py-2.5 md:py-2 text-sm font-medium transition-colors ${
                    periodicidade === p.valor
                      ? "bg-white dark:bg-dark-bg-secondary text-gray-900 dark:text-dark-text shadow-sm"
                      : "text-gray-600 dark:text-dark-text-secondary"
                  }`}
                >
                  {p.rotulo}
                </button>
              ))}
            </div>

            {/* Valor fixo da parcela (21/12/2026): mesmo campo do Fazer
                acordo -- todas iguais, a ultima com o que sobra. */}
            {conta.total > 0 && (
              <div className="mt-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col items-start">
                    <label
                    htmlFor="simular-parcela-fixa"
                    className="text-xs font-medium text-gray-500 dark:text-dark-text-secondary"
                  >
                    Ou valor fixo por parcela
                  </label>
                    {parcelaFixaInput && (
                    <button
                      type="button"
                      onClick={() => setParcelaFixaInput("")}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700"
                    >
                      voltar aos planos
                    </button>
                    )}
                  </div>
                  <div className="relative w-40 shrink-0">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">
                    R$
                  </span>
                  <input
                    id="simular-parcela-fixa"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="opcional"
                    value={parcelaFixaInput}
                    onChange={(e) => setParcelaFixaInput(e.target.value)}
                    className={`${inputClass} pl-10 py-2 text-base font-semibold tabular-nums`}
                  />
                </div>
                </div>
                {parcelaFixaExcede && (
                  <p className="mt-1 text-xs text-red-600">
                    Daria {valoresParcelaFixa.length} parcelas (máximo {MAX_PARCELAS_VALOR_FIXO}). Aumente o valor.
                  </p>
                )}
              </div>
            )}

            {conta.total > 0 && parcelaFixa > 0 && !entradaInvalida ? (
              <div className="mt-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm dark:border-blue-900/40 dark:bg-blue-900/20">
                {(() => {
                  const n = valoresParcelaFixa.length;
                  const ultima = valoresParcelaFixa[n - 1] ?? 0;
                  const quebrada = Math.abs(ultima - parcelaFixa) >= 0.005;
                  const iguais = quebrada ? n - 1 : n;
                  return (
                    <>
                      <strong className="block tabular-nums text-gray-900 dark:text-dark-text">
                        {iguais > 0 && `${iguais}× ${formatCurrency(parcelaFixa)}`}
                        {quebrada && `${iguais > 0 ? " + " : ""}1× ${formatCurrency(ultima)}`}
                      </strong>
                      <span className="text-xs text-gray-600 dark:text-dark-text-secondary">
                        {n} parcela{n > 1 ? "s" : ""} · última em {formatDate(ultimaDemais?.data ?? null)}
                      </span>
                      {/* Aviso, nao trava (decisao do usuario, 21/12). */}
                      {quebrada && iguais > 0 && (
                        <span className="mt-1 block text-xs font-medium text-amber-700 dark:text-amber-400">
                          A última parcela fica menor ({formatCurrency(ultima)}): é o que sobra da divisão.
                        </span>
                      )}
                    </>
                  );
                })()}
              </div>
            ) : conta.total > 0 && (
              <div className="mt-2">
                {/* Todos os planos numa lista com rolagem propria (~4 a
                    vista): ver mais nao muda a altura do modal (01/12). */}
                <div className="rounded-xl border border-gray-200 bg-white dark:border-dark-border dark:bg-dark-bg-secondary overflow-hidden">
                  {/* Lista no padrao do Receber pagamento (03/12): linhas baixas com
                      divisoria, altura fixa e seta de "tem mais" no lugar do aviso. */}
                  <ListaRolavel className="divide-y divide-gray-100 dark:divide-dark-border max-h-[38vh] md:max-h-[9.5rem]">
                    {planos.map((pl) => {
                      const on = pl.n === nParcelas;
                      return (
                        <li key={pl.n}>
                          <button
                            ref={on ? planoMarcadoRef : undefined}
                            type="button"
                            onClick={() => setNParcelas(pl.n)}
                            aria-pressed={on}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 md:py-2 text-left text-sm transition-colors ${
                              on
                                ? "bg-amber-50 dark:bg-amber-900/20"
                                : "hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                            }`}
                          >
                            <span
                              className={`h-4 w-4 shrink-0 rounded-full border-2 ${on ? "border-amber-600 bg-amber-600 ring-2 ring-white ring-inset dark:ring-dark-bg" : "border-gray-300 dark:border-dark-border"}`}
                            />
                            <span className="flex-1 min-w-0">
                              <strong className="block tabular-nums text-gray-900 dark:text-dark-text">
                                {pl.n}× {formatCurrency(pl.valor)}
                              </strong>
                              {/* Acrescimo do parcelamento embaixo do valor (07/12). */}
                              {pl.acrescimo > 0 && (
                                <span className="block text-[11px] leading-tight text-amber-700 dark:text-amber-400">
                                  + {formatCurrency(pl.acrescimo)} de multa e juros do parcelamento
                                </span>
                              )}
                            </span>
                            <span className="text-xs text-gray-500 dark:text-dark-text-secondary whitespace-nowrap">
                              até {formatDate(pl.ultima)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ListaRolavel>
                </div>
                <p className="mt-1.5 text-[11px] text-gray-500 dark:text-dark-text-secondary">
                  Parcela mínima de {formatCurrency(PARCELA_MINIMA)} · prazo de até {prazoMeses} meses (última até {formatDate(dataLimite)}).
                  {regraAcrescimo.multaPercentual + regraAcrescimo.jurosPercentualAm > 0 &&
                    ` Plano de ${regraAcrescimo.aPartirParcela} parcelas ou mais tem multa e juros do parcelamento em todas.`}
                </p>
                {/* Todos escolhem (21/12/2026), igual ao Fazer acordo. */}
                <div className="mt-1.5">
                  <OutraQuantidadeParcelas
                    atual={nParcelas}
                    limitePadrao={maxPlanos}
                    onEscolher={(n) => {
                      setNManual(n);
                      setNParcelas(n);
                    }}
                    gestor={isGestor}
                    restante={restoPlanos}
                    parcelaMinima={PARCELA_MINIMA}
                  />
                </div>
              </div>
            )}
            {/* Prazo (21/12/2026): so avisa; o Fazer acordo pede ao gestor. */}
            {prazoExcede && (
              <p className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
                A última parcela ({formatDate(ultimaDemais?.data ?? null)}) passa do
                prazo de {prazoMeses} meses. Ao fechar o acordo, peça o prazo ao
                gestor (ou aumente o valor, ou mude a frequência).
              </p>
            )}
          </div>

          </div>
        </div>
        )}
        {etapa === 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 dark:border-dark-border md:px-6 md:py-3">
            <div className="text-sm text-gray-800 dark:text-dark-text">
              {vendas.length > 1 && `${vendasMarcadas} de ${vendas.length} vendas · `}
              {marcados.length} {marcados.length === 1 ? "parcela" : "parcelas"} ·{" "}
              <strong className="tabular-nums">{formatCurrency(conta.saldo)}</strong>
              {aVencerMarcados.length > 0 && (
                <span className="text-gray-500 dark:text-dark-text-secondary">
                  {" "}({aVencerMarcados.length} a vencer)
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={continuar}
              disabled={marcados.length === 0}
              className="h-12 w-full rounded-xl bg-amber-600 text-base font-semibold text-white hover:bg-amber-700 disabled:opacity-40 sm:w-auto sm:px-12"
            >
              Continuar
            </button>
          </div>
        )}
        {aVencerAberto && (
          <AvisoTitulosAVencer
            aVencer={aVencerMarcados}
            temVencido={marcados.length > aVencerMarcados.length}
            onRevisar={() => setAVencerAberto(false)}
            onSoVencidos={() => {
              setSelecionados(
                new Set(marcados.filter((t) => t.vencido).map((t) => t.collectionId)),
              );
              setAVencerAberto(false);
              setEtapa(2);
            }}
            onIncluir={() => {
              setAVencerConfirmados(new Set(aVencerMarcados.map((t) => t.collectionId)));
              setAVencerAberto(false);
              setEtapa(2);
            }}
          />
        )}
        {etapa === 2 && (
        <>
            {/* Rodape fixo: o resultado junto do botao */}
            <div className="border-t border-gray-200 dark:border-dark-border px-4 md:px-6 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:py-3 md:flex md:items-center md:justify-between md:gap-4">
              <div className="mb-2 md:mb-0 text-sm text-gray-800 dark:text-dark-text">
                {cronograma.length > 0 ? (
                  <>
                    <strong className="tabular-nums">{formatCurrency(entrada)}</strong> hoje +{" "}
                    <strong className="tabular-nums">
                      {nDemais}× {formatCurrency(demais[0]?.valor ?? 0)}
                    </strong>{" "}
                    <span className="text-gray-500">
                      {nDemais > 1 ? PLURAL[periodicidade] : ""}
                    </span>
                    {acrescimoTotal > 0 && (
                      <span className="block text-xs text-amber-700 dark:text-amber-400">
                        + {formatCurrency(acrescimoTotal)} de multa e juros do parcelamento · total{" "}
                        {formatCurrency(totalComAcrescimo)}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-gray-500">
                    {conta.total > 0
                      ? "Digite a entrada para fechar o acordo."
                      : "Marque ao menos um título."}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEtapa(1)}
                  className="h-12 shrink-0 rounded-xl border border-gray-200 px-4 text-base font-semibold text-gray-700 hover:bg-gray-50 dark:border-dark-border dark:text-dark-text dark:hover:bg-dark-bg-tertiary"
                >
                  Voltar
                </button>
                {/* Padrao PDF (07/12): baixar + WhatsApp com PDF e texto. */}
                <BaixarPdf
                  aparencia="quadrado"
                  gerar={gerarPdfProposta}
                  disabled={!textoCliente}
                />
                <EnviarPdfWhatsApp
                  aparencia="quadrado"
                  gerar={gerarPdfProposta}
                  telefone={telefoneCliente}
                  texto={textoCliente}
                  disabled={!textoCliente}
                />
                {onFecharAcordo && (
                  <button
                    type="button"
                    onClick={fechar}
                    disabled={cronograma.length === 0}
                    className="flex-1 md:flex-none md:px-8 h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 text-base font-semibold text-white hover:bg-amber-700 active:bg-amber-700 disabled:opacity-40"
                  >
                    <Handshake className="h-5 w-5" />
                    {descontoExcede
                      ? "Pedir liberação"
                      : "Seguir para o acordo"}
                  </button>
                )}
              </div>
            </div>
        {/* Datas do plano: janela por cima do proprio modal, no padrao do
            Receber pagamento (03/12). Abrir no lugar fazia o modal crescer. */}
        {verDatas && cronograma.length > 0 && (
          <JanelaSobreModal tituloId="datas-plano-titulo">
            <div className="flex max-h-full w-full max-w-sm flex-col rounded-2xl bg-white shadow-2xl dark:bg-dark-bg-secondary">
              <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3 dark:border-dark-border">
                <h3
                  id="datas-plano-titulo"
                  className="text-base font-semibold text-gray-900 dark:text-dark-text"
                >
                  Datas do plano
                </h3>
                <button
                  type="button"
                  onClick={() => setVerDatas(false)}
                  aria-label="Fechar"
                  className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-dark-bg-tertiary"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="p-4">
                <div className="rounded-xl border border-gray-200 dark:border-dark-border overflow-hidden">
                  <ListaRolavel className="divide-y divide-gray-100 dark:divide-dark-border max-h-[50vh] md:max-h-[22rem] text-sm">
                    {cronogramaFinal.map((p) => (
                      <li
                        key={p.numero}
                        className="flex items-center justify-between px-3 py-2"
                      >
                        <span className="text-gray-600 dark:text-dark-text-secondary">
                          <span className="inline-block w-14 font-medium text-gray-800 dark:text-dark-text">
                            {p.entrada ? "Entrada" : `${p.numero - 1}ª`}
                          </span>
                          {formatDate(p.data)}
                        </span>
                        <span className="text-right tabular-nums font-medium text-gray-900 dark:text-dark-text">
                          {formatCurrency(p.valor)}
                          {p.acrescimo > 0 && (
                            <span className="block text-[11px] font-normal text-amber-700 dark:text-amber-400">
                              inclui {formatCurrency(p.acrescimo)} de multa e juros
                            </span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ListaRolavel>
                </div>
              </div>
            </div>
          </JanelaSobreModal>
        )}
        </>
        )}
      </div>
    </div>
  );
};

export default SimularAcordoModal;
