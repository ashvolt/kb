import { Link } from "react-router-dom";

export default function OrderTable({ orders }: { orders: any[] }) {
  return (
    <table>
      <tbody>
        {orders.map((o) => (
          <tr key={o.id}><td><Link to={`/orders/${o.id}`}>{o.id}</Link></td><td>{o.total}</td><td>{o.status}</td></tr>
        ))}
      </tbody>
    </table>
  );
}
