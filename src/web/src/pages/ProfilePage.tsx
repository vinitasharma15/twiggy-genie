import React, { useEffect, useState } from 'react';
import { CheckCircle2, Heart, Save } from 'lucide-react';
import { ALL_ALLERGENS, ALL_CITIES, type Diet, type UserPreferences, type UserProfile } from '../../../shared/types';
import { fetchPreferences, updateProfile } from '../api';

export const ProfilePage: React.FC<{
  user: UserProfile;
  onUserUpdated: (user: UserProfile) => void;
}> = ({ user, onUserUpdated }) => {
  const [name, setName] = useState(user.name);
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState<Diet>(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.default_budget);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);

  useEffect(() => {
    fetchPreferences().then(setPrefs).catch(() => {});
  }, []);

  useEffect(() => {
    setName(user.name);
    setCity(user.city);
    setAddress(user.address);
    setDiet(user.diet);
    setAllergens(user.allergens);
    setBudget(user.default_budget);
  }, [user]);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await updateProfile({
        name,
        city,
        address: address.trim(),
        diet,
        allergens,
        default_budget: budget,
      });
      setAddress(res.user.address);
      onUserUpdated(res.user);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-5">
      <div className="mx-auto max-w-2xl space-y-5">
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs"
        >
          <h2 className="text-base font-extrabold text-stone-900">Safety Profile & Address</h2>
          <p className="mt-0.5 text-xs text-stone-500">
            Changes apply immediately across the REST API, Genie chat, and remote MCP server.
          </p>

          <div className="mt-4 grid gap-4 text-xs sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-semibold text-stone-700">Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-stone-200 px-3 py-2 outline-none focus:border-[#F95721]"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-stone-700">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 outline-none focus:border-[#F95721]"
              >
                {ALL_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-semibold text-stone-700">Delivery Address</label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House/Flat, Street, Area (required before ordering)"
                className="w-full rounded-xl border border-stone-200 px-3 py-2 outline-none focus:border-[#F95721]"
              />
              {!address.trim() && (
                <p className="mt-1 text-[11px] text-amber-700">
                  No delivery address saved — you will be asked for one before placing an order.
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block font-semibold text-stone-700">Diet Rule (Hard-Enforced)</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as Diet)}
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 outline-none focus:border-[#F95721]"
              >
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-Veg</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-stone-700">Default Budget (₹)</label>
              <input
                type="number"
                min={100}
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="w-full rounded-xl border border-stone-200 px-3 py-2 outline-none focus:border-[#F95721]"
              />
            </div>
          </div>

          <div className="mt-4 text-xs">
            <label className="mb-1.5 block font-semibold text-stone-700">
              Allergens (Hard-Blocked in Code)
            </label>
            <div className="flex flex-wrap gap-2">
              {ALL_ALLERGENS.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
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

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div className="mt-5 flex items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F95721] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#EA4310] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving…' : 'Save Safety Profile'}
            </button>
            {saved && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" /> Saved!
              </span>
            )}
          </div>
        </form>

        {/* G2 Preference Memory Card */}
        {prefs && (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
            <div className="flex items-center gap-2">
              <Heart className="h-4 w-4 text-[#F95721]" />
              <h3 className="text-sm font-extrabold text-stone-900">
                Preference Memory (Learned from Past Orders)
              </h3>
            </div>
            {prefs.order_count === 0 ? (
              <p className="mt-2 text-xs text-stone-500">
                Place your first order so Genie can remember your usuals and spice preference.
              </p>
            ) : (
              <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl bg-stone-50 p-3">
                  <div className="text-[10px] font-bold uppercase text-stone-400">Past Orders</div>
                  <div className="mt-1 font-mono-data text-lg font-extrabold text-stone-900">
                    {prefs.order_count}
                  </div>
                </div>
                <div className="rounded-xl bg-stone-50 p-3">
                  <div className="text-[10px] font-bold uppercase text-stone-400">Avg Spend</div>
                  <div className="mt-1 font-mono-data text-lg font-extrabold text-stone-900">
                    ₹{prefs.avg_order_value}
                  </div>
                </div>
                <div className="rounded-xl bg-stone-50 p-3">
                  <div className="text-[10px] font-bold uppercase text-stone-400">Avg Spice</div>
                  <div className="mt-1 font-mono-data text-lg font-extrabold text-stone-900">
                    {prefs.avg_spice_level ?? '—'} / 5
                  </div>
                </div>
                <div className="sm:col-span-3 rounded-xl bg-orange-50/60 p-3 text-orange-900">
                  <strong>Usual favourite:</strong>{' '}
                  {prefs.usual_dishes[0]
                    ? `${prefs.usual_dishes[0].name} from ${prefs.usual_dishes[0].restaurant_name} (${prefs.usual_dishes[0].times_ordered}× ordered)`
                    : '—'}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
