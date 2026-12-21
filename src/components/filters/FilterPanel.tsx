import React, { useEffect, useRef, useState } from "react";
import CampoData from "../common/CampoData";
import {
  CobradorOption,
  CobradorOptions,
} from "../common/CobradorOptions";
import {
  AlertCircle,
  Database,
  MapPin,
  Building,
  Award,
  CalendarPlus,
  Users,
  DollarSign,
  Calendar,
  CalendarRange,
  ClipboardList,
  CalendarCheck,
  Check,
  ChevronDown,
  Briefcase,
  Handshake,
} from "lucide-react";
import { VISIT_OUTCOME_OPTIONS } from "../../config/visitOutcomes";
import { VISIT_STATUS_OPTIONS } from "../../config/visitStatus";
import {
  FilterContext,
  FilterValues,
  FILTER_FIELDS,
  SITUACAO_OPTIONS,
  ACORDO_OPTIONS,
  ORIGEM_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  SelectOption,
  MONTHS_SHORT,
  periodYears,
} from "../../filters/filterConfig";

interface FilterPanelOptions {
  cities?: string[];
  /** Clientes por cidade: aparece ao lado do nome ("Crateús (120)"). */
  cityCounts?: Record<string, number>;
  neighborhoods?: string[];
  stores?: string[];
  /** Vendedores do Ciclone (Atribuicao). */
  vendedores?: string[];
  /** Clientes por vendedor ("Fulano (40)"). */
  vendedorCounts?: Record<string, number>;
  /** Cobradores selecionaveis (contexto de cobranca do gerente). */
  collectors?: CobradorOption[];
  /**
   * Values de situacao permitidos (faceting). Quando fornecido, o dropdown de
   * Situacao lista apenas essas opcoes (mais o valor atualmente selecionado).
   * Ausente = lista completa (comportamento dos contextos que nao facetam).
   */
  situacoes?: string[];
}

interface FilterPanelProps {
  /** Contexto da pagina; define quais campos e regras valem (filterConfig). */
  context: FilterContext;
  values: FilterValues;
  /** Recebe apenas o campo alterado; a pagina mescla no seu estado. */
  onChange: (patch: Partial<FilterValues>) => void;
  onClear: () => void;
  /** Fecha o painel (botao "Fechar" no mobile). */
  onClose?: () => void;
  options?: FilterPanelOptions;
  /** Valores de status de pagamento a ocultar (ex.: "cancelado" na Atribuicao). */
  excludePaymentStatus?: string[];
}

const labelClass =
  "text-xs font-medium text-gray-500 dark:text-dark-text-secondary flex items-center";
const selectClass =
  "w-full px-4 py-2 bg-gray-50 dark:bg-dark-bg border border-gray-100 dark:border-dark-border rounded-xl text-sm font-medium dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all";
const dateClass =
  "w-full px-3 py-2 bg-gray-50 dark:bg-dark-bg border border-gray-100 dark:border-dark-border rounded-xl text-sm font-medium dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500/50 transition-all";

const Field: React.FC<{
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
  /** id do controle unico (select). Quando ausente (campos com 2 inputs/botao),
   * usa <span> para nao gerar <label> sem associacao. */
  htmlFor?: string;
}> = ({ icon, label, children, htmlFor }) => (
  <div className="space-y-2">
    {htmlFor ? (
      <label htmlFor={htmlFor} className={labelClass}>
        {icon}
        {label}
      </label>
    ) : (
      <span className={labelClass}>
        {icon}
        {label}
      </span>
    )}
    {children}
  </div>
);

/** Campo de data dos filtros: so aplica a data pronta (ver CampoData);
 * apagar a data limpa o filtro ao sair do campo. */
const DateInput: React.FC<{
  name: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  className: string;
}> = ({ name, ariaLabel, value, onChange, className }) => (
  <CampoData
    name={name}
    ariaLabel={ariaLabel}
    valor={value}
    onAplicar={onChange}
    permiteVazio
    className={className}
  />
);

