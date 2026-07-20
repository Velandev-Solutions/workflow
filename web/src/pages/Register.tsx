import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { api } from '../api/client';
import { Eye, EyeOff, ArrowRight, Building2, User, Mail, Lock } from 'lucide-react';

function VelandevLogo({ size = 64 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 200 200" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M20 30 L100 170 L100 170" stroke="#111827" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      <path d="M100 170 L180 30" stroke="url(#blueGradR)" strokeWidth="22" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      <ellipse cx="55" cy="48" rx="16" ry="20" fill="#111827"/>
      <path d="M44 42 L35 38" stroke="#1e40af" strokeWidth="5" strokeLinecap="round"/>
      <circle cx="57" cy="44" r="5" fill="white"/>
      <circle cx="58" cy="44" r="2.5" fill="#1d4ed8"/>
      <path d="M52 28 Q55 15 58 10" stroke="#1e40af" strokeWidth="3.5" strokeLinecap="round"/>
      <circle cx="58" cy="9" r="4" fill="#3b82f6"/>
      <path d="M58 28 Q63 13 68 8" stroke="#2563eb" strokeWidth="3" strokeLinecap="round"/>
      <circle cx="68" cy="7" r="3.5" fill="#60a5fa"/>
      <path d="M64 30 Q72 18 78 14" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round"/>
      <circle cx="79" cy="13" r="3" fill="#93c5fd"/>
      <path d="M110 50 Q150 30 175 40 Q160 80 140 100 Q120 70 110 50Z" fill="url(#wingGradR)" opacity="0.9"/>
      <ellipse cx="148" cy="72" rx="18" ry="12" fill="#1e40af" opacity="0.9"/>
      <ellipse cx="148" cy="72" rx="10" ry="8" fill="#1d4ed8"/>
      <text x="140" y="76" fontSize="9" fill="#93c5fd" fontFamily="monospace" fontWeight="bold">{"</>"}</text>
      <path d="M108 55 Q130 40 155 48 Q145 70 128 82 Q115 66 108 55Z" fill="url(#innerWingGradR)" opacity="0.7"/>
      <defs>
        <linearGradient id="blueGradR" x1="100" y1="30" x2="180" y2="170" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e40af"/><stop offset="100%" stopColor="#3b82f6"/>
        </linearGradient>
        <linearGradient id="wingGradR" x1="110" y1="40" x2="180" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e3a8a"/><stop offset="50%" stopColor="#2563eb"/><stop offset="100%" stopColor="#38bdf8"/>
        </linearGradient>
        <linearGradient id="innerWingGradR" x1="108" y1="45" x2="155" y2="82" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1e40af"/><stop offset="100%" stopColor="#60a5fa"/>
        </linearGradient>
      </defs>
    </svg>
  );
}

const InputField = ({
  id, label, type = 'text', value, onChange, placeholder, icon: Icon, required = false,
  rightElement
}: {
  id: string; label: string; type?: string; value: string;
  onChange: (v: string) => void; placeholder: string;
  icon: React.ElementType; required?: boolean; rightElement?: React.ReactNode;
}) => (
  <div>
    <label htmlFor={id} className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
      {label}
    </label>
    <div className="relative">
      <div className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400">
        <Icon size={15} />
      </div>
      <input
        id={id}
        type={type}
        required={required}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full pl-10 pr-4 py-3 border border-gray-300 dark:border-gray-700 rounded-xl text-gray-900 dark:text-white bg-white dark:bg-gray-900 placeholder-gray-400 dark:placeholder-gray-600 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all hover:border-gray-400 dark:hover:border-gray-600"
      />
      {rightElement && (
        <div className="absolute right-3 top-1/2 -translate-y-1/2">{rightElement}</div>
      )}
    </div>
  </div>
);

