import { Component, OnInit, inject } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { ToastrService } from "ngx-toastr";
import { EMPTY, catchError } from "rxjs";
import { OrderService } from "./order.service";
import { Order } from "./order.model";

@Component({
  selector: "app-order-detail",
  standalone: true,
  template: `
    <h1>Order {{ order?.id }}</h1>
    <p>{{ order?.customerEmail }} · {{ order?.quantity }}</p>
    <button (click)="cancel()">Cancel order</button>
  `,
})
export class OrderDetailComponent implements OnInit {
  private orders = inject(OrderService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private toastr = inject(ToastrService);
  order?: Order;

  ngOnInit() {
    const id = Number(this.route.snapshot.paramMap.get("id"));
    this.orders.get(id).subscribe((o) => (this.order = o));
  }

  cancel() {
    if (!this.order) return;
    this.orders
      .cancel(this.order.id)
      .pipe(
        catchError(() => {
          this.toastr.error("Cancelling failed");
          return EMPTY;
        }),
      )
      .subscribe(() => {
        this.toastr.success("Order cancelled");
        this.router.navigateByUrl("/orders");
      });
  }
}
