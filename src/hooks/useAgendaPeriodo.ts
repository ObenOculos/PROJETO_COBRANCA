import { useEffect, useState } from "react";
import { buscarComCacheTela, lerCacheTela } from "../utils/cacheTela";
import { supabase } from "../lib/supabase";
import { comRetentativa } from "../utils/supabaseRetry";

/** Agendados de um cobrador: a foto de agora + o periodo do filtro. */
export interface AgendaCobrador {
  /** Foto de agora (nao depende do periodo): sem registro ainda, de
   * qualquer data = atrasados + faltamHoje + proximos. */
  emAberto: number;
  /** Em aberto com a data ja passada (ninguem registrou). */
  atrasados: number;
  faltamHoje: number;
  proximos: number;
  /** Periodo do filtro: agendamentos com data nele e o que houve com eles. */
  periodoTotal: number;
  periodoFeitos: number;
  periodoRemarcados: number;
  periodoSemRegistro: number;
  /** Agendamentos novos marcados no periodo (sem contar remarcacao). */
  periodoNovos: number;
}

export const AGENDA_VAZIA: AgendaCobrador = {
  emAberto: 0,
  atrasados: 0,
  faltamHoje: 0,
  proximos: 0,
  periodoTotal: 0,
  periodoFeitos: 0,
  periodoRemarcados: 0,
  periodoSemRegistro: 0,
  periodoNovos: 0,
};

/** Soma a agenda de varios cobradores (visao geral do gestor). */
/** Agendados (03/12, decisao do usuario): so o que tem data HOJE ou depois.
 * O que passou da data e "atrasado" -- os dois nunca somam juntos. */
export const agendadosDaqui = (a: AgendaCobrador): number =>
  a.faltamHoje + a.proximos;

export function somarAgendas(lista: AgendaCobrador[]): AgendaCobrador {
  const total = { ...AGENDA_VAZIA };
  lista.forEach((a) => {
    (Object.keys(total) as (keyof AgendaCobrador)[]).forEach((k) => {
      total[k] += a[k];
    });
  });
  return total;
}

/**
 * Agendados por cobrador -- RPC agenda_periodo (migration
 * 20261203000001). Toda a regra (fuso, feito/remarcado/atrasado, novos)
 * mora la. "Clientes acionados" nao e daqui: useAtendimentosPeriodo.
 *
 * `collectorId` restringe a um cobrador (obrigatorio para quem nao e
 * gestor -- a RPC recusa o contrario); "" = nao busca (tela que ainda nao
 * sabe o cobrador ou nao precisa). `versao` muda para reler (ex.: depois de
 * um registro novo).
 */
export function useAgendaPeriodo(
  dateFrom: string,
  dateTo: string,
  collectorId?: string,
  versao?: number,
): { agenda: Map<string, AgendaCobrador> | null; erro: boolean } {
  const base = `${dateFrom}|${dateTo}|${collectorId ?? ""}`;
  const chave = `agendaPeriodo|${base}|${versao ?? 0}`;
  const [estado, setEstado] = useState<{
    base: string;
    valor: Map<string, AgendaCobrador>;
  } | null>(() => {
    const c = lerCacheTela<Map<string, AgendaCobrador>>(chave);
    return c ? { base, valor: c.valor } : null;
  });
  const [erro, setErro] = useState(false);

  useEffect(() => {
    if (collectorId === "") return;
    let cancelled = false;
    setErro(false);
    const cache = lerCacheTela<Map<string, AgendaCobrador>>(chave);
    if (cache) {
      setEstado({ base, valor: cache.valor });
      if (cache.fresco) return;
    }
    const buscar = async (): Promise<Map<string, AgendaCobrador>> => {
      const { data, error } = await comRetentativa(() =>
        supabase.rpc("agenda_periodo", {
          p_inicio: dateFrom,
          p_fim: dateTo,
          p_collector: collectorId ?? null,
        }),
      );
      if (error) throw error;
      const mapa = new Map<string, AgendaCobrador>();
      (data ?? []).forEach((r) => {
        mapa.set(r.collector_id, {
          emAberto: Number(r.em_aberto) || 0,
          atrasados: Number(r.atrasados) || 0,
          faltamHoje: Number(r.faltam_hoje) || 0,
          proximos: Number(r.proximos) || 0,
          periodoTotal: Number(r.periodo_total) || 0,
          periodoFeitos: Number(r.periodo_feitos) || 0,
          periodoRemarcados: Number(r.periodo_remarcados) || 0,
          periodoSemRegistro: Number(r.periodo_sem_registro) || 0,
          periodoNovos: Number(r.periodo_novos) || 0,
        });
      });
      return mapa;
    };
    buscarComCacheTela(chave, buscar)
      .then((valor) => {
        if (!cancelled) setEstado({ base, valor });
      })
      .catch((err) => {
        console.error("Erro ao buscar os agendados:", err);
        if (!cancelled) setErro(true);
      });
    return () => {
      cancelled = true;
    };
    // `chave` ja carrega o periodo, o cobrador e a versao.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  return {
    agenda: estado && estado.base === base ? estado.valor : null,
    erro,
  };
}
