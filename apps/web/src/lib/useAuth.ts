import { useState, useEffect } from 'react';

const API = process.env.NEXT_PUBLIC_API_URL || 'https://supermarket-compare-production.up.railway.app/api';

export interface User {
  id: number;
  phone: string;
  name?: string;
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // visitors who never logged in skip the roundtrip (it 401s on every page
    // load otherwise); the flag is set on login below and cleared on logout
    let authed = false;
    try { authed = localStorage.getItem('savy-authed') === '1'; } catch {}
    if (!authed) { setLoading(false); return; }
    fetch(`${API}/auth/me`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (d.user) setUser(d.user);
        else { try { localStorage.removeItem('savy-authed'); } catch {} }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const setUserAndRemember = (u: User | null) => {
    try { u ? localStorage.setItem('savy-authed', '1') : localStorage.removeItem('savy-authed'); } catch {}
    setUser(u);
  };

  async function logout() {
    await fetch(`${API}/auth/logout`, { method: 'POST', credentials: 'include' });
    try { localStorage.removeItem('savy-authed'); } catch {}
    setUser(null);
  }

  async function syncCartToCloud(items: any[]) {
    if (!user) return;
    try {
      await fetch(`${API}/auth/cart`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ name: 'הסל שלי', items }),
      });
    } catch {}
  }

  async function loadCartFromCloud(): Promise<any[] | null> {
    if (!user) return null;
    try {
      const res = await fetch(`${API}/auth/cart`, { credentials: 'include' });
      const data = await res.json();
      return data.cart?.items || null;
    } catch { return null; }
  }

  return { user, setUser: setUserAndRemember, loading, logout, syncCartToCloud, loadCartFromCloud };
}
