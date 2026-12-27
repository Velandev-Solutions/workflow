import React, { Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { useAuthStore } from './store/authStore';
import { useSocketStore } from './store/socketStore';
import AppLayout from './components/layout/AppLayout';
import ProjectLayout from './components/layout/ProjectLayout';
import { ToastContainer } from './components/Toast';
import { CommandPalette } from './components/CommandPalette';

const Login = React.lazy(() => import('./pages/Login'));
const Register = React.lazy(() => import('./pages/Register'));
const ForgotPassword = React.lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = React.lazy(() => import('./pages/ResetPassword'));
const VerifyEmail = React.lazy(() => import('./pages/VerifyEmail'));
const AcceptInvite = React.lazy(() => import('./pages/AcceptInvite'));
const Dashboard = React.lazy(() => import('./pages/Dashboard'));
const ProjectsList = React.lazy(() => import('./pages/ProjectsList'));
const CreateProject = React.lazy(() => import('./pages/CreateProject'));
const KanbanBoard = React.lazy(() => import('./pages/KanbanBoard'));
const Backlog = React.lazy(() => import('./pages/Backlog'));
const IssueDetail = React.lazy(() => import('./pages/IssueDetail'));
const Reports = React.lazy(() => import('./pages/Reports'));
const Team = React.lazy(() => import('./pages/Team'));
const ProjectSettings = React.lazy(() => import('./pages/ProjectSettings'));
const Profile = React.lazy(() => import('./pages/Profile'));
const AdminPanel = React.lazy(() => import('./pages/AdminPanel'));
const NotificationsPage = React.lazy(() => import('./pages/NotificationsPage'));
const SearchPage = React.lazy(() => import('./pages/SearchPage'));
const AiPlanner = React.lazy(() => import('./pages/AiPlanner'));
const TestCases = React.lazy(() => import('./pages/TestCases'));
const MyDay = React.lazy(() => import('./pages/MyDay'));
const DailyDispatch = React.lazy(() => import('./pages/DailyDispatch'));
const Availability = React.lazy(() => import('./pages/Availability'));
const ProjectDaily = React.lazy(() => import('./pages/ProjectDaily'));
const AiConnect = React.lazy(() => import('./pages/AiConnect'));

function LoadingScreen() {
  return (
    <div className="flex h-screen items-center justify-center bg-gray-50 dark:bg-gray-900">
      <div className="text-center">
        <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-gray-500 dark:text-gray-400">Loading FlowDesk...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const authChecked = useAuthStore(state => state.authChecked);
  if (!authChecked) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <AppLayout>{children}</AppLayout>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const authChecked = useAuthStore(state => state.authChecked);
  const user = useAuthStore(state => state.user) as any;
  if (!authChecked) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user && user.orgRole !== 'owner' && user.orgRole !== 'admin') {
    return <Navigate to="/" replace />;
  }
  return <AppLayout>{children}</AppLayout>;
}

function ProjectRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore(state => state.isAuthenticated);
  const authChecked = useAuthStore(state => state.authChecked);
  if (!authChecked) return <LoadingScreen />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return (
    <AppLayout>
      <ProjectLayout>{children}</ProjectLayout>
    </AppLayout>
  );
}

export default function App() {
  const checkAuth = useAuthStore((state) => state.checkAuth);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const connectSocket = useSocketStore((state) => state.connect);
  const [showPalette, setShowPalette] = useState(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { checkAuth(); }, []);
  useEffect(() => { if (isAuthenticated) connectSocket(); }, [isAuthenticated, connectSocket]);

  // Global ⌘K shortcut
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setShowPalette(prev => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Suspense fallback={<LoadingScreen />}>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password/:token" element={<ResetPassword />} />
            <Route path="/verify-email/:token" element={<VerifyEmail />} />
            <Route path="/invite/:token" element={<AcceptInvite />} />
            <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
            <Route path="/my-day" element={<ProtectedRoute><MyDay /></ProtectedRoute>} />
            <Route path="/daily-dispatch" element={<ProtectedRoute><DailyDispatch /></ProtectedRoute>} />
            <Route path="/availability" element={<ProtectedRoute><Availability /></ProtectedRoute>} />
            <Route path="/ai-connect" element={<ProtectedRoute><AiConnect /></ProtectedRoute>} />
            <Route path="/projects" element={<ProtectedRoute><ProjectsList /></ProtectedRoute>} />
            <Route path="/projects/new" element={<ProtectedRoute><CreateProject /></ProtectedRoute>} />
            <Route path="/projects/:id/daily" element={<ProjectRoute><ProjectDaily /></ProjectRoute>} />
            <Route path="/projects/:id/board" element={<ProjectRoute><KanbanBoard /></ProjectRoute>} />
            <Route path="/projects/:id/backlog" element={<ProjectRoute><Backlog /></ProjectRoute>} />
            <Route path="/projects/:id/issues/:issueId" element={<ProjectRoute><IssueDetail /></ProjectRoute>} />
            <Route path="/projects/:id/planner" element={<ProjectRoute><AiPlanner /></ProjectRoute>} />
            <Route path="/projects/:id/test-cases" element={<ProjectRoute><TestCases /></ProjectRoute>} />
            <Route path="/projects/:id/reports" element={<ProjectRoute><Reports /></ProjectRoute>} />
            <Route path="/projects/:id/team" element={<ProjectRoute><Team /></ProjectRoute>} />
            <Route path="/projects/:id/settings" element={<ProjectRoute><ProjectSettings /></ProjectRoute>} />
            <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
            <Route path="/admin" element={<AdminRoute><AdminPanel /></AdminRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
            <Route path="/search" element={<ProtectedRoute><SearchPage /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <ToastContainer />
        {showPalette && <CommandPalette onClose={() => setShowPalette(false)} />}
      </BrowserRouter>
    </QueryClientProvider>
  );
}
