import React, { useState, useEffect, useMemo } from "react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import {
  CollectionProvider,
  useCollection,
} from "./contexts/CollectionContext";
import { LoadingProvider, useLoading } from "./contexts/LoadingContext";
import {
  Notification,
  NotificationProvider,
} from "./contexts/NotificationContext";
import LoginForm from "./components/auth/LoginForm";
import OAuthAutorizar from "./components/auth/OAuthAutorizar";
import Header from "./components/common/Header";
import ManagerDashboard from "./components/dashboard/ManagerDashboard";
import CollectorDashboard from "./components/dashboard/CollectorDashboard";
import GlobalLoading from "./components/common/GlobalLoading";
import OfflineIndicator from "./components/common/OfflineIndicator";
import { navigationItems } from "./config/navigation";
import { usePendenciasCorrecoes } from "./services/pendenciasCorrecoes";

import LembreteAcordosFinanceiro from "./components/dashboard/LembreteAcordosFinanceiro";
import { limparLembreteVisto } from "./utils/lembreteAcordos";
import AppFinanceiro from "./financeiro/AppFinanceiro";
import VersionChecker from "./components/common/VersionChecker"; // Import VersionChecker

const AppContent: React.FC = () => {
  const { user, isLoading: authLoading } = useAuth();
  const { loading: collectionLoading, getPendingCancellationRequests } =
    useCollection();
  const { isLoading: globalLoading, loadingMessage } = useLoading();

  // Estado para gerenciar aba ativa do manager
  const [managerActiveTab, setManagerActiveTab] = useState(() => {
    const savedTab = localStorage.getItem("managerActiveTab");
    // "performance" (Desempenho) saiu do menu em 16/11: cai no Resumo.
    if (savedTab === "performance") return "collectors-summary";
    // Upload e Config. de Acordos viraram abas de Configuracoes Gerais (16/11).
    if (savedTab === "database-upload" || savedTab === "acordo-config") {
      try {
        localStorage.setItem(
          "managerConfigView",
          savedTab === "database-upload" ? "upload" : "acordos",
        );
      } catch {
        // sem storage: abre em Usuarios
      }
      return "users";
    }
    // "stores" (Desempenho Loja) virou a aba Por loja do Resumo Geral (25/11).
    if (savedTab === "stores") {
      try {
        localStorage.setItem("resumoGeralAba", "loja");
      } catch {
        // sem storage: abre na Geral
      }
      return "collectors-summary";
    }
    // "carteira-distribuicao" virou a aba Automatica da Atribuicao (16/11).
    if (savedTab === "carteira-distribuicao") {
      try {
        localStorage.setItem("managerAtribuicaoView", "automatica");
      } catch {
        // sem storage: abre na Manual
      }
      return "clients";
    }
    // "visit-tracking" (Acompanhamento) virou aba da pagina Cobradores (16/11).
    if (savedTab === "visit-tracking") {
      try {
        localStorage.setItem("managerSummaryView", "acompanhamento");
      } catch {
        // sem storage: abre no Resumo
      }
      return "collectors-summary";
    }
    return savedTab && savedTab !== "overview" ? savedTab : "collections";
  });

  // Estado para gerenciar aba ativa do collector
  const [collectorActiveTab, setCollectorActiveTab] = useState(() => {
    const savedTab = localStorage.getItem("collectorActiveTab");
    return savedTab && savedTab !== "overview" ? savedTab : "collections";
  });

  // Estado para controlar transições suaves entre loadings
  const [loadingState, setLoadingState] = useState({
    show: true,
    message: "Verificando sessão...",
  });

  useEffect(() => {
    // Prioridade de loading: auth > collection > global
    if (authLoading) {
      setLoadingState({
        show: true,
        message: "Verificando sessão...",
      });
    } else if (user && collectionLoading) {
      setLoadingState({
        show: true,
        // A carga de collections publica o progresso ("X de Y títulos") pelo
        // LoadingContext; sem isso a mensagem ficaria estatica o tempo todo.
        message: loadingMessage || "Carregando dados...",
      });
    } else if (globalLoading) {
      setLoadingState({
        show: true,
        message: loadingMessage || "Carregando...",
      });
    } else {
      // Pequeno delay antes de esconder o loading para evitar flash
      const timer = setTimeout(() => {
        setLoadingState({
          show: false,
          message: "",
        });
      }, 100);

      return () => clearTimeout(timer);
    }
  }, [authLoading, user, collectionLoading, globalLoading, loadingMessage]);

  const tabs = useMemo(() => {
    if (!user) return [];
    return navigationItems
      .filter((item) => item.roles.includes(user.type))
      .map((item) => {
        const name =
          user.type === "manager"
            ? item.managerName
            : item.collectorName || item.managerName;
        const icon =
          user.type === "manager"
            ? item.managerIcon
            : item.collectorIcon || item.managerIcon;
        return { id: item.id, name, icon };
      });
  }, [user]);

  // Clique em notificacao com destino: troca a aba aqui (dono da aba ativa);
  // o dashboard aberto aplica os filtros ao ouvir o mesmo evento.
  useEffect(() => {
    const listener = (e: Event) => {
      const destino = (e as CustomEvent<Notification>).detail?.destino;
      const aba = destino?.aba;
      if (!aba || !user) return;
      // Correcoes ainda nao montada: abre direto na subaba pedida.
      if (destino?.correcoes) localStorage.setItem("correcoesVisao", destino.correcoes);
      if (user.type === "manager") {
        setManagerActiveTab(aba);
        localStorage.setItem("managerActiveTab", aba);
      } else {
        setCollectorActiveTab(aba);
        localStorage.setItem("collectorActiveTab", aba);
      }
    };
    window.addEventListener("notificationClick", listener);
    return () => window.removeEventListener("notificationClick", listener);
  }, [user]);

  // Saiu da conta: o lembrete de acordos volta no proximo login.
  useEffect(() => {
    if (!authLoading && !user) limparLembreteVisto();
  }, [authLoading, user]);

  // Ponto vermelho no menu "Correções" (pedidos sem decisão).
  const pendingCorrecoes = usePendenciasCorrecoes(user?.type === "manager");

  // Mostra loading baseado no estado controlado
  if (loadingState.show) {
    return <GlobalLoading message={loadingState.message} />;
  }

  // Se não há usuário, mostra tela de login
  if (!user) {
    return <LoginForm />;
  }

  // Usuário logado e todos os dados carregados - mostra a aplicação
  const handleManagerTabChange = (tabId: string) => {
    setManagerActiveTab(tabId);
    localStorage.setItem("managerActiveTab", tabId);
  };

  const handleCollectorTabChange = (tabId: string) => {
    setCollectorActiveTab(tabId);
    localStorage.setItem("collectorActiveTab", tabId);
  };

  const pendingCancellations =
    user?.type === "manager" ? getPendingCancellationRequests() : [];

  return (
    <div className="flex h-screen transition-colors duration-300">
      <Header
        tabs={tabs}
        activeTab={
          user?.type === "manager" ? managerActiveTab : collectorActiveTab
        }
        onTabChange={
          user?.type === "manager"
            ? handleManagerTabChange
            : handleCollectorTabChange
        }
        pendingCancellations={pendingCancellations.length}
        pendingCorrecoes={pendingCorrecoes}
      />
      <main className="flex-1 overflow-y-auto text-gray-900 dark:text-dark-text transition-colors duration-300">
        {user.type === "manager" ? (
          <ManagerDashboard
            activeTab={managerActiveTab}
            onTabChange={handleManagerTabChange}
          />
        ) : (
          <CollectorDashboard
            activeTab={collectorActiveTab}
            onTabChange={handleCollectorTabChange}
          />
        )}
      </main>
      <LembreteAcordosFinanceiro key={user.id} />
      <OfflineIndicator />
      <SpeedInsights />
    </div>
  );
};

