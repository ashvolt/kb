import { Component } from "@angular/core";
import { Router } from "@angular/router";
import { AuthService } from "./auth.service";

@Component({
  selector: "app-login",
  standalone: true,
  templateUrl: "./login.component.html",
})
export class LoginComponent {
  error = "";

  constructor(private auth: AuthService, private router: Router) {}

  login(value: { email: string; password: string }) {
    this.auth.login(value.email, value.password).subscribe({
      next: () => this.router.navigate(["/orders"]),
      error: () => (this.error = "Wrong email or password"),
    });
  }
}