export default function Register() {
  const navigate = useNavigate();
  const login = useAuthStore(state => state.login);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [orgName, setOrgName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setLoading(true);
    try {
      await api.post('/auth/register', { name, email, password, orgName: orgName || `${name}'s Workspace` });
      // Auto-login after registration
      await login(email, password);
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex">
      {/* ─── Left Panel ─── */}
      <div className="hidden lg:flex lg:w-[45%] relative flex-col justify-between overflow-hidden">
        <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url('/login-hero.png')" }} />
        <div className="absolute inset-0 bg-gradient-to-br from-[#050d2e]/90 via-[#0a1550]/80 to-[#0c1a6e]/70" />
        <div className="absolute inset-0 opacity-20"
          style={{ backgroundImage: 'radial-gradient(circle, #3b82f6 1px, transparent 1px)', backgroundSize: '40px 40px' }}
        />
        <div className="relative z-10 flex flex-col h-full px-12 py-12">
          {/* Brand */}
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

          {/* Headline */}
          <div className="flex-1 flex flex-col justify-center">
            <div className="inline-flex items-center gap-2 bg-green-500/20 border border-green-400/30 rounded-full px-4 py-1.5 mb-6 backdrop-blur-sm w-fit">
              <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse" />
              <span className="text-green-200 text-xs font-medium tracking-wide">Free to get started</span>
            </div>
            <h1 className="text-4xl font-extrabold text-white leading-[1.15] mb-4">
              Launch your<br/>
              <span className="bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-400 bg-clip-text text-transparent">
                workspace today.
              </span>
            </h1>
            <p className="text-blue-100/70 text-base leading-relaxed max-w-sm">
              Create your FlowDesk workspace in under a minute. Invite your team, set up projects, and start shipping.
            </p>

            {/* Steps */}
            <div className="mt-8 space-y-3">
              {[
                'Create your account',
                'Set up your workspace',
                'Invite your team',
                'Start your first sprint'
              ].map((step, i) => (
                <div key={step} className="flex items-center gap-3">
                  <div className="w-6 h-6 bg-blue-500/30 border border-blue-400/40 rounded-full flex items-center justify-center text-blue-300 text-xs font-bold flex-shrink-0">
                    {i + 1}
                  </div>
                  <span className="text-blue-100/80 text-sm">{step}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Footer */}
          <div className="border-t border-white/10 pt-5">
            <p className="text-white/30 text-xs">
              Already using FlowDesk?{' '}
              <Link to="/login" className="text-blue-300 hover:text-blue-200 underline underline-offset-2">Sign in here</Link>
            </p>
          </div>
        </div>
      </div>

      {/* ─── Right Panel — Form ─── */}
      <div className="flex-1 flex flex-col min-h-screen bg-white dark:bg-gray-950">
        {/* Mobile header */}
        <div className="lg:hidden flex items-center gap-3 px-6 pt-8 pb-4">
          <div className="w-9 h-9 bg-white rounded-xl shadow-sm border border-gray-100 p-0.5">
            <VelandevLogo size={32} />
          </div>
          <div>
            <span className="font-bold text-gray-900 dark:text-white text-sm">FlowDesk</span>
            <span className="block text-gray-400 text-xs">by Velandev Solutions</span>
          </div>
        </div>

        <div className="flex-1 flex items-center justify-center px-6 py-10">
          <div className="w-full max-w-[420px]">

            {/* Header */}
            <div className="mb-7">
              <div className="inline-flex items-center justify-center w-14 h-14 bg-gradient-to-br from-blue-600 to-indigo-700 rounded-2xl shadow-lg shadow-blue-600/30 mb-5">
                <span className="text-white font-black text-xl tracking-tight">FD</span>
              </div>
              <h2 className="text-3xl font-extrabold text-gray-900 dark:text-white">Create account</h2>
              <p className="text-gray-500 dark:text-gray-400 mt-1.5 text-sm">
                Start your 14-day free trial. No credit card required.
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

            <form onSubmit={handleSubmit} className="space-y-4">
              <InputField id="name" label="Full Name" value={name} onChange={setName}
                placeholder="Jane Smith" icon={User} required />
              <InputField id="email" label="Email address" type="email" value={email} onChange={setEmail}
                placeholder="you@company.com" icon={Mail} required />
              <InputField id="password" label="Password" type={showPassword ? 'text' : 'password'} value={password} onChange={setPassword}
                placeholder="Min. 6 characters" icon={Lock} required
                rightElement={
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                }
              />
              <InputField id="orgName" label="Workspace / Organisation Name" value={orgName} onChange={setOrgName}
                placeholder="Acme Corp (optional)" icon={Building2} />

              {/* Submit */}
              <div className="pt-1">
                <button
                  type="submit"
                  disabled={loading || !name || !email || !password}
                  className="w-full flex items-center justify-center gap-2 py-3.5 px-4 bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white font-semibold text-sm rounded-xl shadow-md shadow-blue-600/30 transition-all disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 active:scale-[0.98]"
                >
                  {loading ? (
                    <><div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> Creating workspace…</>
                  ) : (
                    <>Create my workspace <ArrowRight size={16} /></>
                  )}
                </button>
              </div>

              <p className="text-xs text-gray-400 text-center">
                By creating an account you agree to our{' '}
                <span className="underline cursor-pointer">Terms of Service</span> and{' '}
                <span className="underline cursor-pointer">Privacy Policy</span>.
              </p>
            </form>

            <p className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                Sign in
              </Link>
            </p>

            {/* Footer */}
            <div className="mt-10 pt-6 border-t border-gray-100 dark:border-gray-800 text-center">
              <div className="flex items-center justify-center gap-2 mb-1">
                <div className="w-5 h-5 flex-shrink-0"><VelandevLogo size={20} /></div>
                <span className="text-xs text-gray-400 dark:text-gray-600 font-medium">Velandev Solutions Pvt Ltd</span>
              </div>
              <p className="text-xs text-gray-300 dark:text-gray-700">© 2025 FlowDesk. All rights reserved.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}