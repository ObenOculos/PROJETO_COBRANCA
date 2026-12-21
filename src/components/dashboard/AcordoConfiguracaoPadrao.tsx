import React, { useEffect, useMemo, useState } from "react";
import { Save, Percent, Building2, CheckCircle2, Layers } from "lucide-react";
import { useCollection } from "../../contexts/CollectionContext";
import MarcasLojasConfig from "./MarcasLojasConfig";
import { mascaraTelefone } from "../../utils/whatsapp";
import {
  ConfigHeader,
  ConfigSecao,
  cfgBtnPrimary,
  cfgInput,
  cfgLabel,
} from "../common/ConfigUi";
import type { AcordoConfiguracaoPadrao as Config } from "../../types";
import AvisoTopo from "../common/AvisoTopo";

// Tela do gestor (Etapa 3a da iniciativa "Termo de Acordo automatico", ver
// docs/PROGRESSO.md pendencia 12): define o padrao de multa/juros/desconto
// e os dados da empresa usados como ponto de partida ao negociar um acordo
// novo (AcordoModal) e impressos no Termo de Acordo. O cobrador continua
// podendo ajustar os valores na negociacao -- isto so define o valor
// inicial que ele ve. Credor por marca/loja (item 91) em MarcasLojasConfig.

interface Form {
  multaPercentual: string;
  jurosPercentualAm: string;
  descontoPadraoPercentual: string;
  descontoMaximoPercentual: string;
  diasEntreParcelas: string;
  acrescimoAPartirParcela: string;
  acrescimoMultaPercentual: string;
  acrescimoJurosPercentualAm: string;
  maxParcelas: string;
  empresaNome: string;
  empresaCnpj: string;
  empresaEndereco: string;
  empresaChavePix: string;
  whatsappFinanceiro: string;
}

const formDe = (c: Config | null): Form => ({
  multaPercentual: String(c?.multaPercentual ?? 0),
  jurosPercentualAm: String(c?.jurosPercentualAm ?? 0),
  descontoPadraoPercentual: String(c?.descontoPadraoPercentual ?? 0),
  descontoMaximoPercentual: String(c?.descontoMaximoPercentual ?? 0),
  diasEntreParcelas: String(c?.diasEntreParcelas ?? 30),
  acrescimoAPartirParcela: String(c?.acrescimoAPartirParcela ?? 7),
  acrescimoMultaPercentual: String(c?.acrescimoMultaPercentual ?? 0),
  acrescimoJurosPercentualAm: String(c?.acrescimoJurosPercentualAm ?? 0),
  maxParcelas: String(c?.maxParcelas ?? 24),
  empresaNome: c?.empresaNome ?? "",
  empresaCnpj: c?.empresaCnpj ?? "",
  empresaEndereco: c?.empresaEndereco ?? "",
  empresaChavePix: c?.empresaChavePix ?? "",
  whatsappFinanceiro: mascaraTelefone(c?.whatsappFinanceiro ?? ""),
});

