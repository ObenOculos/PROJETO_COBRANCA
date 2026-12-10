import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

// Travas do agendamento, definidas em Configuracoes > Agendamento:
//  - Datas Programadas (07/12, migration 20261207000001): ligada, o cobrador
//    externo so agenda nos dias cadastrados da cidade/bairro e remarcar fora
//    deles vira pedido ao gestor;
//  - liberacao ate uma data (10/12, migration 20261210000001): solta as Datas
//    Programadas e o limite de 3 remarcacoes (config/travasAgendamento).
// O banco aplica as mesmas regras; aqui e para a tela avisar antes.
//
// Valor compartilhado entre os componentes (modulo). Relido ao abrir uma tela
// que usa e ao voltar para o app, no maximo uma vez por minuto: o gestor muda
// a regra com o cobrador de app aberto.

const CHAVE_TRAVA = "trava_datas_programadas";
const CHAVE_LIBERACAO = "travas_liberadas_ate";
const VALIDADE_MS = 60_000;

interface Travas {
  /** Trava das Datas Programadas ligada. */
  datasProgramadas: boolean;
  /** YYYY-MM-DD ou null (sem liberacao). Pode ja ter vencido. */
  liberadaAte: string | null;
}

let atual: Travas | null = null;
let lidoEm = 0;
let carga: Promise<void> | null = null;
const ouvintes = new Set<(v: Travas) => void>();

const publicar = (v: Travas) => {
  atual = v;
  ouvintes.forEach((fn) => fn(v));
};

const carregar = (): Promise<void> => {
  if (atual && Date.now() - lidoEm < VALIDADE_MS) return Promise.resolve();
  if (!carga) {
    carga = (async () => {
      const { data, error } = await supabase
        .from("configuracoes_sistema")
        .select("chave, valor")
        .in("chave", [CHAVE_TRAVA, CHAVE_LIBERACAO]);
      if (error) {
        // Sem a leitura a tela fica com o ultimo valor (ou so sugestao); o
        // banco continua aplicando as travas.
        console.error("Erro ao ler as travas do agendamento:", error);
        return;
      }
      const valor = (chave: string) =>
        data?.find((c) => c.chave === chave)?.valor;
      const ate = valor(CHAVE_LIBERACAO);
      lidoEm = Date.now();
      publicar({
        datasProgramadas: valor(CHAVE_TRAVA) === true,
        liberadaAte: typeof ate === "string" ? ate : null,
      });
    })().finally(() => {
      carga = null;
    });
  }
  return carga;
};

const gravar = async (chave: string, valor: boolean | string | null) => {
  const { error } = await supabase.rpc("definir_configuracao_sistema", {
    p_chave: chave,
    p_valor: valor,
  });
  if (error) throw error;
};

export const useTravasAgendamento = () => {
  const [travas, setTravas] = useState<Travas>(
    atual ?? { datasProgramadas: false, liberadaAte: null },
  );
  const [carregando, setCarregando] = useState(atual === null);

  useEffect(() => {
    ouvintes.add(setTravas);
    if (atual) setTravas(atual);
    void carregar().finally(() => setCarregando(false));
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void carregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      ouvintes.delete(setTravas);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, []);

  /** So gestor (o banco recusa os demais). */
  const definirDatasProgramadas = useCallback(async (valor: boolean) => {
    await gravar(CHAVE_TRAVA, valor);
    publicar({ liberadaAte: atual?.liberadaAte ?? null, datasProgramadas: valor });
  }, []);

  /** So gestor. YYYY-MM-DD libera ate o dia (inclusive); null encerra. */
  const definirLiberacao = useCallback(async (ate: string | null) => {
    await gravar(CHAVE_LIBERACAO, ate);
    publicar({
      datasProgramadas: atual?.datasProgramadas ?? false,
      liberadaAte: ate,
    });
  }, []);

  return {
    ...travas,
    carregando,
    recarregar: carregar,
    definirDatasProgramadas,
    definirLiberacao,
  };
};
