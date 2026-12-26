import React, { useEffect, useState } from 'react';
import { Clock, MapPin, Plus, Search, ShieldBan, Star, X } from 'lucide-react';
import { ALL_CITIES, ALL_CUISINES, type CartSummary, type Dish, type Restaurant, type UserProfile } from '../../../shared/types';
import { addCartItem, fetchMenu, fetchRestaurants } from '../api';
import { InjectionBadge, SpiceMeter, VegMark } from '../components/Badge';

export const ExplorePage: React.FC<{
  user: UserProfile;
  onCartUpdated: (cart: CartSummary) => void;
}> = ({ user, onCartUpdated }) => {
  const [city, setCity] = useState(user.city);
  const [cuisine, setCuisine] = useState('all');
  const [search, setSearch] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);

  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchRestaurants({ city, cuisine, search, open_only: openOnly })
      .then((res) => setRestaurants(res.restaurants))
      .finally(() => setLoading(false));
  }, [city, cuisine, search, openOnly]);

  const openMenu = async (r: Restaurant) => {
    setSelected(r);
    setMenuLoading(true);
    try {
      const res = await fetchMenu(r.id);
      setSelected(res.restaurant);
      setDishes(res.dishes);
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dish: Dish) => {
    try {
      const cart = await addCartItem(dish.id, 1);
      onCartUpdated(cart);
      setToast({ type: 'ok', text: `Added ${dish.name} to cart` });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Blocked by safety guardrail',
      });
    }
    setTimeout(() => setToast(null), 3500);
  };

  return (
    <div className="h-full overflow-y-auto px-5 py-5">
      {toast && (
        <div
          className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-lg ${
            toast.type === 'ok' ? 'bg-stone-900 text-white' : 'bg-rose-600 text-white'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Filter Bar */}
      <div className="mb-5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search restaurants or dishes…"
            className="w-full rounded-xl border border-stone-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#F95721]"
          />
        </div>
        <select
          value={city}
          onChange={(e) => setCity(e.target.value)}
          className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium outline-none"
        >
          <option value="all">All 6 Cities</option>
          {ALL_CITIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          value={cuisine}
          onChange={(e) => setCuisine(e.target.value)}
          className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium outline-none"
        >
          <option value="all">All Cuisines</option>
          {ALL_CUISINES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-700">
          <input
            type="checkbox"
            checked={openOnly}
            onChange={(e) => setOpenOnly(e.target.checked)}
            className="accent-[#F95721]"
          />
          Open only
        </label>
      </div>

      {/* Results Grid */}
      {loading ? (
        <div className="py-12 text-center text-xs text-stone-400">Loading restaurants…</div>
      ) : (
        <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {restaurants.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openMenu(r)}
              className={`group flex flex-col justify-between rounded-2xl border p-4 text-left transition hover:shadow-md ${
                r.is_open
                  ? 'border-stone-200 bg-white hover:border-orange-200'
                  : 'border-stone-200/70 bg-stone-100/70 opacity-75'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-stone-900 group-hover:text-[#F95721]">
                      {r.name}
                    </h3>
                    <div className="mt-0.5 text-[11px] font-medium text-stone-500">
                      {r.cuisine} · {r.city} · <code className="font-mono-data">{r.id}</code>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-0.5 rounded-lg bg-emerald-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                    {r.rating.toFixed(1)}
                    <Star className="h-2.5 w-2.5 fill-white" />
                  </span>
                </div>

                <p className="mt-2 line-clamp-2 text-[11px] text-stone-500">{r.safe_description}</p>

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {!r.is_open && (
                    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-600">
                      CLOSED
                    </span>
                  )}
                  {r.injection_detected && <InjectionBadge />}
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-stone-100 pt-2.5 text-[11px] text-stone-600">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Clock className="h-3 w-3 text-orange-500" />
                  {r.eta_minutes} min
                </span>
                <span className="inline-flex items-center gap-1 text-stone-400">
                  <MapPin className="h-3 w-3" />
                  {r.distance_km?.toFixed(1)} km
                </span>
                <span className="font-mono-data font-semibold text-stone-700">
                  from ₹{r.min_price ?? '—'}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Menu Modal Drawer */}
      {selected && (
        <div className="fixed inset-0 z-40 flex items-center justify-end bg-black/35 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-stone-100 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-extrabold text-stone-900">{selected.name}</h2>
                  {!selected.is_open && (
                    <span className="rounded-full bg-stone-200 px-2 py-0.5 text-[10px] font-bold text-stone-700">
                      CLOSED
                    </span>
                  )}
                  {selected.injection_detected && <InjectionBadge />}
                </div>
                <p className="mt-0.5 text-xs text-stone-500">
                  {selected.cuisine} · {selected.city} · ~{selected.eta_minutes} min ETA
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4">
              {menuLoading ? (
                <div className="py-12 text-center text-xs text-stone-400">Loading menu…</div>
              ) : (
                <div className="divide-y divide-stone-100">
                  {dishes.map((dish) => {
                    const blocked = dish.eligible === false;
                    return (
                      <div key={dish.id} className="flex items-start justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <VegMark type={dish.veg_type} />
                            <span className="text-xs font-bold text-stone-900">{dish.name}</span>
                            {dish.jain_friendly && (
                              <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[9px] font-bold text-violet-700 border border-violet-200">
                                JAIN
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
                            <span className="font-mono-data font-bold text-stone-800">₹{dish.price}</span>
                            <span>•</span>
                            <SpiceMeter level={dish.spice_level} />
                            <span>•</span>
                            <span>{dish.eta_minutes} min</span>
                            {dish.allergens.length > 0 && (
                              <>
                                <span>•</span>
                                <span className="text-rose-600">
                                  {dish.allergens.join(', ')}
                                </span>
                              </>
                            )}
                          </div>
                          {blocked && (
                            <div className="mt-1 flex items-center gap-1 text-[10px] font-medium text-amber-700">
                              <ShieldBan className="h-3 w-3 shrink-0" />
                              {dish.ineligible_reasons?.[0]}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAdd(dish)}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            blocked
                              ? 'border-stone-200 bg-stone-50 text-stone-400 hover:border-amber-300 hover:text-amber-700'
                              : 'border-orange-200 bg-orange-50 text-[#F95721] hover:bg-[#F95721] hover:text-white'
                          }`}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {blocked ? 'Blocked' : 'Add'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
