import { useState } from 'react';
import { useNavigate, Link, Navigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { Eye, EyeOff, ArrowRight, CheckCircle2, Zap, Shield, Users } from 'lucide-react';

// Velandev logo
function VelandevLogo({ size = 64, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src="/test.jpeg"
      alt="Velandev Logo"
      width={size}
      height={size}
      className={className}
      style={{ objectFit: 'contain' }}
    />
  );
}

const FEATURES = [
  { icon: Zap, label: 'Lightning-fast Kanban boards' },
  { icon: Shield, label: 'Enterprise-grade security & RBAC' },
  { icon: Users, label: 'Real-time team collaboration' },
  { icon: CheckCircle2, label: 'Smart sprint planning & reports' },
];

export default function Login() {
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Already signed in (e.g. after a page reload restored the session) — go home
  if (isAuthenticated) return <Navigate to="/" replace />;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex">
      {/* ─── Left Panel — Brand Hero ─── */}
      <div className="hidden lg:flex lg:w-[55%] relative flex-col justify-between overflow-hidden">
        {/* Background image */}
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: "url('/login-hero.png')" }}
        />
        {/* Dark overlay for readability */}
        <div className="absolute inset-0 bg-gradient-to-br from-[#050d2e]/90 via-[#0a1550]/80 to-[#0c1a6e]/70" />

        {/* Animated dot grid */}
        <div className="absolute inset-0 opacity-20"
          style={{
            backgroundImage: 'radial-gradient(circle, #3b82f6 1px, transparent 1px)',
            backgroundSize: '40px 40px'
          }}
        />

        {/* Content */}
        <div className="relative z-10 flex flex-col h-full px-14 py-12">
          {/* Brand header */}
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-white rounded-2xl shadow-lg flex items-center justify-center flex-shrink-0 p-1">
              <VelandevLogo size={54} />
            </div>
            <div>
              <p className="text-white/50 text-xs tracking-[0.3em] uppercase font-medium">Powered by</p>
              <p className="text-white font-bold text-lg tracking-wide leading-tight">
                Velandev Solutions
                <span className="block text-blue-300 text-xs font-normal tracking-widest">PVT LTD</span>
              </p>
            </div>
          </div>

          {/* Middle — headline */}
          <div className="flex-1 flex flex-col justify-center">
            {/* FlowDesk mark */}
            <div className="mb-8">
              <div className="inline-flex items-center gap-2 bg-blue-500/20 border border-blue-400/30 rounded-full px-4 py-1.5 mb-6 backdrop-blur-sm">
                <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
                <span className="text-blue-200 text-xs font-medium tracking-wide">Version 2.0 — Now with real-time collaboration</span>
              </div>
              <h1 className="text-5xl font-extrabold text-white leading-[1.1] mb-4">
                Your team's<br/>
                <span className="bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-400 bg-clip-text text-transparent">
                  command center.
                </span>
              </h1>
              <p className="text-blue-100/70 text-lg leading-relaxed max-w-md">
                FlowDesk brings Kanban boards, sprint planning, team management, and reports into one elegant workspace.
              </p>
            </div>

            {/* Feature list */}
            <div className="space-y-3">
              {FEATURES.map(({ icon: Icon, label }) => (
                <div key={label} className="flex items-center gap-3 group">
                  <div className="w-8 h-8 bg-blue-500/20 border border-blue-400/30 rounded-lg flex items-center justify-center flex-shrink-0 group-hover:bg-blue-500/30 transition-colors backdrop-blur-sm">
                    <Icon size={15} className="text-blue-300" />
                  </div>
                  <span className="text-blue-100/80 text-sm">{label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Bottom — trusted by */}
          <div className="border-t border-white/10 pt-6">
            <p className="text-white/30 text-xs uppercase tracking-widest mb-3">Trusted by teams worldwide</p>
            <div className="flex items-center gap-6">
              {['Engineering', 'Product', 'Design', 'QA'].map(team => (
                <div key={team} className="text-white/40 text-xs font-medium">{team}</div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ─── Right Panel — Login Form ─── */}
      <div className="flex-1 flex flex-col min-h-screen bg-white dark:bg-gray-950">
        {/* Mobile logo header */}
        <div className="lg:hidden flex items-center gap-3 px-6 pt-8 pb-4">
          <div className="w-9 h-9 bg-white rounded-xl shadow-sm p-0.5 border border-gray-100 flex-shrink-0">
            <VelandevLogo size={32} />
          </div>
          <div>
            <span className="font-bold text-gray-900 dark:text-white text-sm">FlowDesk</span>
            <span className="block text-gray-400 text-xs">by Velandev Solutions</span>
          </div>
        </div>

        {/* Centered form */}
        <div className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-[420px]">

            {/* Form header */}
            <div className="mb-8">
              <div className="inline-flex items-center justify-center w-14 h-14 bg-gradient-to-br from-blue-600 to-indigo-700 rounded-2xl shadow-lg shadow-blue-600/30 mb-5">
                <span className="text-white font-black text-xl tracking-tight">FD</span>
              </div>
              <h2 className="text-3xl font-extrabold text-gray-900 dark:text-white">Welcome back</h2>
              <p className="text-gray-500 dark:text-gray-400 mt-1.5 text-sm">
                Sign in to your FlowDesk workspace
              </p>
            </div>

            {/* Error */}
            {error && (
              <div className="mb-5 flex items-start gap-3 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl">
                <div className="w-4 h-4 rounded-full bg-red-500 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <span className="text-white text-xs font-bold">!</span>
                </div>
                <p className="text-red-700 dark:text-red-400 text-sm">{error}</p>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Email */}
              <div>
                <label htmlFor="email" className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
                  Email address
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full px-4 py-3 border border-gray-300 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white bg-white dark:bg-gray-900 placeholder-gray-400 dark:placeholder-gray-600 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all hover:border-gray-400 dark:hover:border-gray-600"
                />
              </div>

              {/* Password */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="password" className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                    Password
                  </label>
                  <Link to="/forgot-password" className="text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium">
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full px-4 py-3 pr-11 border border-gray-300 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white bg-white dark:bg-gray-900 placeholder-gray-400 dark:placeholder-gray-600 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all hover:border-gray-400 dark:hover:border-gray-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>



              {/* Submit */}
              <button
                type="submit"
                disabled={loading || !email || !password}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-4 bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white font-semibold text-sm rounded-xl shadow-md shadow-blue-600/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 active:scale-[0.98]"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Signing in…
                  </>
                ) : (
                  <>
                    Sign in to FlowDesk
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            {/* Register link */}
            <p className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
              Don't have an account?{' '}
              <Link to="/register" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                Create a workspace
              </Link>
            </p>

            {/* Footer */}
            <div className="mt-12 pt-6 border-t border-gray-100 dark:border-gray-800 text-center">
              <div className="flex items-center justify-center gap-2 mb-1">
                <div className="w-5 h-5 flex-shrink-0">
                  <VelandevLogo size={20} />
                </div>
                <span className="text-xs text-gray-400 dark:text-gray-600 font-medium">
                  Velandev Solutions Pvt Ltd
                </span>
              </div>
              <p className="text-xs text-gray-300 dark:text-gray-700">
                © 2025 FlowDesk. All rights reserved.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}