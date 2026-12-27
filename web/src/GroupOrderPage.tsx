import { useEffect, useState } from 'react';
import { Plus, Users, UtensilsCrossed } from 'lucide-react';
import { api } from './api';
import type { Dish, GroupOrder } from './types';

export function GroupOrderPage({ code }: { code: string }) {
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [menu, setMenu] = useState<Dish[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);

  async function load() {
    try {
      const res = await api.getGroup(code);
      setGroup(res.group);
      setMenu(res.menu);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Group order not found');
    }
  }

  useEffect(() => {
    load();
    const id = setInterval(load, 4000);
    return () => clearInterval(id);
  }, [code]);

  async function handleAdd(dishId: string) {
    if (!name.trim()) {
      setError('Please enter your name first so your friend knows who added each item!');
      return;
    }
    setError('');
    setAddingId(dishId);
    try {
      const res = await api.addGroupItem(code, name.trim(), dishId, 1);
      setGroup(res.group);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add item');
    } finally {
      setAddingId(null);
    }
  }

  if (!group) {
    return (
      <div style={{ maxWidth: 640, margin: '60px auto', padding: 24, textAlign: 'center' }}>
        <h2>{error || 'Loading group order…'}</h2>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', padding: 24 }}>
      <div className="topbar" style={{ borderRadius: 14, border: '1px solid var(--border)', marginBottom: 20 }}>
        <div className="brand-mark">
          <div className="brand-logo"><UtensilsCrossed size={18} /></div>
          <span>Twiggy <span style={{ color: 'var(--brand)' }}>Group Order</span></span>
        </div>
        <span className="diet-tag jain">Code: {group.code}</span>
      </div>

      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: 20, marginBottom: 20 }}>
        <h2 style={{ fontSize: 22 }}>{group.title}</h2>
        <p style={{ margin: '4px 0 14px', color: 'var(--text-muted)', fontSize: 14 }}>
          Ordering from <strong>{group.restaurant_name}</strong> · Status: <strong>{group.status}</strong>
        </p>
        <div className="field" style={{ maxWidth: 320, marginBottom: 0 }}>
          <label>Your name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rohan" />
        </div>
        {error && <div className="error-banner" style={{ marginTop: 12, marginBottom: 0 }}>{error}</div>}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 18 }}>
        <div>
          <h3 style={{ marginBottom: 12 }}>Menu</h3>
          {menu.map((d) => (
            <div key={d.id} className="dish-card" style={{ background: 'var(--surface)' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
                  <span className={`diet-tag ${d.veg_type}`}>{d.veg_type}</span>
                  <strong style={{ fontSize: 14 }}>{d.name}</strong>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  ₹{d.price} · Spice {d.spice_level}/5 {d.allergens.length ? `· Contains: ${d.allergens.join(', ')}` : ''}
                </div>
              </div>
              <button
                className="btn-secondary"
                disabled={group.status !== 'OPEN' || addingId === d.id}
                onClick={() => handleAdd(d.id)}
              >
                <Plus size={14} /> Add
              </button>
            </div>
          ))}
        </div>

        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 16, height: 'fit-content' }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
            <Users size={16} /> Group Cart ({group.items.length})
          </h3>
          {group.items.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No items yet. Be the first to add something!</p>
          ) : (
            group.items.map((item) => (
              <div key={item.id} className="cart-item">
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{item.dish_name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Added by {item.participant_name}</div>
                </div>
                <strong style={{ fontSize: 13 }}>₹{item.line_total}</strong>
              </div>
            ))
          )}
          <div className="bill-row total" style={{ marginTop: 12 }}>
            <span>Subtotal</span>
            <span>₹{group.total}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
