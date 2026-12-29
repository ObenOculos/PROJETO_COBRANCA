import React, { useEffect, useState } from "react";
import { ArrowLeft, Loader2 } from "lucide-react";
import InfoDica from "../../components/common/InfoDica";
import { formatCurrency } from "../../utils/formatters";
import {
  BaixaCheque,
  Cheque,
  Destino,
  Movimento,
  TipoDestino,
  cancelarCheque,
  confirmarSaida,
  definirDestino,
  desfazerDevolucao,
  devolverCheque,
  linksDasFotos,
  listarMovimentos,
  mensagemErro,
  salvarDestino,
} from "./chequesApi";
import CorrigirCheque from "./CorrigirCheque";
import LigacaoCiclone from "./LigacaoCiclone";
import {
  EM_MAOS,
  MOVIMENTO_LABEL,
  SITUACAO_LABEL,
  TIPO_DESTINO_LABEL,
  dataBR,
  prazoDoCheque,
} from "./situacao";
import { APOIO, CAMPO, ERRO, PAINEL, PERIGO, PRIMARIO, ROTULO, SECUNDARIO, TINTA, TOM } from "./estilo";

const NOVO = "novo";

type Pedido = "voltou" | "desfazer" | "cancelar";
const PEDIDOS: Record<Pedido, { pergunta: string; exemplo: string; botao: string }> = {
  voltou: {
    pergunta: "Por que o cheque voltou?",
    exemplo: "Ex.: sem fundo",
    botao: "Confirmar que voltou",
  },
  desfazer: {
    pergunta: "Por que desfazer a devolução?",
    exemplo: "Ex.: foi engano, ou reapresentado e compensou",
    botao: "Desfazer devolução",
  },
  cancelar: {
    pergunta: "Por que cancelar o cadastro?",
    exemplo: "Ex.: cadastrado errado",
    botao: "Cancelar cadastro",
  },
};

const LINK = `min-h-[44px] text-sm font-medium hover:underline ${APOIO}`;

interface Props {
  cheque: Cheque;
  gestor: boolean;
  destinos: Destino[];
  baixas: BaixaCheque[];
  onVoltar: () => void;
  /** Gravou: a lista recarrega. */
  onMudou: () => Promise<void>;
}

