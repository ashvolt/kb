import { Component, EventEmitter, Input, Output } from "@angular/core";

@Component({
  selector: "app-status-badge",
  standalone: true,
  template: `<span class="badge" (click)="selected.emit(status)">{{ status }}</span>`,
})
export class StatusBadgeComponent {
  @Input() status = "";
  @Output() selected = new EventEmitter<string>();
}
