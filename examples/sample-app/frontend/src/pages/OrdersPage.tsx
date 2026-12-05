import { useEffect, useState } from "react";
import axios from "axios";
import OrderTable from "../components/OrderTable";
import NewOrderForm from "../components/NewOrderForm";

export default function OrdersPage() {
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState("");

  useEffect(() => {
    axios.get(`/api/orders?status=${status}`).then((r) => setOrders(r.data));
  }, [status]);

  const exportCsv = () => window.open("/api/orders/export/csv");

  return (
    <div>
      <h1>Orders</h1>
      <select value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">All</option>
        <option value="pending">Pending</option>
        <option value="shipped">Shipped</option>
      </select>
      <button onClick={exportCsv}>Export CSV</button>
      <OrderTable orders={orders} />
      <NewOrderForm onCreated={(o) => setOrders([o, ...orders])} />
    </div>
  );
}
