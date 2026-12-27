import { useState, type FormEvent } from 'react';
import { ShieldCheck, Sparkles, Terminal, UtensilsCrossed } from 'lucide-react';
import { api, setStoredToken } from './api';
import { ALLERGENS, CITIES, type Diet, type UserProfile } from './types';

interface Props {
  onAuthenticated: (user: UserProfile, token: string) => void;
}

export function AuthScreen({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('demo@twiggy.in');
  const [password, setPassword] = useState('twiggy123');
  const [city, setCity] = useState<string>('Bengaluru');
  const [address, setAddress] = useState('100 Feet Road, Indiranagar, Bengaluru');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState(500);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res =
        mode === 'login'
          ? await api.login(email, password)
          : await api.signup({
              name,
              email,
              password,
              city,
              address,
              diet,
              allergens,
              default_budget: budget,
            });
      setStoredToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin() {
    setError('');
    setLoading(true);
    try {
      const res = await api.login('demo@twiggy.in', 'twiggy123');
      setStoredToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-hero">
        <div className="brand-mark">
          <div className="brand-logo">
            <UtensilsCrossed size={20} />
          </div>
          <span>
            Twiggy <span style={{ color: 'var(--brand)' }}>Genie</span>
          </span>
        </div>

        <div className="auth-hero-copy">
          <h1>
            Order safely with <span>AI &amp; MCP</span>, every single time.
          </h1>
          <p>
            120 restaurants, 3,000 dishes across 6 Indian cities — powered by a remote
            Streamable HTTP MCP server with code-level allergen, diet, budget, and
            prompt-injection guardrails.
          </p>
          <div className="hero-pills">
            <div className="hero-pill">
              <ShieldCheck size={18} color="#15803d" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Hard code guardrails</strong>
                <span>Blocks allergens, diet breaks &amp; injections at the API layer.</span>
              </div>
            </div>
            <div className="hero-pill">
              <Terminal size={18} color="#fc8019" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Live MCP tool trace</strong>
                <span>Watch every tool call, latency &amp; confirmation ID in real time.</span>
              </div>
            </div>
            <div className="hero-pill">
              <Sparkles size={18} color="#b45309" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Multi-turn + Hinglish</strong>
                <span>&ldquo;Make it two&rdquo;, &ldquo;kuch teekha 300 ke andar&rdquo;, voice input.</span>
              </div>
            </div>
            <div className="hero-pill">
              <UtensilsCrossed size={18} color="#1d4ed8" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Claude &amp; Cursor ready</strong>
                <span>Authenticated <code>/mcp</code> endpoint usable in any MCP client.</span>
              </div>
            </div>
          </div>
        </div>

        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Bengaluru · Mumbai · Delhi · Hyderabad · Chennai · Pune
        </div>
      </div>

      <div className="auth-card-wrap">
        <div className="auth-card">
          <div style={{ marginBottom: 18 }}>
            <h2 style={{ fontSize: 22, marginBottom: 4 }}>
              {mode === 'login' ? 'Welcome back' : 'Create your profile'}
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
              Your diet, allergens &amp; budget are enforced on every MCP call.
            </p>
          </div>

          <div className="auth-tabs">
            <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
              Log in
            </button>
            <button type="button" className={mode === 'signup' ? 'active' : ''} onClick={() => setMode('signup')}>
              Sign up
            </button>
          </div>

          {error && <div className="error-banner">{error}</div>}

          <form onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <div className="field">
                <label>Full Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Priya Nair" required />
              </div>
            )}
            <div className="field">
              <label>Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
              />
            </div>
            <div className="field">
              <label>Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                required
              />
            </div>

            {mode === 'signup' && (
              <>
                <div className="field-row">
                  <div className="field">
                    <label>City</label>
                    <select value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Default Budget (₹)</label>
                    <input
                      type="number"
                      min={100}
                      max={50000}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Delivery Address</label>
                  <input value={address} onChange={(e) => setAddress(e.target.value)} required />
                </div>
                <div className="field">
                  <label>Diet</label>
                  <select value={diet} onChange={(e) => setDiet(e.target.value as Diet)}>
                    <option value="veg">Vegetarian</option>
                    <option value="jain">Jain-friendly</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-Vegetarian</option>
                  </select>
                </div>
                <div className="field">
                  <label>Allergens to block</label>
                  <div className="chip-select">
                    {ALLERGENS.map((a) => (
                      <button
                        type="button"
                        key={a}
                        className={`chip-btn ${allergens.includes(a) ? 'selected' : ''}`}
                        onClick={() => toggleAllergen(a)}
                      >
                        {a.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            <button className="btn-primary" type="submit" disabled={loading}>
              {loading ? 'Please wait…' : mode === 'login' ? 'Sign in to Genie' : 'Create Account'}
            </button>
          </form>

          {mode === 'login' && (
            <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <button type="button" className="btn-secondary" style={{ width: '100%' }} onClick={handleDemoLogin} disabled={loading}>
                Try Demo Account (Veg · No Peanuts · Bengaluru)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
