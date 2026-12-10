import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  ArrowLeft,
  Calendar,
  DollarSign,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Scissors,
  Settings,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { PWAInstallButton } from '../components/PWAInstallButton.tsx';
import { AlertBanner } from '../components/ui.tsx';
import { apiAdmin } from '../lib/api.ts';
import { auth, googleAuthProvider } from '../lib/firebase.ts';
import { AdminAgendaTab } from './admin/AdminAgendaTab.tsx';
import { AdminCustomersTab } from './admin/AdminCustomersTab.tsx';
import { AdminDashboardTab } from './admin/AdminDashboardTab.tsx';
import { AdminFinanceTab } from './admin/AdminFinanceTab.tsx';
import { AdminInventoryTab } from './admin/AdminInventoryTab.tsx';
import { AdminSalesTab } from './admin/AdminSalesTab.tsx';
import { AdminServicesTab } from './admin/AdminServicesTab.tsx';
import { AdminSettingsTab } from './admin/AdminSettingsTab.tsx';
import { AdminWhatsAppTab } from './admin/AdminWhatsAppTab.tsx';

type AdminTabId =
  | 'dashboard'
  | 'agenda'
  | 'services'
  | 'customers'
  | 'inventory'
  | 'sales'
  | 'finance'
  | 'whatsapp'
  | 'settings';

const NAV_ITEMS: Array<{ id: AdminTabId; label: string; icon: React.ReactNode }> = [
  { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'agenda', label: 'Agenda', icon: <Calendar className="h-4 w-4" /> },
  { id: 'services', label: 'Serviços & Combos', icon: <Scissors className="h-4 w-4" /> },
  { id: 'customers', label: 'Clientes', icon: <Users className="h-4 w-4" /> },
  { id: 'inventory', label: 'Produtos & Estoque', icon: <Package className="h-4 w-4" /> },
  { id: 'sales', label: 'Vendas (PDV)', icon: <ShoppingBag className="h-4 w-4" /> },
  { id: 'finance', label: 'Financeiro', icon: <DollarSign className="h-4 w-4" /> },
  { id: 'whatsapp', label: 'WhatsApp', icon: <MessageSquare className="h-4 w-4" /> },
  { id: 'settings', label: 'Configurações', icon: <Settings className="h-4 w-4" /> },
];

export const AdminPortal: React.FC<{ onBackPublic: () => void }> = ({
  onBackPublic,
}) => {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminProfile, setAdminProfile] = useState<{
    uid: string;
    email: string;
    name: string;
  } | null>(null);
  const [authError, setAuthError] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTabId>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      setAuthReady(true);
      setAuthError('');

      if (!user) {
        setAdminProfile(null);
        return;
      }

      setVerifying(true);
      try {
        const me = await apiAdmin<{ uid: string; email: string; name: string }>('/me');
        setAdminProfile(me);
      } catch (err) {
        setAdminProfile(null);
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Esta conta não possui autorização administrativa.'
        );
      } finally {
        setVerifying(false);
      }
    });
    return () => unsub();
  }, []);

  const handleLogin = async () => {
    setAuthError('');
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Falha ao iniciar login com Google.'
      );
    }
  };

  const handleLogout = async () => {
    await signOut(auth);
    setAdminProfile(null);
  };

  if (!authReady || verifying) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F8F7] p-4">
        <div className="text-sm text-zinc-600">Verificando sessão administrativa...</div>
      </div>
    );
  }

  if (!fbUser || !adminProfile) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F8F7] p-4">
        <div className="w-full max-w-md rounded-xl border border-zinc-200 bg-white p-8 shadow-sm">
          <button
            type="button"
            onClick={onBackPublic}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar à página pública
          </button>

          <h1 className="mt-5 font-display text-2xl font-semibold text-zinc-900">
            Painel Administrativo
          </h1>
          <p className="mt-2 text-sm text-zinc-600">
            Área restrita ao barbeiro responsável para gerenciar agendamentos, clientes, estoque, vendas e financeiro.
          </p>

          {authError && (
            <div className="mt-4">
              <AlertBanner type="error" message={authError} />
            </div>
          )}

          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={handleLogin}
              className="w-full rounded-lg bg-[#141416] px-4 py-3 text-sm font-medium text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              Entrar com Google (Administrador)
            </button>

            {fbUser && (
              <button
                type="button"
                onClick={handleLogout}
                className="w-full rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer"
              >
                Sair da conta atual ({fbUser.email})
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const renderTab = () => {
    switch (activeTab) {
      case 'dashboard':
        return <AdminDashboardTab onNavigateTab={(t) => setActiveTab(t as AdminTabId)} />;
      case 'agenda':
        return <AdminAgendaTab />;
      case 'services':
        return <AdminServicesTab />;
      case 'customers':
        return <AdminCustomersTab />;
      case 'inventory':
        return <AdminInventoryTab />;
      case 'sales':
        return <AdminSalesTab />;
      case 'finance':
        return <AdminFinanceTab />;
      case 'whatsapp':
        return <AdminWhatsAppTab />;
      case 'settings':
        return <AdminSettingsTab />;
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F8F7] text-[#141416] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-zinc-200 lg:bg-white">
        <div className="flex h-16 items-center justify-between border-b border-zinc-200 px-5">
          <span className="font-display text-base font-semibold text-zinc-900 truncate">
            Painel da Barbearia
          </span>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === item.id
                  ? 'bg-[#141416] text-white'
                  : 'text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="border-t border-zinc-200 p-4 space-y-3">
          <PWAInstallButton />
          <div className="text-xs text-zinc-500 truncate">{adminProfile.email}</div>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackPublic}
              className="text-xs font-medium text-zinc-700 hover:text-zinc-900 cursor-pointer"
            >
              Ver site público
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:text-red-800 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sair
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Header + Drawer */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-800 cursor-pointer"
          >
            <Menu className="h-4 w-4" />
            Menu
          </button>
          <span className="font-display text-sm font-semibold text-zinc-900">
            {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
          </span>
          <button
            type="button"
            onClick={onBackPublic}
            className="text-xs font-medium text-[#855A22] cursor-pointer"
          >
            Site Público
          </button>
        </header>

        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-black/50"
              onClick={() => setMobileNavOpen(false)}
            />
            <div className="relative z-10 flex w-72 flex-col bg-white p-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-zinc-200 pb-3">
                <span className="font-display text-base font-semibold">Navegação</span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  className="rounded p-1 text-zinc-500"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="mt-3 flex-1 space-y-1">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-medium ${
                      activeTab === item.id
                        ? 'bg-[#141416] text-white'
                        : 'text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                ))}
              </nav>
              <div className="border-t border-zinc-200 pt-3 space-y-3">
                <PWAInstallButton />
                <div className="text-xs text-zinc-500 truncate">{adminProfile.email}</div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sair
                </button>
              </div>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 lg:p-8">
          {renderTab()}
        </main>
      </div>
    </div>
  );
};
