import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import Pagination from "../../components/common/Pagination";
import { CampoBusca } from "../../components/common/KitListaGestor";
import { pilulaFiltro } from "../../utils/listaGestor";
import { formatCurrency } from "../../utils/formatters";
import {
  BaixaCheque,
  Cheque,
  Destino,
  listarBaixas,
  listarCheques,
  listarDestinos,
  mensagemErro,
} from "./chequesApi";
import {
  EM_MAOS,
  SITUACAO_LABEL,
  SituacaoCheque,
  dataBR,
  numeroDaBaixa,
  prazoDoCheque,
} from "./situacao";
import { APOIO, ERRO, PAINEL, PRIMARIO, SECUNDARIO, TINTA, TOM } from "./estilo";
import NovoCheque from "./NovoCheque";
import DetalheCheque from "./DetalheCheque";
import DestinosCheque from "./DestinosCheque";

type Aba = "decidir" | "entregar" | "prazo" | "compensados" | "todos" | "cadastrar";
const POR_PAGINA = 15;

const ABAS: Record<Aba, { rotulo: string; situacoes: SituacaoCheque[] | null }> = {
  decidir: { rotulo: "Para decidir", situacoes: ["aguardando_destino", "devolvido"] },
  entregar: { rotulo: "Para entregar", situacoes: ["destino_definido"] },
  prazo: { rotulo: "Em prazo", situacoes: ["entregue", "depositado"] },
  compensados: { rotulo: "Compensados", situacoes: ["compensado"] },
  todos: { rotulo: "Todos", situacoes: null },
  // Baixas em cheque do Ciclone sem cheque no app (nao sao cheques: lista propria).
  cadastrar: { rotulo: "Falta cadastrar", situacoes: [] },
};

const daAba = (lista: Cheque[], aba: Aba) => {
  const s = ABAS[aba].situacoes;
  return s ? lista.filter((c) => s.includes(c.situacao)) : lista;
};

