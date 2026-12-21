import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { TransferManagerProvider } from './context/TransferManagerContext.tsx';
import { AppShell } from './components/AppShell.tsx';
import { AuthPage } from './pages/AuthPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { SendFilePage } from './pages/SendFilePage.tsx';
import { ReceiveFilePage } from './pages/ReceiveFilePage.tsx';
import { ActiveTransfersPage } from './pages/ActiveTransfersPage.tsx';
import { GamesPage } from './pages/GamesPage.tsx';
import { AccountSettingsPage } from './pages/settings/AccountSettingsPage.tsx';
import { GamingSettingsPage } from './pages/settings/GamingSettingsPage.tsx';
import { PrivacySecurityPage } from './pages/settings/PrivacySecurityPage.tsx';
import { NotificationsPage } from './pages/settings/NotificationsPage.tsx';
import { AppearancePage } from './pages/settings/AppearancePage.tsx';
import { HelpSupportPage } from './pages/HelpSupportPage.tsx';

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm">
        Loading workspace...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/auth" replace />;
  }
  return <>{children}</>;
};

const PublicAuthRoute: React.FC = () => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm">
        Loading...
      </div>
    );
  }
  if (user) {
    return <Navigate to="/dashboard" replace />;
  }
  return <AuthPage />;
};

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <TransferManagerProvider>
          <Routes>
            <Route path="/auth" element={<PublicAuthRoute />} />
            <Route
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/send" element={<SendFilePage />} />
              <Route path="/receive" element={<ReceiveFilePage />} />
              <Route path="/transfers" element={<ActiveTransfersPage />} />
              <Route path="/games" element={<GamesPage />} />
              <Route path="/settings/account" element={<AccountSettingsPage />} />
              <Route path="/settings/gaming" element={<GamingSettingsPage />} />
              <Route path="/settings/privacy" element={<PrivacySecurityPage />} />
              <Route path="/settings/notifications" element={<NotificationsPage />} />
              <Route path="/settings/appearance" element={<AppearancePage />} />
              <Route path="/help" element={<HelpSupportPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </TransferManagerProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
