import { Injectable } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { environment } from "../../environments/environment";
import { NewOrder, Order } from "./order.model";

@Injectable({ providedIn: "root" })
export class OrderService {
  private readonly baseUrl = `${environment.apiUrl}/orders`;

  constructor(private http: HttpClient) {}

  list(status?: string) {
    return this.http.get<Order[]>(this.baseUrl, { params: status ? { status } : {} });
  }

  get(id: number) {
    return this.http.get<Order>(`${this.baseUrl}/${id}`);
  }

  create(order: NewOrder) {
    return this.http.post<Order>(this.baseUrl, order);
  }

  cancel(id: number) {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }
}
