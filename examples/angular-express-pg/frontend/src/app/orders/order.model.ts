export interface Order {
  id: number;
  customerEmail: string;
  quantity: number;
  note?: string;
  status: "pending" | "shipped" | "cancelled";
}

export type NewOrder = Pick<Order, "customerEmail" | "quantity" | "note">;
