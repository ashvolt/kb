import { useEffect, useState } from "react";
import { api } from "../api/client";

export default function UsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  useEffect(() => { api.get("/api/users").then((r) => setUsers(r.data)); }, []);
  const promote = (id: string) => api.patch(`/api/users/${id}`, { role: "manager" });
  return (
    <ul>
      {users.map((u) => <li key={u.id}>{u.email} <button onClick={() => promote(u.id)}>Make manager</button></li>)}
    </ul>
  );
}
