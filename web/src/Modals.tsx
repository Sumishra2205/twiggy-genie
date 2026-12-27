import { useState, type FormEvent } from 'react';
import { Check, Copy, LocateFixed, MapPin, X } from 'lucide-react';
import { api } from './api';
import { detectCurrentLocation } from './geolocation';
import { ALLERGENS, CITIES, type Diet, type UserProfile } from './types';

export function ProfileModal({
  user,
  onClose,
  onUpdated,
}: {
  user: UserProfile;
  onClose: () => void;
  onUpdated: (u: UserProfile) => void;
}) {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.default_budget);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api.updateProfile({
        name,
        city,
        address,
        diet,
        allergens,
        default_budget: budget,
      });
      onUpdated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h3>Profile &amp; Safety Guardrails</h3>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        {error && <div className="error-banner">{error}</div>}
        <form onSubmit={save}>
          <div className="field">
            <label>Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field-row">
            <div className="field">
              <label>City</label>
              <select value={city} onChange={(e) => setCity(e.target.value)}>
                {CITIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Default Budget (₹)</label>
              <input type="number" min={100} max={50000} value={budget} onChange={(e) => setBudget(Number(e.target.value))} />
            </div>
          </div>
          <div className="field">
            <label>Delivery Address</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} required />
          </div>
          <div className="field">
            <label>Diet (hard-enforced in MCP &amp; API)</label>
            <select value={diet} onChange={(e) => setDiet(e.target.value as Diet)}>
              <option value="veg">Vegetarian (no egg / non-veg)</option>
              <option value="jain">Jain-friendly only</option>
              <option value="eggetarian">Eggetarian (veg + egg)</option>
              <option value="nonveg">Non-Vegetarian (all)</option>
            </select>
          </div>
          <div className="field">
            <label>Allergens (hard-blocked from cart)</label>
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
          <button className="btn-primary" type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save Safety Profile'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function LocationModal({
  user,
  onClose,
  onUpdated,
}: {
  user: UserProfile;
  onClose: () => void;
  onUpdated: (u: UserProfile) => void;
}) {
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [lat, setLat] = useState<number | undefined>(user.lat);
  const [lng, setLng] = useState<number | undefined>(user.lng);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function useBrowserGeo() {
    setLocating(true);
    setError('');
    setStatus('Detecting your GPS location…');
    try {
      const detected = await detectCurrentLocation();
      setLat(detected.lat);
      setLng(detected.lng);
      setCity(detected.city);
      setAddress(detected.address);
      setStatus(`Locked GPS: ${detected.address}, ${detected.city}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Location permission denied.');
      setStatus('');
    } finally {
      setLocating(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const cityChanged = city !== user.city;
      const res = await api.updateProfile({
        city,
        address,
        ...(cityChanged && !status ? {} : { lat, lng }),
      });
      onUpdated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update location');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <MapPin size={18} color="#fc8019" /> Delivery Location
          </h3>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        {error && <div className="error-banner">{error}</div>}
        {status && (
          <div style={{ fontSize: 12, color: 'var(--veg)', background: 'var(--veg-soft)', border: '1px solid #bbf7d0', borderRadius: 9, padding: '7px 10px', marginBottom: 12 }}>
            {status}
          </div>
        )}
        <button
          type="button"
          className="btn-secondary"
          style={{ width: '100%', marginBottom: 14 }}
          onClick={useBrowserGeo}
          disabled={locating}
        >
          <LocateFixed size={15} color="#fc8019" />
          {locating ? 'Detecting location…' : 'Use Current Browser Location (GPS)'}
        </button>
        <form onSubmit={save}>
          <div className="field">
            <label>City</label>
            <select
              value={city}
              onChange={(e) => {
                setCity(e.target.value);
                setStatus('');
              }}
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Delivery Address</label>
            <input value={address} onChange={(e) => setAddress(e.target.value)} required />
          </div>
          <button className="btn-primary" type="submit" disabled={saving}>
            {saving ? 'Updating…' : 'Save Delivery Location'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function McpConnectModal({
  token,
  onClose,
}: {
  token: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const mcpUrl = `${window.location.origin}/mcp`;

  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      },
    },
    null,
    2
  );

  async function copy() {
    await navigator.clipboard.writeText(configSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h3>Connect Claude, Cursor or MCP Inspector</h3>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 0, lineHeight: 1.5 }}>
          Twiggy exposes a remote <strong>Streamable HTTP MCP server</strong> at <code>/mcp</code> authenticated with your personal bearer token. All diet, allergen, closed-restaurant, and confirmation-ID guardrails run server-side.
        </p>
        <div className="code-block">{configSnippet}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button className="btn-primary" onClick={copy}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Copied!' : 'Copy MCP Config'}
          </button>
        </div>
        <p style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 0, marginTop: 12 }}>
          Tools exposed: <code>search_restaurants</code>, <code>get_menu</code>, <code>add_to_cart</code>, <code>view_cart</code>, <code>preview_order</code>, <code>place_order</code>, <code>track_order</code>, <code>cancel_order</code>, plus edit &amp; memory helpers.
        </p>
      </div>
    </div>
  );
}