/** Perfil Financeiro tem app proprio, sem os contextos da cobranca. */
const AppPorPerfil: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  if (user?.type !== "financeiro") return <>{children}</>;
  return (
    <>
      <AppFinanceiro />
      <VersionChecker />
    </>
  );
};

function App() {
  useEffect(() => {
    // 🌙 INICIALIZA O DARK MODE GLOBALMENTE

    // 1. Detecta tema salvo no localStorage
    const savedTheme = localStorage.getItem("theme");

    // 2. Se não tem salvo, detecta preferência do OS
    if (!savedTheme) {
      const prefersDark = window.matchMedia(
        "(prefers-color-scheme: dark)",
      ).matches;
      const theme = prefersDark ? "dark" : "light";
      localStorage.setItem("theme", theme);
      applyTheme(theme);
    } else {
      // 3. Se tem salvo, aplica
      applyTheme(savedTheme);
    }
  }, []);

  const applyTheme = (theme: string) => {
    if (theme === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  };

  // Autorizacao do ChatGPT (conector MCP, docs/PLANO_CONECTOR_MCP.md): so o
  // login, sem o CollectionProvider -- aprovar nao precisa carregar a carteira.
  if (window.location.pathname === "/oauth/autorizar") {
    return (
      <LoadingProvider>
        <AuthProvider>
          <OAuthAutorizar />
        </AuthProvider>
      </LoadingProvider>
    );
  }

  return (
    <LoadingProvider>
      <AuthProvider>
        <AppPorPerfil>
          <CollectionProvider>
            <NotificationProvider>
              <AppContent />
              <VersionChecker /> {/* Render VersionChecker here */}
            </NotificationProvider>
          </CollectionProvider>
        </AppPorPerfil>
      </AuthProvider>
    </LoadingProvider>
  );
}

export default App;
