// Ponto de chegada vazio para modulos do app que o conector NAO pode carregar
// (cliente do Supabase do navegador e o que ele puxa). Ver o comentario
// "Por que o deno.json desvia modulos" no index.ts.
export const supabase = undefined as never;
export default undefined;
// Tipos que src/types/index.ts importa de services/clientesRegistry (so tipo:
// nada disso roda no conector).
// deno-lint-ignore no-explicit-any
export type ClientesRegistry = any;
// deno-lint-ignore no-explicit-any
export type ClienteCadastro = any;
