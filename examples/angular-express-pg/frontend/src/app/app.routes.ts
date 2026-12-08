import { Routes } from "@angular/router";
import { LoginComponent } from "./auth/login.component";
import { OrderListComponent } from "./orders/order-list.component";
import { OrderFormComponent } from "./orders/order-form.component";

export const routes: Routes = [
  { path: "", redirectTo: "orders", pathMatch: "full" },
  { path: "login", component: LoginComponent },
  {
    path: "orders",
    children: [
      { path: "", component: OrderListComponent },
      { path: "new", component: OrderFormComponent },
      { path: ":id", loadComponent: () => import("./orders/order-detail.component").then((m) => m.OrderDetailComponent) },
    ],
  },
  { path: "**", redirectTo: "orders" },
];
