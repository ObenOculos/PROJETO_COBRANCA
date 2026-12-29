import React from "react";
import type { Campos } from "./campos";
import { APOIO, CAMPO, ROTULO, TINTA } from "./estilo";

/** Campos do papel, iguais no cadastro e na correcao. */
const CamposCheque: React.FC<{
  campos: Campos;
  onChange: (c: Campos) => void;
  /** Painel estreito (detalhe): no maximo 2 colunas. */
  estreito?: boolean;
}> = ({ campos, onChange, estreito }) => {
  const campo = (
    chave: keyof Campos,
    rotulo: string,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div>
      <label htmlFor={`chq-${chave}`} className={ROTULO}>
        {rotulo}
      </label>
      <input
        id={`chq-${chave}`}
        className={CAMPO}
        autoComplete="off"
        value={campos[chave]}
        onChange={(e) => onChange({ ...campos, [chave]: e.target.value })}
        {...extra}
      />
    </div>
  );
  return (
    <>
      <div className={`grid gap-4 sm:grid-cols-2 ${estreito ? "" : "lg:grid-cols-4"}`}>
        {campo("valor", "Valor", { inputMode: "decimal", placeholder: "0,00" })}
        {campo("vencimento", "Vencimento", { type: "date" })}
        {campo("numero", "Número do cheque", { inputMode: "numeric" })}
        {campo("remetente", "Quem entregou o cheque")}
      </div>
      <fieldset>
        <legend className={`mb-3 text-sm font-semibold ${TINTA}`}>
          Emissor do cheque <span className={`font-normal ${APOIO}`}>(opcional)</span>
        </legend>
        <div className={`grid gap-4 sm:grid-cols-2 ${estreito ? "" : "lg:grid-cols-5"}`}>
          {campo("emissorNome", "Nome", { placeholder: "Igual ao cliente" })}
          {campo("emissorDocumento", "CPF ou CNPJ", { inputMode: "numeric" })}
          {campo("banco", "Banco")}
          {campo("agencia", "Agência")}
          {campo("conta", "Conta")}
        </div>
      </fieldset>
      {campo("observacao", "Observação (opcional)")}
    </>
  );
};

export default CamposCheque;
