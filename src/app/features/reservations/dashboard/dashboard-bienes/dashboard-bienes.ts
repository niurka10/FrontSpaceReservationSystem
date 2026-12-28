import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Reservation } from '../../models/reservation.interface';
import { ReservationService } from '../../services/reservation.service';
import { apiErrorMessage } from '../../utils/api-error';

// 'en-CA' da YYYY-MM-DD en hora local; así las fechas se comparan como texto.
function isoDay(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString('en-CA');
}

const day = (r: Reservation) => r.date.slice(0, 10);
const byDate = (a: Reservation, b: Reservation) =>
  (day(a) + a.startTime).localeCompare(day(b) + b.startTime);

@Component({
  selector: 'app-dashboard-bienes',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './dashboard-bienes.html',
  styleUrl: './dashboard-bienes.scss',
})
export class DashboardBienesComponent implements OnInit {
  readonly reservations = signal<Reservation[]>([]);
  readonly isLoading = signal(true);
  readonly loadError = signal<string | null>(null);

  private readonly approved = computed(() => this.reservations().filter((r) => r.currentStatus === 'Approved'));
  readonly pending = computed(() =>
    this.reservations().filter((r) => r.currentStatus === 'PendingAssets').sort(byDate));
  readonly cancelled = computed(() =>
    this.reservations().filter((r) => r.currentStatus === 'Cancelled').sort(byDate));

  /** Los próximos 7 días, con las reservas aprobadas de cada uno. */
  readonly week = computed(() => Array.from({ length: 7 }, (_, i) => {
    const iso = isoDay(i);
    const [y, m, d] = iso.split('-').map(Number);
    return {
      iso,
      name: new Date(y, m - 1, d).toLocaleDateString('es-EC', { weekday: 'short' }),
      number: d,
      items: this.approved().filter((r) => day(r) === iso).sort(byDate),
    };
  }));

  /** Espacios con más reservas aprobadas; la barra es relativa al primero. */
  readonly topSpaces = computed(() => {
    const totals = new Map<string, number>();
    for (const r of this.approved()) {
      if (r.spaceName) totals.set(r.spaceName, (totals.get(r.spaceName) ?? 0) + 1);
    }
    const rows = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5);
    return rows.map(([name, total]) => ({ name, total, percent: (total / rows[0][1]) * 100 }));
  });

  readonly stats = computed(() => [
    { label: 'Por asignar', value: this.pending().length, icon: 'bi-inbox' },
    { label: 'Se usan hoy', value: this.week()[0].items.length, icon: 'bi-calendar-check' },
    { label: 'Próximos 7 días', value: this.week().reduce((n, d) => n + d.items.length, 0), icon: 'bi-calendar-week' },
    { label: 'Canceladas', value: this.cancelled().length, icon: 'bi-slash-circle' },
  ]);

  constructor(private reservationService: ReservationService) {}

  ngOnInit(): void {
    this.reservationService.listForAssets().subscribe({
      next: (rows) => {
        this.reservations.set(rows);
        this.isLoading.set(false);
      },
      error: (err) => {
        this.loadError.set(apiErrorMessage(err, 'No se pudo cargar el resumen.'));
        this.isLoading.set(false);
      },
    });
  }
}
