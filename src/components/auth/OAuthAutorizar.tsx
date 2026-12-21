import React, { useEffect, useState } from "react";
import { Check, Loader2, ShieldCheck, X, AlertCircle } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { supabase } from "../../lib/supabase";
import LoginForm from "./LoginForm";

/**
 * Tela de autorizacao do OAuth: onde o gestor deixa o ChatGPT consultar a
 * Cobranca (docs/PLANO_CONECTOR_MCP.md, Etapa 2; mesma receita do OPTISTOCK).
 *
 * Quem abre e o servidor OAuth do Supabase (Authentication -> OAuth Server,
 * "Authorization Path" = /oauth/autorizar), com `?authorization_id=...`.
 * O App escolhe esta tela pelo endereco (o app nao tem roteador) e NAO monta
 * o CollectionProvider: aprovar o ChatGPT nao precisa carregar a carteira
 * (custo do Supabase, plano Micro).
 *
 * So gestor aprova: o conector (mcp-cobranca) recusa qualquer outro perfil.
 * Aprovar aqui e ser barrado depois deixaria o cobrador achando que funcionou.
 */
const OAuthAutorizar: React.FC = () => {
  const { user, isLoading, logout } = useAuth();
  const authorizationId = new URLSearchParams(window.location.search).get(
    "authorization_id",
  );

  const [cliente, setCliente] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState<"permitir" | "recusar" | null>(
    null,
  );

  const ehGestor = user?.type === "manager";

  useEffect(() => {
    if (!user || !authorizationId || !ehGestor) return;
    let cancelado = false;
    void supabase.auth.oauth
      .getAuthorizationDetails(authorizationId)
      .then(({ data, error }) => {
        if (cancelado) return;
        if (error || !data) {
          setErro(error?.message ?? "Não foi possível ler o pedido de acesso.");
          return;
        }
        // Ja autorizado antes: o Supabase devolve direto a volta ao ChatGPT.
        if (data.redirect_url && !data.authorization_id) {
          window.location.assign(data.redirect_url);
          return;
        }
        setCliente(data.client?.name || "Um aplicativo");
      });
    return () => {
      cancelado = true;
    };
  }, [user, authorizationId, ehGestor]);

  const responder = async (acao: "permitir" | "recusar") => {
    if (!authorizationId) return;
    setEnviando(acao);
    const { data, error } =
      acao === "permitir"
        ? await supabase.auth.oauth.approveAuthorization(authorizationId, {
            skipBrowserRedirect: true,
          })
        : await supabase.auth.oauth.denyAuthorization(authorizationId, {
            skipBrowserRedirect: true,
          });
    if (error || !data?.redirect_url) {
      setErro(error?.message ?? "Não foi possível responder ao pedido.");
      setEnviando(null);
      return;
    }
    // Volta ao ChatGPT, que termina a conexao sozinho.
    window.location.assign(data.redirect_url);
  };

  // Sem sessao: o login de sempre; depois de entrar, o endereco (com o
  // authorization_id) continua o mesmo e esta tela segue.
  if (!user) {
    if (isLoading) return <Carregando texto="Carregando" />;
    return <LoginForm />;
  }

  let corpo: React.ReactNode;
  if (!authorizationId) {
    corpo = (
      <Aviso
        titulo="Endereço incompleto"
        texto="Falta o código do pedido. Volte ao ChatGPT e comece a conexão de novo."
      />
    );
  } else if (!ehGestor) {
    corpo = (
      <div className="space-y-4">
        <Aviso
          titulo="Só o gestor pode ligar o ChatGPT"
          texto="Entre com a conta de gestor. Os números da cobrança não ficam abertos para outros perfis."
        />
        <button
          type="button"
          onClick={() => logout()}
          className="w-full rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
        >
          Entrar com outra conta
        </button>
      </div>
    );
  } else if (erro) {
    corpo = <Aviso titulo="Não deu certo" texto={erro} />;
  } else if (!cliente) {
    corpo = <Carregando texto="Lendo o pedido de acesso" inline />;
  } else {
    corpo = (
      <div className="space-y-6">
        <div className="space-y-2 text-center">
          <h2 className="text-xl font-bold text-gray-900">
            {cliente} quer consultar a Cobrança
          </h2>
          <p className="text-sm text-gray-600">
            Entrando como{" "}
            <span className="font-medium text-gray-900">{user.name}</span>
          </p>
        </div>

        <ul className="space-y-3 text-sm text-gray-700">
          <li className="flex gap-3">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
            Ler os totais de inadimplência e recuperação, da empresa, por loja
            e por cobrador.
          </li>
          <li className="flex gap-3">
            <X className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            Não vê dados de cliente e não muda, não apaga nem cria nada no app.
          </li>
          <li className="flex gap-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            Dá para desligar quando quiser, nas configurações do ChatGPT.
          </li>
        </ul>

        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <button
            type="button"
            disabled={enviando !== null}
            onClick={() => void responder("recusar")}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            {enviando === "recusar" && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            Recusar
          </button>
          <button
            type="button"
            disabled={enviando !== null}
            onClick={() => void responder("permitir")}
            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {enviando === "permitir" && (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            Permitir
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 shadow-lg">
            <ShieldCheck className="h-7 w-7 text-white" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900">
            Sistema de Cobrança
          </h1>
        </div>
        <div className="rounded-3xl border border-white/20 bg-white/90 p-6 shadow-2xl sm:p-8">
          {corpo}
        </div>
      </div>
    </div>
  );
};

const Aviso: React.FC<{ titulo: string; texto: string }> = ({
  titulo,
  texto,
}) => (
  <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
    <div>
      <p className="text-sm font-semibold text-amber-900">{titulo}</p>
      <p className="mt-1 text-sm text-amber-800">{texto}</p>
    </div>
  </div>
);

const Carregando: React.FC<{ texto: string; inline?: boolean }> = ({
  texto,
  inline,
}) => (
  <div
    className={`flex items-center justify-center gap-2 text-sm text-gray-600 ${inline ? "py-6" : "min-h-screen"}`}
  >
    <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
    {texto}
  </div>
);

export default OAuthAutorizar;
