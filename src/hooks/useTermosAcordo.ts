import { zipSync } from "fflate";
import { useCollection } from "../contexts/CollectionContext";
import { Acordo, AcordoParcela, AcordoTitulo, ClientGroup } from "../types";
import { nomeJuridicoCliente } from "../utils/clienteNome";
import { lojaDosTitulos, resolverCredorAcordo } from "../utils/credorAcordo";
import { baixarArquivo } from "../utils/baixarArquivo";
import { gerarTermoAcordoPdf, nomeArquivoTermoAcordo } from "../utils/termoAcordo";
import { todayLocalStr } from "../config/visitStatus";

// Termo de Acordo em PDF (30/12): montagem unica para o detalhe do acordo e
// para baixar varios de uma vez (App × Sistema da loja).

interface DadosTermo {
  acordo: Acordo;
  titulos: AcordoTitulo[];
  parcelas: AcordoParcela[];
}

/** Acordos buscados ao mesmo tempo: poucos, para nao pesar no banco. */
const AO_MESMO_TEMPO = 3;

const enderecoDe = (g: ClientGroup | undefined): string =>
  g
    ? [
        [g.address, g.number].filter(Boolean).join(", "),
        g.complemento,
        g.neighborhood,
        g.cep ? `CEP: ${g.cep}` : "",
        [g.city, g.state].filter(Boolean).join("/"),
      ]
        .filter(Boolean)
        .join(", ")
    : "";

export const useTermosAcordo = () => {
  const { fetchAcordoDetalhe, getClientGroups, cadastroCredor, clientesRegistry } =
    useCollection();

  const montar = async (
    { acordo, titulos, parcelas }: DadosTermo,
    grupos: ClientGroup[],
  ) => {
    const grupo = grupos.find((g) => g.document === acordo.clientDocument);
    const pdf = await gerarTermoAcordoPdf({
      acordo,
      titulos,
      parcelas,
      // Loja dos títulos, com os dados vigentes quando o acordo foi
      // criado (trocar a chave hoje não muda o Termo de ontem).
      empresa: resolverCredorAcordo(
        cadastroCredor,
        lojaDosTitulos(titulos),
        acordo.createdAt,
      ),
      devedor: {
        // Razao social do CPF/CNPJ (ERP) quando existe; senao o nome
        // gravado no acordo.
        nome: nomeJuridicoCliente(
          clientesRegistry.get(acordo.clientDocument)?.razao_social,
          acordo.clientName || grupo?.client || acordo.clientDocument,
        ),
        documento: acordo.clientDocument,
        endereco: enderecoDe(grupo) || "endereço não informado",
      },
    });
    return { nome: nomeArquivoTermoAcordo(acordo), pdf };
  };

  const baixarTermo = async (dados: DadosTermo): Promise<void> => {
    const { nome, pdf } = await montar(dados, getClientGroups());
    pdf.save(nome);
  };

  /** Um acordo sai em PDF; varios, num .zip so (o navegador bloqueia muitos
   * downloads seguidos). Devolve os ids que falharam: os demais baixam. */
  const baixarTermos = async (
    ids: string[],
    aoAvancar?: (feitos: number) => void,
  ): Promise<string[]> => {
    const grupos = getClientGroups();
    const prontos = new Map<string, { nome: string; bytes: Uint8Array }>();
    const falhas: string[] = [];
    const fila = [...ids];
    let feitos = 0;
    const trabalhar = async () => {
      for (let id = fila.shift(); id; id = fila.shift()) {
        try {
          const { nome, pdf } = await montar(await fetchAcordoDetalhe(id), grupos);
          prontos.set(id, { nome, bytes: new Uint8Array(pdf.output("arraybuffer")) });
        } catch (e) {
          console.error("Erro ao gerar o Termo de Acordo:", id, e);
          falhas.push(id);
        }
        aoAvancar?.(++feitos);
      }
    };
    await Promise.all(Array.from({ length: AO_MESMO_TEMPO }, trabalhar));

    if (prontos.size === 1) {
      const [{ nome, bytes }] = prontos.values();
      baixarArquivo(bytes, "application/pdf", nome);
    } else if (prontos.size > 1) {
      const arquivos: Record<string, Uint8Array> = {};
      // Na ordem pedida; cliente com mais de um acordo ganha (2), (3)...
      ids.forEach((id) => {
        const p = prontos.get(id);
        if (!p) return;
        let nome = p.nome;
        for (let n = 2; nome in arquivos; n++)
          nome = p.nome.replace(/\.pdf$/, ` (${n}).pdf`);
        arquivos[nome] = p.bytes;
      });
      baixarArquivo(
        zipSync(arquivos, { level: 0 }),
        "application/zip",
        `Termos de Acordo - ${todayLocalStr()}.zip`,
      );
    }
    return falhas;
  };

  return { baixarTermo, baixarTermos };
};