const semAcento = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const RastreioCheques: React.FC<{ gestor: boolean }> = ({ gestor }) => {
  const abaInicial: Aba = gestor ? "decidir" : "entregar";
  const [cheques, setCheques] = useState<Cheque[] | null>(null);
  const [destinos, setDestinos] = useState<Destino[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>(abaInicial);
  const [busca, setBusca] = useState("");
  const [pagina, setPagina] = useState(1);
  const [aberto, setAberto] = useState<string | null>(null);
  const [baixas, setBaixas] = useState<BaixaCheque[]>([]);
  const [tela, setTela] = useState<"lista" | "novo" | "destinos">("lista");
  const [baixaInicial, setBaixaInicial] = useState<BaixaCheque | null>(null);

  const carregar = useCallback(async () => {
    try {
      const [c, d, b] = await Promise.all([listarCheques(), listarDestinos(), listarBaixas()]);
      setCheques(c);
      setBaixas(b);
      setDestinos(d);
      setErro(null);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const lista = useMemo(() => {
    const b = semAcento(busca.trim());
    const l = daAba(cheques ?? [], aba).filter(
      (c) =>
        !b ||
        semAcento(
          [c.cliente_nome, c.emissor_nome, c.numero, c.destino_nome, c.cliente_documento].join(" "),
        ).includes(b),
    );
    // Vem do banco pelo vencimento; no que ja terminou, o mais novo primeiro.
    return aba === "compensados" ? l.reverse() : l;
  }, [cheques, aba, busca]);

  const semCadastro = useMemo(() => baixas.filter((b) => !b.cheque_id), [baixas]);
  const listaBaixas = useMemo(() => {
    const b = semAcento(busca.trim());
    return semCadastro.filter(
      (x) => !b || semAcento([x.cliente, x.codigo, x.observacao, x.documento].join(" ")).includes(b),
    );
  }, [semCadastro, busca]);
  const quantos = (a: Aba) =>
    a === "cadastrar" ? semCadastro.length : daAba(cheques ?? [], a).length;
  const emMaos = (cheques ?? []).filter((c) => EM_MAOS.includes(c.situacao));
  const abrirCadastro = (b: BaixaCheque | null) => {
    setBaixaInicial(b);
    setTela("novo");
  };

  const pendentes = daAba(cheques ?? [], abaInicial);
  const total = aba === "cadastrar" ? listaBaixas.length : lista.length;
  const chequeAberto = cheques?.find((c) => c.id === aberto) ?? null;

  if (tela === "destinos") {
    return (
      <DestinosCheque
        destinos={destinos}
        onVoltar={() => setTela("lista")}
        onMudou={carregar}
      />
    );
  }

  if (tela === "novo") {
    return (
      <NovoCheque
        baixas={semCadastro}
        baixaInicial={baixaInicial}
        onCancelar={() => setTela("lista")}
        onSalvo={(id) => {
          setTela("lista");
          setAba("todos");
          setBusca("");
          setPagina(1);
          setAberto(id);
          void carregar();
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className={`text-3xl font-extrabold tabular-nums tracking-tight ${TINTA}`}>
            {cheques ? formatCurrency(pendentes.reduce((s, c) => s + c.valor, 0)) : "…"}
          </p>
          <p className={`text-sm ${APOIO}`}>
            {pendentes.length} {pendentes.length === 1 ? "cheque" : "cheques"}{" "}
            {gestor ? "esperando decisão" : "para entregar ou depositar"}
          </p>
          <p className={`mt-1 text-sm ${APOIO}`}>
            Em mãos:{" "}
            <strong className={`tabular-nums ${TINTA}`}>
              {formatCurrency(emMaos.reduce((s, c) => s + c.valor, 0))}
            </strong>{" "}
            ({emMaos.length})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {gestor && (
            <button onClick={() => setTela("destinos")} className={SECUNDARIO}>
              Fornecedores e contas
            </button>
          )}
          <button onClick={() => abrirCadastro(null)} className={PRIMARIO}>
            <Plus className="h-4 w-4" /> Novo cheque
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(ABAS) as Aba[]).map((a) => (
          <button
            key={a}
            aria-pressed={aba === a}
            className={`${pilulaFiltro(aba === a)} min-h-[36px]`}
            onClick={() => {
              setAba(a);
              setPagina(1);
              setAberto(null);
            }}
          >
            {ABAS[a].rotulo}
            <span className="opacity-70">{quantos(a)}</span>
          </button>
        ))}
      </div>

      {erro && (
        <div role="alert" className={`${ERRO} flex items-center justify-between gap-3`}>
          {erro}
          <button onClick={() => void carregar()} className="font-semibold underline">
            Tentar de novo
          </button>
        </div>
      )}

      <div
        className={`grid items-start gap-4 ${chequeAberto ? "lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]" : ""}`}
      >
        <div className={`min-w-0 space-y-3 ${chequeAberto ? "hidden lg:block" : ""}`}>
          <div className="flex">
            <CampoBusca
              valor={busca}
              onChange={(v) => {
                setBusca(v);
                setPagina(1);
              }}
              placeholder="Buscar cliente, número ou destino"
            />
          </div>
          <div
            className={`${PAINEL} divide-y divide-gray-100 dark:divide-dark-border overflow-hidden`}
          >
            {!cheques && !erro && (
              <div className="flex justify-center py-10">
                <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
              </div>
            )}
            {aba === "cadastrar" &&
              listaBaixas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map((b) => (
                <button
                  key={b.baixa}
                  onClick={() => abrirCadastro(b)}
                  title="Cadastrar este cheque"
                  className="grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-3 text-left transition-colors hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                >
                  <span className={`break-words text-sm font-semibold ${TINTA}`}>{b.cliente}</span>
                  <span className={`text-right text-sm font-bold tabular-nums ${TINTA}`}>
                    {formatCurrency(b.valor)}
                  </span>
                  <span className={`break-words text-xs ${APOIO}`}>
                    {numeroDaBaixa(b.observacao)
                      ? `Nº ${numeroDaBaixa(b.observacao)}`
                      : `Título ${b.titulos ?? "?"}`}
                  </span>
                  <span className={`text-right text-xs ${APOIO}`}>{dataBR(b.data_cheque)}</span>
                </button>
              ))}
            {cheques && total === 0 && (
              <p className={`px-4 py-10 text-center text-sm ${APOIO}`}>
                {busca
                  ? "Nenhum cheque encontrado."
                  : cheques.length === 0 && aba !== "cadastrar"
                    ? "Nenhum cheque cadastrado ainda."
                    : "Nada pendente aqui."}
              </p>
            )}
            {lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA).map((c) => {
              const prazo = prazoDoCheque(c);
              return (
                <button
                  key={c.id}
                  onClick={() => setAberto(c.id)}
                  aria-current={aberto === c.id}
                  className={`grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 px-4 py-3 text-left transition-colors ${
                    aberto === c.id
                      ? "bg-blue-50 dark:bg-blue-900/20"
                      : "hover:bg-gray-50 dark:hover:bg-dark-bg-tertiary"
                  }`}
                >
                  <span className={`break-words text-sm font-semibold ${TINTA}`}>
                    {c.cliente_nome}
                  </span>
                  <span className={`text-right text-sm font-bold tabular-nums ${TINTA}`}>
                    {formatCurrency(c.valor)}
                  </span>
                  <span
                    className={`break-words text-xs ${c.situacao === "devolvido" ? TOM.vencido : APOIO}`}
                  >
                    {aba === "decidir" && c.situacao === "aguardando_destino"
                      ? `Nº ${c.numero}`
                      : [aba !== "entregar" && SITUACAO_LABEL[c.situacao], c.destino_nome]
                          .filter(Boolean)
                          .join(" · ")}
                  </span>
                  <span className={`text-right text-xs ${TOM[prazo.tom]}`}>{prazo.texto}</span>
                </button>
              );
            })}
          </div>
          <Pagination
            page={pagina}
            total={total}
            perPage={POR_PAGINA}
            onChange={setPagina}
            className=""
          />
        </div>
        {chequeAberto && (
          <DetalheCheque
            key={chequeAberto.id}
            cheque={chequeAberto}
            gestor={gestor}
            destinos={destinos}
            baixas={baixas}
            onVoltar={() => setAberto(null)}
            onMudou={carregar}
          />
        )}
      </div>
    </div>
  );
};

export default RastreioCheques;
