import React from "react";
import { ClientGroup } from "../types";
import { useCollection } from "../contexts/CollectionContext";
import { rotuloDaVenda } from "../filters/sales";

/**
 * Acordo por venda (17/12, decisao do usuario: "pode ter mais de um acordo
 * ativo, mas sempre ter uma notificacao ao fazer isso"). Aparece no Fazer
 * acordo e na Simulacao quando o cliente ja tem acordo ativo: diz quais
 * vendas ja estao em acordo e que este sera mais um, so com as outras.
 */
export function useAcordosAtivosDoCliente(client: ClientGroup) {
  const { getAcordosAtivosDoCliente, acordoAtivoOverdueMap } = useCollection();
  const acordos = getAcordosAtivosDoCliente(client.document);
  const titulosEmAcordo = acordoAtivoOverdueMap.titulosEmAcordo;
  const vendasEmAcordo = React.useMemo(() => {
    const lista: string[] = [];
    if (!titulosEmAcordo) return lista;
    client.sales?.forEach((sale) => {
      const emAcordo = sale.installments?.some((i) =>
        titulosEmAcordo.has(i.id_parcela),
      );
      if (!emAcordo) return;
      const rotulo = rotuloDaVenda(sale.saleNumber, sale.installments ?? []);
      if (!lista.includes(rotulo)) lista.push(rotulo);
    });
    return lista;
  }, [client.sales, titulosEmAcordo]);
  return { acordos, vendasEmAcordo, titulosEmAcordo };
}