/** Textos do seletor de varios valores (cidade, vendedor). */
interface TextosMultiSelect {
  /** id do botao (casa com o htmlFor do Field). */
  id: string;
  /** "Todas as cidades" / "Todos os vendedores". */
  todos: string;
  /** Plural para "3 cidades". */
  plural: string;
  /** "Buscar cidade...". */
  busca: string;
  /** "Nenhuma cidade.". */
  vazio: string;
}

/** Caixas de marcar (cidades 01/12, vendedores 07/12): um, varios ou todos
 * (nenhum marcado). Mostra quantos clientes tem cada valor. */
const MultiSelect: React.FC<{
  opcoes: string[];
  contagem?: Record<string, number>;
  valor: string[];
  onChange: (v: string[]) => void;
  textos: TextosMultiSelect;
}> = ({ opcoes, contagem, valor, onChange, textos }) => {
  // Marcado que sumiu das opcoes (faceting) continua visivel para desmarcar.
  const cidades = [...valor.filter((v) => !opcoes.includes(v)), ...opcoes];
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) {
      setBusca("");
      return;
    }
    const fechar = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener("mousedown", fechar);
    return () => document.removeEventListener("mousedown", fechar);
  }, [aberto]);
  const marcadas = new Set(valor);
  const rotulo =
    valor.length === 0
      ? textos.todos
      : valor.length === 1
        ? valor[0]
        : `${valor.length} ${textos.plural}`;
  const sem = (t: string) =>
    t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const termo = sem(busca.trim());
  // Marcadas primeiro, para nao se perderem numa lista longa.
  const visiveis = cidades
    .filter((c) => !termo || sem(c).includes(termo))
    .sort((a, b) => Number(marcadas.has(b)) - Number(marcadas.has(a)));
  const alternar = (c: string) =>
    onChange(marcadas.has(c) ? valor.filter((v) => v !== c) : [...valor, c]);
  const qtd = (c: string) =>
    contagem && contagem[c] != null ? contagem[c].toLocaleString("pt-BR") : null;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        id={textos.id}
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className={`${selectClass} flex items-center justify-between gap-2 text-left`}
      >
        <span className="truncate">{rotulo}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" />
      </button>
      {aberto && (
        <div className="absolute z-30 mt-1 w-full min-w-[14rem] max-h-80 overflow-y-auto rounded-xl border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-bg-secondary shadow-lg py-1">
          {cidades.length > 8 && (
            <div className="sticky top-0 z-10 bg-white dark:bg-dark-bg-secondary px-2 pb-1 pt-0.5">
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder={textos.busca}
                autoFocus
                className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-gray-50 dark:bg-dark-bg px-2.5 py-1.5 text-sm dark:text-dark-text focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              />
            </div>
          )}
          <button
            type="button"
            onClick={() => onChange([])}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left hover:bg-gray-50 dark:hover:bg-dark-bg"
          >
            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${valor.length === 0 ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 dark:border-dark-border"}`}
            >
              {valor.length === 0 && <Check className="h-3 w-3" />}
            </span>
            <span className="font-medium text-gray-900 dark:text-dark-text">
              {textos.todos}
            </span>
          </button>
          <div className="my-1 border-t border-gray-100 dark:border-dark-border" />
          {visiveis.map((c) => {
            const on = marcadas.has(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => alternar(c)}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left hover:bg-gray-50 dark:hover:bg-dark-bg"
              >
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 dark:border-dark-border"}`}
                >
                  {on && <Check className="h-3 w-3" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-gray-800 dark:text-dark-text">
                  {c}
                </span>
                {qtd(c) && (
                  <span className="text-xs tabular-nums text-gray-400 dark:text-dark-text-secondary">
                    {qtd(c)}
                  </span>
                )}
              </button>
            );
          })}
          {visiveis.length === 0 && (
            <p className="px-3 py-2 text-xs text-gray-500">{textos.vazio}</p>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Painel de filtros avancados compartilhado. Renderiza o grid de campos de
 * acordo com o contexto da pagina (FILTER_FIELDS). A UI e unica; as diferencas
 * entre telas ficam na config, nao em codigo duplicado.
 */
const FilterPanel: React.FC<FilterPanelProps> = ({
  context,
  values,
  onChange,
  onClear,
  onClose,
  options = {},
  excludePaymentStatus = [],
}) => {
  const fields = FILTER_FIELDS[context];
  const paymentStatusOptions = PAYMENT_STATUS_OPTIONS.filter(
    (o) => !excludePaymentStatus.includes(o.value),
  );
  const {
    cities = [],
    cityCounts,
    neighborhoods = [],
    stores = [],
    vendedores = [],
    vendedorCounts,
    collectors = [],
    situacoes,
  } = options;

  // Faceting da situacao: quando `situacoes` e fornecido, mantem apenas as opcoes
  // presentes no conjunto filtrado (sempre preservando a que esta selecionada,
  // para nao "sumir" com o valor ativo do dropdown).
  const situacaoOptions = situacoes
    ? SITUACAO_OPTIONS.filter(
        (o) => situacoes.includes(o.value) || o.value === values.situacao,
      )
    : SITUACAO_OPTIONS;

  const renderSelect = (
    field: keyof FilterValues,
    placeholder: string,
    items: SelectOption[],
    extra?: { disabled?: boolean; children?: React.ReactNode },
  ) => (
    <select
      id={`filter-${field}`}
      name={field as string}
      value={(values[field] as string) || ""}
      onChange={(e) =>
        onChange({ [field]: e.target.value } as Partial<FilterValues>)
      }
      disabled={extra?.disabled}
      className={selectClass}
    >
      <option value="">{placeholder}</option>
      {items.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
      {extra?.children}
    </select>
  );

  const toggleInArray = (field: "months" | "years", value: number) => {
    const cur = (values[field] as number[] | undefined) ?? [];
    const next = cur.includes(value)
      ? cur.filter((v) => v !== value)
      : [...cur, value];
    onChange({ [field]: next } as Partial<FilterValues>);
  };

  const toOptions = (list: string[]): SelectOption[] =>
    list.map((v) => ({ value: v, label: v }));

  return (
    <div className="bg-white dark:bg-dark-bg-secondary rounded-2xl shadow-sm border border-gray-100 dark:border-dark-border p-5 animate-in fade-in slide-in-from-top-4 duration-300">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
        {fields.paymentStatus && (
          <Field
            icon={<AlertCircle className="h-3 w-3 mr-1.5" />}
            label="Status"
            htmlFor="filter-paymentStatus"
          >
            {renderSelect("paymentStatus", "Todos", paymentStatusOptions)}
          </Field>
        )}

        {fields.assignment && (
          <Field
            icon={<AlertCircle className="h-3 w-3 mr-1.5" />}
            label="Status de atribuição"
            htmlFor="filter-assignment"
          >
            {renderSelect("assignment", "Todos", [
              { value: "with_collector", label: "Com cobrador" },
              { value: "without_collector", label: "Sem cobrador" },
            ])}
          </Field>
        )}

        {fields.city && (
          <Field
            icon={<MapPin className="h-3 w-3 mr-1.5" />}
            label="Cidade"
            htmlFor="filter-city"
          >
            <MultiSelect
              opcoes={cities}
              contagem={cityCounts}
              valor={values.city ?? []}
              onChange={(v) => onChange({ city: v.length ? v : undefined })}
              textos={{
                id: "filter-city",
                todos: "Todas as cidades",
                plural: "cidades",
                busca: "Buscar cidade...",
                vazio: "Nenhuma cidade.",
              }}
            />
          </Field>
        )}

        {fields.neighborhood && (
          <Field
            icon={<MapPin className="h-3 w-3 mr-1.5" />}
            label="Bairro"
            htmlFor="filter-neighborhood"
          >
            {renderSelect(
              "neighborhood",
              "Todos os bairros",
              toOptions(neighborhoods),
              { disabled: !values.city?.length },
            )}
          </Field>
        )}

        {fields.store && (
          <Field
            icon={<Building className="h-3 w-3 mr-1.5" />}
            label="Loja"
            htmlFor="filter-store"
          >
            {renderSelect("store", "Todas as lojas", toOptions(stores))}
          </Field>
        )}

        {fields.situacao && (
          <Field
            icon={<Award className="h-3 w-3 mr-1.5" />}
            label="Situação"
            htmlFor="filter-situacao"
          >
            {renderSelect("situacao", "Todas as situações", situacaoOptions)}
          </Field>
        )}

        {fields.origem && (
          <Field
            icon={<Database className="h-3 w-3 mr-1.5" />}
            label="Origem"
            htmlFor="filter-origem"
          >
            {renderSelect("origem", "Todas as origens", ORIGEM_OPTIONS)}
          </Field>
        )}

        {fields.vendedor && (
          <Field
            icon={<Briefcase className="h-3 w-3 mr-1.5" />}
            label="Vendedor (Ciclone)"
            htmlFor="filter-vendedor"
          >
            <MultiSelect
              opcoes={vendedores}
              contagem={vendedorCounts}
              valor={values.vendedor ?? []}
              onChange={(v) =>
                onChange({ vendedor: v.length ? v : undefined })
              }
              textos={{
                id: "filter-vendedor",
                todos: "Todos os vendedores",
                plural: "vendedores",
                busca: "Buscar vendedor...",
                vazio: "Nenhum vendedor.",
              }}
            />
          </Field>
        )}

        {fields.visitStatus && (
          <Field
            icon={<CalendarCheck className="h-3 w-3 mr-1.5" />}
            label="Status da visita"
            htmlFor="filter-visitStatus"
          >
            {renderSelect(
              "visitStatus",
              "Todos os status",
              VISIT_STATUS_OPTIONS,
            )}
          </Field>
        )}

        {fields.acordo && (
          <Field
            icon={<Handshake className="h-3 w-3 mr-1.5" />}
            label="Acordo"
            htmlFor="filter-acordo"
          >
            {renderSelect("acordo", "Com e sem acordo", ACORDO_OPTIONS)}
          </Field>
        )}

        {fields.visitOutcome && (
          <Field
            icon={<ClipboardList className="h-3 w-3 mr-1.5" />}
            label="Observação da visita"
            htmlFor="filter-visitOutcome"
          >
            {renderSelect(
              "visitOutcome",
              "Todas as observações",
              VISIT_OUTCOME_OPTIONS,
            )}
          </Field>
        )}

        {fields.collector && (
          <Field
            icon={<Users className="h-3 w-3 mr-1.5" />}
            label="Cobrador"
            htmlFor="filter-collector"
          >
            {renderSelect("collector", "Todos os cobradores", [], {
              children: <CobradorOptions cobradores={collectors} />,
            })}
          </Field>
        )}

        {fields.dueRange && (
          <Field
            icon={<CalendarPlus className="h-3 w-3 mr-1.5" />}
            label="Vencimento"
          >
            <div className="grid grid-cols-2 gap-2">
              <DateInput
                name="dueFrom"
                ariaLabel="Vencimento de"
                value={values.dueFrom || ""}
                onChange={(v) => onChange({ dueFrom: v })}
                className={dateClass}
              />
              <DateInput
                name="dueTo"
                ariaLabel="Vencimento até"
                value={values.dueTo || ""}
                onChange={(v) => onChange({ dueTo: v })}
                className={dateClass}
              />
            </div>
          </Field>
        )}

        {fields.launchRange && (
          <Field
            icon={<Calendar className="h-3 w-3 mr-1.5" />}
            label="Lançamento"
          >
            <div className="grid grid-cols-2 gap-2">
              <DateInput
                name="launchFrom"
                ariaLabel="Lançamento de"
                value={values.launchFrom || ""}
                onChange={(v) => onChange({ launchFrom: v })}
                className={dateClass}
              />
              <DateInput
                name="launchTo"
                ariaLabel="Lançamento até"
                value={values.launchTo || ""}
                onChange={(v) => onChange({ launchTo: v })}
                className={dateClass}
              />
            </div>
          </Field>
        )}

        {fields.amount && (
          <Field icon={<DollarSign className="h-3 w-3 mr-1.5" />} label="Valor">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                name="minAmount"
                aria-label="Valor mínimo"
                placeholder="Mínimo"
                value={values.minAmount ?? ""}
                onChange={(e) =>
                  onChange({
                    minAmount: e.target.value
                      ? parseFloat(e.target.value)
                      : undefined,
                  })
                }
                className={dateClass}
              />
              <input
                type="number"
                name="maxAmount"
                aria-label="Valor máximo"
                placeholder="Máximo"
                value={values.maxAmount ?? ""}
                onChange={(e) =>
                  onChange({
                    maxAmount: e.target.value
                      ? parseFloat(e.target.value)
                      : undefined,
                  })
                }
                className={dateClass}
              />
            </div>
          </Field>
        )}

        {fields.visits && (
          <Field icon={<Calendar className="h-3 w-3 mr-1.5" />} label="Visitas">
            <button
              type="button"
              onClick={() => onChange({ visitsOnly: !values.visitsOnly })}
              className={`w-full px-4 py-2 rounded-xl text-sm font-medium border transition-all ${
                values.visitsOnly
                  ? "bg-blue-600 text-white border-blue-600"
                  : "bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-dark-text border-gray-100 dark:border-dark-border hover:bg-gray-100 dark:hover:bg-dark-bg-tertiary"
              }`}
            >
              {values.visitsOnly
                ? "✓ Apenas com visitas"
                : "Apenas com visitas"}
            </button>
          </Field>
        )}

        {fields.createdRange && (
          <Field
            icon={<CalendarPlus className="h-3 w-3 mr-1.5" />}
            label="Criado em"
          >
            <div className="grid grid-cols-2 gap-2">
              <DateInput
                name="createdFrom"
                ariaLabel="Criado de"
                value={values.createdFrom || ""}
                onChange={(v) => onChange({ createdFrom: v })}
                className={dateClass}
              />
              <DateInput
                name="createdTo"
                ariaLabel="Criado até"
                value={values.createdTo || ""}
                onChange={(v) => onChange({ createdTo: v })}
                className={dateClass}
              />
            </div>
          </Field>
        )}

        {fields.period && (
          <div className="col-span-full space-y-2">
            <label className={labelClass}>
              <CalendarRange className="h-3 w-3 mr-1.5" />
              Período
            </label>
            <div className="flex flex-col lg:flex-row gap-4">
              <div className="flex-1">
                <span className="text-[10px] font-medium text-gray-400 dark:text-dark-text-secondary">
                  Meses
                </span>
                <div className="grid grid-cols-6 gap-1.5 mt-1.5">
                  {MONTHS_SHORT.map((m, idx) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleInArray("months", idx)}
                      className={`py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
                        (values.months ?? []).includes(idx)
                          ? "bg-blue-600 border-blue-600 text-white"
                          : "bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-dark-text border-gray-100 dark:border-dark-border hover:border-blue-300"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="text-[10px] font-medium text-gray-400 dark:text-dark-text-secondary">
                  Anos
                </span>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {periodYears().map((y) => (
                    <button
                      key={y}
                      type="button"
                      onClick={() => toggleInArray("years", y)}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
                        (values.years ?? []).includes(y)
                          ? "bg-green-600 border-green-600 text-white"
                          : "bg-gray-50 dark:bg-dark-bg text-gray-600 dark:text-dark-text border-gray-100 dark:border-dark-border hover:border-green-300"
                      }`}
                    >
                      {y}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="col-span-full pt-4 border-t border-gray-100 dark:border-dark-border flex justify-end gap-3">
          <button
            onClick={onClear}
            className="px-4 py-2 text-sm font-medium text-gray-400 hover:text-gray-600 dark:hover:text-dark-text transition-colors"
          >
            Limpar filtros
          </button>
          {onClose && (
            <button
              onClick={onClose}
              className="px-5 py-2 bg-gray-900 dark:bg-blue-600 text-white text-sm font-medium rounded-xl hover:opacity-90 shadow-md transition-all sm:hidden"
            >
              Fechar
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default FilterPanel;
