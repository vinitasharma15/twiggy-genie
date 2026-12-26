import React, { useState } from 'react';
import { ShieldCheck, Sparkles, UtensilsCrossed } from 'lucide-react';
import { ALL_ALLERGENS, ALL_CITIES, type Diet, type UserProfile } from '../../../shared/types';
import { login, setStoredToken, signup } from '../api';

const DEMO_ACCOUNTS = [
  {
    name: 'Arjun Nair',
    email: 'arjun.veg@twiggy.demo',
    badge: 'VEG · No Peanut',
    city: 'Bengaluru · ₹400',
    color: 'border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50',
  },
  {
    name: 'Meera Shah',
    email: 'meera.jain@twiggy.demo',
    badge: 'JAIN · No Gluten',
    city: 'Mumbai · ₹500',
    color: 'border-violet-200 bg-violet-50/60 hover:bg-violet-50',
  },
  {
    name: 'Karthik Reddy',
    email: 'karthik@twiggy.demo',
    badge: 'NON-VEG · No Shellfish',
    city: 'Chennai · ₹600',
    color: 'border-rose-200 bg-rose-50/60 hover:bg-rose-50',
  },
];

export const AuthScreen: React.FC<{
  onAuthenticated: (user: UserProfile, token: string) => void;
}> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState(400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res =
        mode === 'login'
          ? await login(email, password)
          : await signup({
              name,
              email,
              password,
              city,
              address: address || undefined,
              diet,
              allergens,
              default_budget: budget,
            });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const quickLogin = async (demoEmail: string) => {
    setError(null);
    setBusy(true);
    try {
      const res = await login(demoEmail, 'twiggy123');
      setStoredToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-[#FFF6F1] via-[#FAF8F5] to-[#F3EFEA] p-4">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-stone-200/80 bg-white shadow-xl md:grid-cols-12">
        {/* Left Hero */}
        <div className="flex flex-col justify-between bg-[#171513] p-8 text-white md:col-span-5 md:p-10">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-orange-300">
              <UtensilsCrossed className="h-3.5 w-3.5" />
              Twiggy × MCP
            </div>
            <h1 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight">
              Order food safely from <span className="text-[#F95721]">any AI assistant</span>.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-stone-300">
              120 restaurants, 3,000 dishes across 6 Indian cities — exposed over a remote
              Streamable HTTP MCP server with code-enforced diet, allergen, budget, and
              prompt-injection guardrails.
            </p>
          </div>

          <div className="mt-8 space-y-3 border-t border-white/10 pt-6 text-xs text-stone-300">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>Allergens, diets & closed restaurants blocked in server code, never just prompts.</span>
            </div>
            <div className="flex items-start gap-2.5">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-orange-400" />
              <span>Streaming Genie chat with Hinglish support, tool-call traces & live SSE tracking.</span>
            </div>
          </div>
        </div>

        {/* Right Form */}
        <div className="p-7 md:col-span-7 md:p-10">
          <div className="mb-5 flex items-center justify-between">
            <div className="inline-flex rounded-xl bg-stone-100 p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`rounded-lg px-4 py-1.5 transition ${
                  mode === 'login' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => setMode('signup')}
                className={`rounded-lg px-4 py-1.5 transition ${
                  mode === 'signup' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
                }`}
              >
                Create account
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            {mode === 'signup' && (
              <div>
                <label className="mb-1 block font-semibold text-stone-700">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Vinita Sharma"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2.5 outline-none focus:border-[#F95721]"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-stone-700">Email</label>
                <input
                  required
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2.5 outline-none focus:border-[#F95721]"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-stone-700">Password</label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-stone-200 px-3.5 py-2.5 outline-none focus:border-[#F95721]"
                />
              </div>
            </div>

            {mode === 'signup' && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block font-semibold text-stone-700">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 outline-none focus:border-[#F95721]"
                    >
                      {ALL_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-stone-700">Diet</label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value as Diet)}
                      className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2.5 outline-none focus:border-[#F95721]"
                    >
                      <option value="veg">Vegetarian</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-Veg</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-stone-700">Budget (₹)</label>
                    <input
                      type="number"
                      min={100}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                      className="w-full rounded-xl border border-stone-200 px-3 py-2.5 outline-none focus:border-[#F95721]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block font-semibold text-stone-700">Delivery Address (optional)</label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Flat/house, street, area (required before ordering)"
                    className="w-full rounded-xl border border-stone-200 px-3.5 py-2 outline-none focus:border-[#F95721]"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block font-semibold text-stone-700">
                    Allergens (hard-blocked in code)
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                            active
                              ? 'border-rose-300 bg-rose-50 text-rose-700'
                              : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {error && (
              <div className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#F95721] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#EA4310] disabled:opacity-50"
            >
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in to Twiggy Genie' : 'Create Account'}
            </button>
          </form>

          {/* 1-click Demo Logins */}
          <div className="mt-6 border-t border-stone-100 pt-5">
            <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-stone-400">
              Instant Demo Accounts
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={busy}
                  onClick={() => quickLogin(acc.email)}
                  className={`rounded-xl border p-2.5 text-left transition ${acc.color}`}
                >
                  <div className="text-xs font-bold text-stone-900">{acc.name}</div>
                  <div className="mt-0.5 text-[10px] font-bold text-stone-700">{acc.badge}</div>
                  <div className="text-[10px] text-stone-500">{acc.city}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
