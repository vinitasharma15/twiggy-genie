import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import type { Order } from '../../../shared/types';
import { fetchOrders } from '../api';
import { LiveOrderCard } from '../components/LiveOrderCard';

export const OrdersPage: React.FC = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchOrders()
      .then((res) => setOrders(res.orders))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="py-16 text-center text-xs text-stone-400">Loading your orders…</div>;
  }

  if (orders.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-8 text-center">
        <Package className="mb-3 h-10 w-10 text-stone-300" />
        <h3 className="text-sm font-bold text-stone-700">No orders yet</h3>
        <p className="mt-1 text-xs text-stone-400">
          Place an order with Genie to watch live SSE status tracking here.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-5 py-5">
      <h2 className="mb-4 text-base font-extrabold text-stone-900">Your Orders</h2>
      <div className="grid gap-4 lg:grid-cols-2">
        {orders.map((order) => (
          <LiveOrderCard
            key={order.id}
            initialOrder={order}
            onOrderUpdated={(updated) => {
              setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
            }}
          />
        ))}
      </div>
    </div>
  );
};
