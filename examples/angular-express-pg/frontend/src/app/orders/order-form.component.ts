import { Component, inject } from "@angular/core";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";
import { Router } from "@angular/router";
import { MatSnackBar } from "@angular/material/snack-bar";
import { OrderService } from "./order.service";

@Component({
  selector: "app-order-form",
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: "./order-form.component.html",
  styleUrl: "./order-form.component.css",
})
export class OrderFormComponent {
  private fb = inject(FormBuilder);

  form = this.fb.nonNullable.group({
    customerEmail: ["", [Validators.required, Validators.email]],
    quantity: [1, [Validators.required, Validators.min(1), Validators.max(100)]],
    note: ["", Validators.maxLength(200)],
  });
  saving = false;
  errorMessage = "";

  constructor(private orders: OrderService, private router: Router, private snackBar: MatSnackBar) {}

  submit() {
    if (this.form.invalid) return;
    this.saving = true;
    this.orders.create(this.form.getRawValue()).subscribe({
      next: (order) => {
        this.snackBar.open("Order created", "Close");
        this.router.navigate(["/orders", order.id]);
      },
      error: () => {
        this.errorMessage = "Could not create the order. Try again.";
        this.saving = false;
      },
    });
  }
}