/** Campo numerico com unidade a direita ("%", "% a.m.", "dias"). */
const CampoNumero: React.FC<{
  label: string;
  unidade: string;
  dica: string;
  value: string;
  onChange: (v: string) => void;
  step?: string;
  min?: number;
}> = ({ label, unidade, dica, value, onChange, step = "0.01", min = 0 }) => (
  <div>
    <label className={cfgLabel}>
      {label}
    </label>
    <div className="relative">
      <input
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${cfgInput} pr-14`}
      />
      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 pointer-events-none">
        {unidade}
      </span>
    </div>
    <p className="mt-1 text-[11px] leading-snug text-gray-400">{dica}</p>
  </div>
);

const CampoTexto: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
}> = ({ label, value, onChange, className = "", placeholder }) => (
  <div className={className}>
    <label className={cfgLabel}>
      {label}
    </label>
    <input
      type="text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={cfgInput}
    />
  </div>
);

const AcordoConfiguracaoPadrao: React.FC = () => {
  const { acordoConfiguracaoPadrao, definirConfiguracaoPadraoAcordo } =
    useCollection();

  const [form, setForm] = useState<Form>(() => formDe(acordoConfiguracaoPadrao));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState<number | null>(null);

  // Preenche com a configuracao vigente quando ela carrega ou quando outra
  // sessao salva uma nova (troca de id).
  useEffect(() => {
    if (!acordoConfiguracaoPadrao) return;
    setForm(formDe(acordoConfiguracaoPadrao));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acordoConfiguracaoPadrao?.id]);

  const original = useMemo(
    () => formDe(acordoConfiguracaoPadrao),
    [acordoConfiguracaoPadrao],
  );
  const alterado = (Object.keys(form) as (keyof Form)[]).some(
    (k) => form[k].trim() !== original[k].trim(),
  );

  const set = (campo: keyof Form) => (v: string) => {
    setSavedAt(null);
    setForm((f) => ({ ...f, [campo]: v }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    const multa = Number(form.multaPercentual);
    const juros = Number(form.jurosPercentualAm);
    const descontoPadrao = Number(form.descontoPadraoPercentual);
    const descontoMaximo = Number(form.descontoMaximoPercentual);
    const dias = Number(form.diasEntreParcelas);
    const acrescimoAPartir = Number(form.acrescimoAPartirParcela);
    const acrescimoMulta = Number(form.acrescimoMultaPercentual);
    const acrescimoJuros = Number(form.acrescimoJurosPercentualAm);
    const maxParcelas = Number(form.maxParcelas);

    if ([multa, juros, descontoPadrao, descontoMaximo].some((v) => Number.isNaN(v) || v < 0)) {
      setError("Multa, juros e desconto precisam ser números 0 ou maiores.");
      return;
    }
    if (descontoMaximo < descontoPadrao) {
      setError("O desconto máximo não pode ser menor que o desconto padrão.");
      return;
    }
    if (!Number.isInteger(dias) || dias <= 0) {
      setError("Dias entre parcelas precisa ser um número inteiro maior que 0.");
      return;
    }
    if ([acrescimoMulta, acrescimoJuros].some((v) => Number.isNaN(v) || v < 0)) {
      setError("Multa e juros do parcelamento precisam ser números 0 ou maiores.");
      return;
    }
    if (!Number.isInteger(acrescimoAPartir) || acrescimoAPartir < 1) {
      setError("A parcela do acréscimo precisa ser um número inteiro maior que 0.");
      return;
    }
    if (!Number.isInteger(maxParcelas) || maxParcelas < 1) {
      setError("O prazo máximo precisa ser um número inteiro de meses maior que 0.");
      return;
    }

    setLoading(true);
    try {
      await definirConfiguracaoPadraoAcordo({
        multaPercentual: multa,
        jurosPercentualAm: juros,
        descontoPadraoPercentual: descontoPadrao,
        descontoMaximoPercentual: descontoMaximo,
        diasEntreParcelas: dias,
        empresaNome: form.empresaNome.trim(),
        empresaCnpj: form.empresaCnpj.trim(),
        empresaEndereco: form.empresaEndereco.trim(),
        empresaChavePix: form.empresaChavePix.trim(),
        whatsappFinanceiro: form.whatsappFinanceiro.trim(),
        acrescimoAPartirParcela: acrescimoAPartir,
        acrescimoMultaPercentual: acrescimoMulta,
        acrescimoJurosPercentualAm: acrescimoJuros,
        maxParcelas,
      });
      setSavedAt(Date.now());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao salvar configuração padrão de acordo",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-4">
        <ConfigHeader
          titulo="Acordos"
          descricao="Ponto de partida do acordo novo — o cobrador ainda pode ajustar multa, juros e desconto na negociação."
        >
          {alterado && !loading && (
            <span className="text-xs font-medium text-amber-600">
              Alterações não salvas
            </span>
          )}
          {!alterado && savedAt && !loading && (
            <span className="flex items-center gap-1.5 text-sm text-green-600 font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Salvo
            </span>
          )}
          <button
            type="submit"
            disabled={loading || !alterado}
            className={cfgBtnPrimary}
          >
            {loading ? (
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Salvar
          </button>
        </ConfigHeader>

        {/* Erro desce do topo (toast, 03/12): nao empurra o formulario. */}
        <AvisoTopo mensagem={error} onFechar={() => setError("")} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ConfigSecao icone={Percent} titulo="Regras do acordo">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <CampoNumero
                label="Multa"
                unidade="%"
                dica="Uma vez sobre o saldo de cada título."
                value={form.multaPercentual}
                onChange={set("multaPercentual")}
              />
              <CampoNumero
                label="Juros"
                unidade="% a.m."
                dica="Simples, pelos dias de atraso."
                value={form.jurosPercentualAm}
                onChange={set("jurosPercentualAm")}
              />
              <CampoNumero
                label="Desconto padrão"
                unidade="%"
                dica="Só na multa e juros. Já vem preenchido no acordo."
                value={form.descontoPadraoPercentual}
                onChange={set("descontoPadraoPercentual")}
              />
              <CampoNumero
                label="Desconto máximo"
                unidade="%"
                dica="Acima disso o cobrador pede liberação."
                value={form.descontoMaximoPercentual}
                onChange={set("descontoMaximoPercentual")}
              />
              <CampoNumero
                label="Dias entre parcelas"
                unidade="dias"
                dica="Sugere as datas das parcelas."
                step="1"
                min={1}
                value={form.diasEntreParcelas}
                onChange={set("diasEntreParcelas")}
              />
              <div>
                <CampoTexto
                  label="WhatsApp do financeiro"
                  placeholder="(88) 9 9999-9999"
                  value={form.whatsappFinanceiro}
                  onChange={(v) => set("whatsappFinanceiro")(mascaraTelefone(v))}
                />
                <p className="mt-1 text-[11px] leading-snug text-gray-400">
                  Depois de criar o acordo, o cobrador manda o resumo para
                  este número.
                </p>
              </div>
            </div>
          </ConfigSecao>

          <ConfigSecao
            icone={Layers}
            titulo="Parcelamento"
            descricao="Acordo longo paga a mais. O desconto não vale para este acréscimo."
          >
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <CampoNumero
                label="Cobrar a mais em plano de"
                unidade="parcelas ou +"
                dica="Fora a entrada. Plano menor, nada a mais; daí para cima, todas as parcelas pagam."
                step="1"
                min={1}
                value={form.acrescimoAPartirParcela}
                onChange={set("acrescimoAPartirParcela")}
              />
              <CampoNumero
                label="Prazo máximo do acordo"
                unidade="meses"
                dica="A última parcela vai até hoje + estes meses, em qualquer frequência. Passou, o cobrador pede ao gestor (21/12/2026: antes era quantidade de parcelas)."
                step="1"
                min={1}
                value={form.maxParcelas}
                onChange={set("maxParcelas")}
              />
              <CampoNumero
                label="Multa do parcelamento"
                unidade="%"
                dica="Uma vez sobre cada parcela (a entrada não)."
                value={form.acrescimoMultaPercentual}
                onChange={set("acrescimoMultaPercentual")}
              />
              <CampoNumero
                label="Juros do parcelamento"
                unidade="% a.m."
                dica="Simples, pelos dias desde a entrada até cada parcela."
                value={form.acrescimoJurosPercentualAm}
                onChange={set("acrescimoJurosPercentualAm")}
              />
            </div>
          </ConfigSecao>

          <ConfigSecao
            icone={Building2}
            titulo="Empresa padrão"
            descricao="Credor, Pix e logo das lojas sem marca ou de marca sem dados."
          >
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <CampoTexto
                label="Nome da empresa"
                className="col-span-2"
                value={form.empresaNome}
                onChange={set("empresaNome")}
              />
              <CampoTexto
                label="CNPJ"
                value={form.empresaCnpj}
                onChange={set("empresaCnpj")}
              />
              <CampoTexto
                label="Chave Pix"
                value={form.empresaChavePix}
                onChange={set("empresaChavePix")}
              />
              <CampoTexto
                label="Endereço"
                className="col-span-2"
                value={form.empresaEndereco}
                onChange={set("empresaEndereco")}
              />
            </div>
          </ConfigSecao>
        </div>
      </form>

      <MarcasLojasConfig />
    </div>
  );
};

export default AcordoConfiguracaoPadrao;
