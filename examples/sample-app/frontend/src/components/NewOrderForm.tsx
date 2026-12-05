import { useState } from "react";
import axios from "axios";

export const NewOrderForm = ({ onCreated }: { onCreated: (o: any) => void }) => {
  const [email, setEmail] = useState("");
  const submit = async () => {
    const r = await axios.post("/api/orders", { customerEmail: email, items: [] });
    onCreated(r.data);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Customer email" />
      <button type="submit">Create order</button>
    </form>
  );
};
export default NewOrderForm;