/** Montado com key={cheque.id}: trocar de cheque zera o que estava aberto. */
const DetalheCheque: React.FC<Props> = ({
  cheque: c,
  gestor,
  destinos,
  baixas,
  onVoltar,
  onMudou,
}) => {
  const [movimentos, setMovimentos] = useState<Movimento[] | null>(null);
  const [fotos, setFotos] = useState<string[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [tipo, setTipo] = useState<TipoDestino | null>(null);
  const [destino, setDestino] = useState("");
  const [nomeNovo, setNomeNovo] = useState("");
  const [recebeu, setRecebeu] = useState("");
  const [pedindo, setPedindo] = useState<Pedido | null>(null);
  const [motivo, setMotivo] = useState("");
  const [corrigindo, setCorrigindo] = useState(false);
  // Linha do tempo: recarrega depois de qualquer gravacao.
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let ativo = true;
    listarMovimentos(c.id)
      .then((m) => ativo && setMovimentos(m))
      .catch((e) => ativo && setErro(mensagemErro(e)));
    return () => {
      ativo = false;
    };
  }, [c.id, versao]);

  useEffect(() => {
    let ativo = true;
    linksDasFotos([c.foto_frente, c.foto_verso].filter((f): f is string => !!f))
      .then((l) => ativo && setFotos(l))
      .catch(() => ativo && setFotos([]));
    return () => {
      ativo = false;
    };
  }, [c.foto_frente, c.foto_verso]);

  const gravar = async (acao: () => Promise<unknown>) => {
    if (gravando) return;
    setGravando(true);
    setErro(null);
    try {
      await acao();
      setPedindo(null);
      setCorrigindo(false);
      setTipo(null);
      setMotivo("");
      setVersao((v) => v + 1);
      await onMudou();
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setGravando(false);
    }
  };

  const confirmarDestino = () => {
    if (!tipo) return;
    if (!destino || (destino === NOVO && nomeNovo.trim().length < 2)) {
      setErro(
        destino === NOVO
          ? "Escreva o nome."
          : tipo === "conta"
            ? "Escolha a conta."
            : "Escolha o fornecedor.",
      );
      return;
    }
    void gravar(async () => {
      const id = destino === NOVO ? await salvarDestino(null, tipo, nomeNovo) : Number(destino);
      await definirDestino(c.id, id);
    });
  };

  const comEmpresa = EM_MAOS.includes(c.situacao);
  const ligada = baixas.find((b) => b.baixa === c.baixa_erp);
  const saiu = ["entregue", "depositado", "compensado"].includes(c.situacao);
  const prazo = prazoDoCheque(c);
  const dados: [string, string | null][] = [
    ["Vencimento", dataBR(c.vencimento)],
    ["Número", c.numero],
    ["Emissor", c.emissor_nome],
    ["CPF/CNPJ do emissor", c.emissor_documento],
    ["Banco", c.banco],
    ["Agência e conta", [c.agencia, c.conta].filter(Boolean).join(" · ") || null],
    ["Quem entregou", c.remetente],
    ["Observação", c.observacao],
  ];

  return (
    <section className={`${PAINEL} flex flex-col gap-4 p-4 sm:p-5`}>
      <button onClick={onVoltar} className={`${SECUNDARIO} self-start lg:hidden`}>
        <ArrowLeft className="h-4 w-4" /> Voltar à lista
      </button>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className={`break-words text-lg font-bold ${TINTA}`}>{c.cliente_nome}</h3>
          <p className="flex items-center gap-1.5 text-sm">
            <span className={c.situacao === "devolvido" ? TOM.vencido : APOIO}>
              {SITUACAO_LABEL[c.situacao]}
            </span>
            {c.situacao === "compensado" && (
              <InfoDica>
                Passaram 60 dias do vencimento e ninguém marcou que o cheque voltou. O banco não
                avisa o app.
              </InfoDica>
            )}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`text-2xl font-extrabold tabular-nums tracking-tight ${TINTA}`}>
            {formatCurrency(c.valor)}
          </p>
          <p className={`text-sm ${TOM[prazo.tom]}`}>{prazo.texto}</p>
        </div>
      </div>

      {fotos === null ? (
        <div className="flex h-40 items-center justify-center rounded-xl bg-gray-100 dark:bg-dark-bg">
          <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
        </div>
      ) : fotos.length === 0 ? (
        <p className={`text-sm ${APOIO}`}>Não foi possível abrir a foto.</p>
      ) : (
        <div className={`grid gap-3 ${fotos.length > 1 ? "sm:grid-cols-2" : ""}`}>
          {fotos.map((f, i) => (
            <a key={f} href={f} target="_blank" rel="noreferrer" title="Abrir a foto">
              <img
                src={f}
                alt={i === 0 ? "Frente do cheque" : "Verso do cheque"}
                className="max-h-64 w-full rounded-xl border border-gray-200 dark:border-dark-border bg-gray-100 dark:bg-dark-bg object-contain"
              />
            </a>
          ))}
        </div>
      )}

      {gestor && comEmpresa && (
        <div className="space-y-3 border-t border-gray-200 dark:border-dark-border pt-4">
          <h4 className={`text-sm font-semibold ${TINTA}`}>
            {c.situacao === "destino_definido"
              ? `Vai para ${c.destino_nome}. Trocar o destino?`
              : "Para onde vai este cheque?"}
          </h4>
          <div className="grid grid-cols-2 gap-2">
            {(["fornecedor", "conta"] as const).map((t) => (
              <button
                key={t}
                aria-pressed={tipo === t}
                onClick={() => {
                  setTipo(t);
                  setDestino("");
                  setErro(null);
                }}
                className={`min-h-[52px] rounded-xl border-2 text-sm font-bold ${TINTA} ${
                  tipo === t
                    ? "border-blue-600 bg-blue-50 dark:bg-blue-900/20"
                    : "border-gray-200 dark:border-dark-border"
                }`}
              >
                {TIPO_DESTINO_LABEL[t]}
              </button>
            ))}
          </div>
          {tipo && (
            <>
              <div>
                <label htmlFor="chq-destino" className={ROTULO}>
                  {tipo === "conta" ? "Em qual conta?" : "Qual fornecedor?"}
                </label>
                <select
                  id="chq-destino"
                  className={CAMPO}
                  value={destino}
                  onChange={(e) => setDestino(e.target.value)}
                >
                  <option value="">Escolha</option>
                  {destinos
                    .filter((d) => d.tipo === tipo && d.ativo)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nome}
                      </option>
                    ))}
                  <option value={NOVO}>
                    {tipo === "conta" ? "+ Cadastrar outra conta" : "+ Cadastrar outro fornecedor"}
                  </option>
                </select>
              </div>
              {destino === NOVO && (
                <input
                  aria-label={tipo === "conta" ? "Nome da conta" : "Nome do fornecedor"}
                  placeholder={tipo === "conta" ? "Ex.: Focco · Bradesco" : "Nome do fornecedor"}
                  className={CAMPO}
                  value={nomeNovo}
                  onChange={(e) => setNomeNovo(e.target.value)}
                />
              )}
              <button onClick={confirmarDestino} disabled={gravando} className={`${PRIMARIO} w-full`}>
                {gravando ? "Gravando…" : "Confirmar destino"}
              </button>
            </>
          )}
        </div>
      )}

      {c.situacao === "destino_definido" && (
        <div className="space-y-3 border-t border-gray-200 dark:border-dark-border pt-4">
          {c.destino_tipo === "fornecedor" && (
            <div>
              <label htmlFor="chq-recebeu" className={ROTULO}>
                Quem recebeu em {c.destino_nome}? (opcional)
              </label>
              <input
                id="chq-recebeu"
                className={CAMPO}
                value={recebeu}
                onChange={(e) => setRecebeu(e.target.value)}
              />
            </div>
          )}
          <button
            onClick={() =>
              void gravar(() =>
                confirmarSaida(c.id, recebeu.trim() ? `Recebido por: ${recebeu.trim()}` : ""),
              )
            }
            disabled={gravando}
            className={`${gestor ? SECUNDARIO : PRIMARIO} w-full`}
          >
            {c.destino_tipo === "conta"
              ? `Já depositei em ${c.destino_nome}`
              : `Já entreguei para ${c.destino_nome}`}
          </button>
        </div>
      )}

      {corrigindo && (
        <CorrigirCheque
          cheque={c}
          gravando={gravando}
          gravar={gravar}
          onErro={setErro}
          onFechar={() => setCorrigindo(false)}
        />
      )}

      {(saiu || comEmpresa) && !corrigindo && (
        <div className="border-t border-gray-200 dark:border-dark-border pt-4">
          {pedindo ? (
            <div className="space-y-3">
              <label htmlFor="chq-motivo" className={ROTULO}>
                {PEDIDOS[pedindo].pergunta}
              </label>
              <input
                id="chq-motivo"
                autoFocus
                className={CAMPO}
                placeholder={PEDIDOS[pedindo].exemplo}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
              {pedindo === "voltou" && (
                <p className={`text-xs ${APOIO}`}>
                  {ligada
                    ? `O cheque volta para o gestor decidir, e os ${formatCurrency(ligada.valor)} voltam a ser dívida do cliente na próxima atualização.`
                    : "O cheque volta para o gestor decidir. Sem ligação com o Ciclone, a dívida do cliente não volta sozinha."}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button onClick={() => setPedindo(null)} disabled={gravando} className={SECUNDARIO}>
                  Voltar
                </button>
                <button
                  disabled={gravando}
                  onClick={() =>
                    void gravar(() =>
                      pedindo === "voltou"
                        ? devolverCheque(c.id, motivo)
                        : pedindo === "desfazer"
                          ? desfazerDevolucao(c.id, motivo)
                          : cancelarCheque(c.id, motivo),
                    )
                  }
                  className={pedindo === "desfazer" ? PRIMARIO : PERIGO}
                >
                  {PEDIDOS[pedindo].botao}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {saiu && (
                <button onClick={() => setPedindo("voltou")} className={PERIGO}>
                  Cheque voltou
                </button>
              )}
              {gestor && (c.situacao === "devolvido" || ligada?.voltou) && (
                <button onClick={() => setPedindo("desfazer")} className={SECUNDARIO}>
                  {c.situacao === "devolvido" ? "Não voltou" : "Compensou: tirar a dívida"}
                </button>
              )}
              <button onClick={() => setCorrigindo(true)} className={LINK}>
                Corrigir dados
              </button>
              {comEmpresa && (
                <button onClick={() => setPedindo("cancelar")} className={LINK}>
                  Cadastrado por engano?
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {erro && (
        <p role="alert" className={ERRO}>
          {erro}
        </p>
      )}

      {c.situacao !== "cancelado" && (
        <LigacaoCiclone
          key={c.baixa_erp ?? ""}
          cheque={c}
          baixas={baixas}
          gravando={gravando}
          gravar={gravar}
        />
      )}

      <dl className="grid grid-cols-2 gap-3 border-t border-gray-200 dark:border-dark-border pt-4 sm:grid-cols-3">
        {dados
          .filter(([, v]) => v)
          .map(([r, v]) => (
            <div key={r} className="min-w-0">
              <dt className={`text-xs ${APOIO}`}>{r}</dt>
              <dd className={`break-words text-sm font-semibold ${TINTA}`}>{v}</dd>
            </div>
          ))}
      </dl>

      <div className="border-t border-gray-200 dark:border-dark-border pt-4">
        <h4 className={`mb-3 text-sm font-semibold ${TINTA}`}>Por onde passou</h4>
        <ol className="ml-1.5 space-y-4 border-l-2 border-gray-200 dark:border-dark-border">
          {(movimentos ?? []).map((m) => (
            <li key={m.id} className="relative pl-5">
              <span className="absolute -left-[6px] top-1.5 h-2.5 w-2.5 rounded-full bg-blue-600" />
              <p className={`text-sm font-semibold ${TINTA}`}>
                {MOVIMENTO_LABEL[m.tipo] ?? m.tipo}
                {m.destino_nome && `: ${m.destino_nome}`}
              </p>
              <p className={`break-words text-sm ${APOIO}`}>
                {[dataBR(m.data_fato), m.usuario, m.detalhe].filter(Boolean).join(" · ")}
              </p>
            </li>
          ))}
          {c.situacao === "compensado" && c.compensa_em && (
            <li className="relative pl-5">
              <span className="absolute -left-[6px] top-1.5 h-2.5 w-2.5 rounded-full bg-teal-600" />
              <p className={`text-sm font-semibold ${TINTA}`}>Compensado</p>
              <p className={`text-sm ${APOIO}`}>{dataBR(c.compensa_em)} · automático</p>
            </li>
          )}
        </ol>
      </div>
    </section>
  );
};

export default DetalheCheque;
