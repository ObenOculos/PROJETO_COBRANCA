import React, { useState } from "react";
import { Cheque, corrigirCheque } from "./chequesApi";
import CamposCheque from "./CamposCheque";
import { Campos, lerCampos, valorParaCampo } from "./campos";
import { APOIO, CAMPO, PRIMARIO, ROTULO, SECUNDARIO, TINTA } from "./estilo";

/** Erro de digitacao. O valor antigo fica guardado na linha do tempo. */
const CorrigirCheque: React.FC<{
  cheque: Cheque;
  gravando: boolean;
  gravar: (acao: () => Promise<unknown>) => Promise<void>;
  onErro: (m: string) => void;
  onFechar: () => void;
}> = ({ cheque: c, gravando, gravar, onErro, onFechar }) => {
  const [motivo, setMotivo] = useState("");
  const [campos, setCampos] = useState<Campos>({
    valor: valorParaCampo(c.valor),
    vencimento: c.vencimento,
    numero: c.numero,
    remetente: c.remetente,
    emissorNome: c.emissor_nome,
    emissorDocumento: c.emissor_documento ?? "",
    banco: c.banco ?? "",
    agencia: c.agencia ?? "",
    conta: c.conta ?? "",
    observacao: c.observacao ?? "",
  });
  return (
    <form
      noValidate
      className="space-y-4 border-t border-gray-200 dark:border-dark-border pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        const { dados, falta } = lerCampos(campos);
        if (falta.length > 0) onErro(`Falta informar: ${falta.join(", ")}.`);
        else void gravar(() => corrigirCheque(c.id, motivo, dados));
      }}
    >
      <div>
        <h4 className={`text-sm font-semibold ${TINTA}`}>Corrigir dados</h4>
        <p className={`text-xs ${APOIO}`}>
          Para trocar o cliente ou a foto, cancele e cadastre de novo.
        </p>
      </div>
      <CamposCheque campos={campos} onChange={setCampos} estreito />
      <div>
        <label htmlFor="chq-motivo-correcao" className={ROTULO}>
          O que estava errado?
        </label>
        <input
          id="chq-motivo-correcao"
          className={CAMPO}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onFechar} disabled={gravando} className={SECUNDARIO}>
          Voltar
        </button>
        <button type="submit" disabled={gravando} className={PRIMARIO}>
          {gravando ? "Gravando…" : "Salvar correção"}
        </button>
      </div>
    </form>
  );
};

export default CorrigirCheque;
