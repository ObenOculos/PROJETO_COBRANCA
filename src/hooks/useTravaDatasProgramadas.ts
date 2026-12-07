import { useCallback, useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

// Trava das Datas Programadas (07/12/2026, migration 20261207000001):
// liga/desliga em Configuracoes > Agendamento. Ligada, o cobrador externo so
// agenda nos dias cadastrados da cidade/bairro e remarcar fora deles vira
// pedido ao gestor. O banco aplica a mesma regra (trigger + reagendar_visita);
// aqui e para a tela avisar antes.
//
// Valor compartilhado entre os componentes (modulo), lido uma vez por sessao
// e atualizado na hora quando o gestor muda a chave.

const CHAVE = "trava_datas_programadas";

let valorAtual: boolean | null = null;
let carga: Promise<boolean> | null = null;
const ouvintes = new Set<(v: boolean) => void>();

const publicar = (v: boolean) => {
  valorAtual = v;
  ouvintes.forEach((fn) => fn(v));
};

const carregar = (): Promise<boolean> => {
  if (!carga) {
    carga = (async () => {
      const { data, error } = await supabase
        .from("configuracoes_sistema")
        .select("valor")
        .eq("chave", CHAVE)
        .maybeSingle();
      if (error) {
        // Sem a leitura a tela fica como antes (so sugestao); o banco
        // continua aplicando a trava se estiver ligada.
        console.error("Erro ao ler a trava das Datas Programadas:", error);
        carga = null;
        return false;
      }
      const v = data?.valor === true;
      publicar(v);
      return v;
    })();
  }
  return carga;
};

export const useTravaDatasProgramadas = () => {
  const [ligada, setLigada] = useState<boolean>(valorAtual ?? false);
  const [carregando, setCarregando] = useState(valorAtual === null);

  useEffect(() => {
    ouvintes.add(setLigada);
    if (valorAtual === null) {
      carregar().finally(() => setCarregando(false));
    }
    return () => {
      ouvintes.delete(setLigada);
    };
  }, []);

  /** So gestor (o banco recusa os demais). */
  const definir = useCallback(async (valor: boolean) => {
    const { error } = await supabase.rpc("definir_configuracao_sistema", {
      p_chave: CHAVE,
      p_valor: valor,
    });
    if (error) throw error;
    publicar(valor);
  }, []);

  return { ligada, carregando, definir };
};
