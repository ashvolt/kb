import { Component, OnInit } from "@angular/core";
import { OrderService } from "./order.service";
import { Order } from "./order.model";

@Component({
  selector: "app-order-list",
  standalone: true,
  templateUrl: "./order-list.component.html",
})
export class OrderListComponent implements OnInit {
  orders: Order[] = [];
  status = "";

  constructor(private orderService: OrderService) {}

  ngOnInit() {
    this.load();
  }

  load() {
    this.orderService.list(this.status).subscribe((orders) => (this.orders = orders));
  }

  filter(status: string) {
    this.status = status;
    this.load();
  }

  cancel(id: number) {
    this.orderService.cancel(id).subscribe(() => this.load());
  }
}
