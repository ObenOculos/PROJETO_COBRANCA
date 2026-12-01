import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight, Pencil } from "lucide-react";
import { todayLocalStr } from "../../config/visitStatus";
import { formatDate } from "../../utils/formatters";

// Seletor de data proprio (01/12): o calendario nativo do navegador destoava
// do resto da tela. Datas sempre YYYY-MM-DD no fuso local (CLAUDE.md).
// Computador: calendario flutuante junto do botao. Celular: folha que sobe
// de baixo. Fica num portal (fixed) para nao ser cortado pela rolagem do
// modal.
// Modo "campo" (etapa 1 do calendario padrao): botao com cara de campo de
// formulario, largura toda, para substituir os <input type="date"> soltos.

const MESES = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
const SEMANA_CURTA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

const diaDaSemana = (d: string) => {
  const [y, m, dd] = d.split("-").map(Number);
  return SEMANA_CURTA[new Date(y, m - 1, dd).getDay()];
};

const ymd = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

const LARGURA = 264;

const SeletorData: React.FC<{
  valor: string;
  onChange: (v: string) => void;
  min?: string;
  max?: string;
  /** Datas marcadas com um ponto (ex.: as parcelas do acordo). */
  destaques?: string[];
  /** Titulo do calendario (ex.: "1ª parcela"). */
  titulo?: string;
  /** Texto da legenda do ponto ambar (padrao: "Datas das parcelas"). */
  legendaDestaques?: string;
  ariaLabel?: string;
  className?: string;
  /** Visual de campo de formulario (largura toda, icone, dia da semana). */
  campo?: boolean;
  /** Campo menor (listas e linhas apertadas). So vale com `campo`. */
  compacto?: boolean;
  placeholder?: string;
  id?: string;
}> = ({
  valor,
  onChange,
  min,
  max,
  destaques,
  titulo,
  legendaDestaques,
  ariaLabel,
  className,
  campo,
  compacto,
  placeholder,
  id,
}) => {
  const hoje = todayLocalStr();
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState(() => {
    const [y, m] = (valor || hoje).split("-").map(Number);
    return { y, m: m - 1 };
  });
  const botaoRef = useRef<HTMLButtonElement | null>(null);
  const painelRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const celular = typeof window !== "undefined" && window.innerWidth < 640;

  const abrir = () => {
    const [y, m] = (valor || hoje).split("-").map(Number);
    setMes({ y, m: m - 1 });
    setAberto(true);
  };

  // Posicao no computador: embaixo do botao, alinhado a direita (campo:
  // a esquerda); sem espaco embaixo, abre em cima.
  useLayoutEffect(() => {
    if (!aberto || celular || !botaoRef.current) return;
    const r = botaoRef.current.getBoundingClientRect();
    const altura = painelRef.current?.offsetHeight ?? 360;
    const left = Math.min(
      Math.max(8, campo ? r.left : r.right - LARGURA),
      window.innerWidth - LARGURA - 8,
    );
    const embaixo = r.bottom + 8;
    const top =
      embaixo + altura > window.innerHeight - 8
        ? Math.max(8, r.top - altura - 8)
        : embaixo;
    setPos({ top, left });
  }, [aberto, celular, mes, campo]);

  useEffect(() => {
    if (!aberto) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setAberto(false);
      }
    };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, [aberto]);

  const marcados = useMemo(() => new Set(destaques ?? []), [destaques]);

  const dias = useMemo(() => {
    const inicio = new Date(mes.y, mes.m, 1).getDay();
    const total = new Date(mes.y, mes.m + 1, 0).getDate();
    const lista: (string | null)[] = Array.from({ length: inicio }, () => null);
    for (let d = 1; d <= total; d++) lista.push(ymd(mes.y, mes.m, d));
    // Sempre 6 linhas (42 casas): o calendario nao muda de altura entre
    // meses de 4, 5 ou 6 semanas.
    while (lista.length < 42) lista.push(null);
    return lista;
  }, [mes]);

  const mudarMes = (delta: number) =>
    setMes(({ y, m }) => {
      const n = m + delta;
      return { y: y + Math.floor(n / 12), m: ((n % 12) + 12) % 12 };
    });
  const mesAnteriorBloqueado =
    !!min && ymd(mes.y, mes.m, 1) <= min.slice(0, 8) + "01";
  const mesSeguinteBloqueado =
    !!max && ymd(mes.y, mes.m, 1) >= max.slice(0, 8) + "01";
  const hojePermitido = (!min || hoje >= min) && (!max || hoje <= max);

  const escolher = (d: string) => {
    onChange(d);
    setAberto(false);
  };

  const painel = (
    <div
      ref={painelRef}
      role="dialog"
      aria-label={titulo ?? "Escolher data"}
      onClick={(e) => e.stopPropagation()}
      className={
        celular
          ? "fixed inset-x-0 bottom-0 z-[131] rounded-t-2xl bg-white dark:bg-dark-bg-secondary px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl"
          : "fixed z-[131] rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary p-2.5 shadow-xl"
      }
      style={celular ? undefined : { width: LARGURA, top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
    >
      {celular && (
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-gray-300 dark:bg-dark-border" />
      )}
      {titulo && (
        <div className="mb-0.5 text-[11px] font-semibold text-gray-500 dark:text-dark-text-secondary">
          {titulo}
        </div>
      )}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => mudarMes(-1)}
          disabled={mesAnteriorBloqueado}
          aria-label="Mês anterior"
          className="flex h-7 w-7 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 disabled:opacity-30 dark:text-dark-text-secondary dark:hover:bg-dark-bg"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="text-sm font-semibold text-gray-900 dark:text-dark-text">
          {MESES[mes.m]} <span className="text-gray-400">{mes.y}</span>
        </div>
        <button
          type="button"
          onClick={() => mudarMes(1)}
          disabled={mesSeguinteBloqueado}
          aria-label="Próximo mês"
          className="flex h-7 w-7 items-center justify-center rounded-full text-gray-600 hover:bg-gray-100 disabled:opacity-30 dark:text-dark-text-secondary dark:hover:bg-dark-bg"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-1 grid grid-cols-7 text-center text-[10px] font-semibold text-gray-400">
        {SEMANA.map((s, i) => (
          <div key={i} className="py-0.5">
            {s}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {dias.map((d, i) => {
          // Casa vazia com a mesma altura do dia: senao a linha toda vazia
          // (fim de mes curto) some e o calendario muda de tamanho.
          if (!d) return <div key={i} className="h-10 sm:h-8" />;
          const bloqueado = (!!min && d < min) || (!!max && d > max);
          const escolhido = d === valor;
          const ehHoje = d === hoje;
          return (
            <div key={d} className="flex justify-center">
              <button
                type="button"
                disabled={bloqueado}
                onClick={() => escolher(d)}
                aria-label={formatDate(d)}
                aria-pressed={escolhido}
                className={`relative flex h-10 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-full text-sm sm:text-[13px] tabular-nums transition-colors ${
                  escolhido
                    ? "bg-indigo-600 font-bold text-white shadow-sm"
                    : bloqueado
                      ? "text-gray-300 dark:text-gray-600"
                      : "text-gray-800 hover:bg-indigo-50 dark:text-dark-text dark:hover:bg-dark-bg"
                } ${ehHoje && !escolhido ? "ring-1 ring-inset ring-indigo-300 font-semibold" : ""}`}
              >
                {Number(d.slice(8))}
                {marcados.has(d) && !escolhido && (
                  <span className="absolute bottom-1 sm:bottom-0.5 h-1 w-1 rounded-full bg-amber-500" />
                )}
              </button>
            </div>
          );
        })}
      </div>
      {(destaques?.length ?? 0) > 0 && (
        <div className="mt-1.5 flex items-center gap-1.5 border-t border-gray-100 dark:border-dark-border pt-1.5 text-[10px] text-gray-500 dark:text-dark-text-secondary">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          {legendaDestaques ?? "Datas das parcelas"}
        </div>
      )}
      {campo && hojePermitido && valor !== hoje && (
        <div className="mt-1.5 flex justify-end border-t border-gray-100 dark:border-dark-border pt-1.5">
          <button
            type="button"
            onClick={() => escolher(hoje)}
            className="rounded-md px-2 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-dark-bg"
          >
            Hoje
          </button>
        </div>
      )}
    </div>
  );

  const classeCampo = `flex w-full items-center gap-2 border border-gray-200 bg-gray-50 text-left tabular-nums text-gray-900 transition-colors hover:border-indigo-300 focus:outline-none focus:ring-2 focus:ring-indigo-200 dark:border-dark-border dark:bg-dark-bg-secondary dark:text-dark-text ${
    compacto ? "rounded-lg px-2.5 py-1.5 text-xs" : "rounded-xl px-3 py-2.5 text-sm"
  }`;

  return (
    <>
      <button
        ref={botaoRef}
        id={id}
        type="button"
        onClick={abrir}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        className={
          className ??
          (campo
            ? classeCampo
            : "inline-flex items-center gap-1.5 rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg-secondary px-3 py-2 text-base font-semibold tabular-nums text-gray-900 dark:text-dark-text hover:border-indigo-300")
        }
      >
        {campo ? (
          <>
            <Calendar
              className={`flex-shrink-0 text-gray-400 ${compacto ? "h-3.5 w-3.5" : "h-4 w-4"}`}
            />
            {valor ? (
              <span className="truncate">
                {formatDate(valor)}
                <span className="ml-1.5 text-gray-400">{diaDaSemana(valor)}</span>
              </span>
            ) : (
              <span className="truncate text-gray-400">
                {placeholder ?? "Escolher data"}
              </span>
            )}
          </>
        ) : (
          <>
            {valor ? formatDate(valor) : "Escolher"}
            <Pencil className="h-3.5 w-3.5 text-gray-400" />
          </>
        )}
      </button>
      {aberto &&
        createPortal(
          <>
            <div
              className={`fixed inset-0 z-[130] ${celular ? "bg-black/40" : ""}`}
              onClick={() => setAberto(false)}
            />
            {painel}
          </>,
          document.body,
        )}
    </>
  );
};

export default SeletorData;
