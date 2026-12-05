import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";

export default function OrderDetailPage() {
  const { id } = useParams();
  const [order, setOrder] = useState<any>(null);
  useEffect(() => {
    fetch(`/api/orders/${id}`).then((r) => r.json()).then(setOrder);
  }, [id]);

  const cancel = () => fetch(`/api/orders/${id}`, { method: "DELETE" });

  if (!order) return <p>Loading…</p>;
  return (
    <div>
      <h1>Order {order.id}</h1>
      <p>Status: {order.status}</p>
      <button onClick={cancel}>Cancel order</button>
    </div>
  );
}
