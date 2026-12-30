import { CommonModule } from '@angular/common';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { RESERVATION_STATUS_LABELS, Reservation, ReservationDetail } from '../../models/reservation.interface';
import { ReservationService } from '../../services/reservation.service';
import { VoucherModalComponent } from '../../../../shared/components/voucher-modal/voucher-modal.component';
import { apiErrorMessage } from '../../utils/api-error';
import { ReservationDetailModalComponent } from '../reservation-detail-modal/reservation-detail-modal.component';

import { AuthService } from '../../../../core/auth/auth.service';
import { TablePager } from '../../../../shared/components/table-pager/table-pager';

type StatusFilter = 'all' | 'pending' | 'approved' | 'draft' | 'closed';
type View = 'mine' | 'others';
type ColKey = 'turn' | 'requester' | 'space' | 'date' | 'reason' | 'status';
const FILTER_KEYS: StatusFilter[] = ['pending', 'approved', 'draft', 'closed'];
const NO_FILTERS: Record<ColKey, string> = { turn: '', requester: '', space: '', date: '', reason: '', status: '' };

function matchesFilter(r: Reservation, f: StatusFilter): boolean {
  switch (f) {
    case 'pending': return r.currentStatus.startsWith('Pending');
    case 'approved': return r.currentStatus === 'Approved';
    case 'draft': return r.currentStatus === 'Draft';
    case 'closed': return r.currentStatus === 'Rejected' || r.currentStatus === 'Cancelled';
    default: return true;
  }
}

function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

@Component({
  selector: 'app-reservation-list',
  standalone: true,
  imports: [CommonModule, RouterLink, VoucherModalComponent, ReservationDetailModalComponent, TablePager],
  templateUrl: './reservation-list.html',
})
export class ReservationListComponent implements OnInit {
  private readonly auth = inject(AuthService);

  readonly statusLabels = RESERVATION_STATUS_LABELS;
  /** Solo estos roles pueden reservar a nombre de otra persona. */
  readonly canActForOthers = (['Coordinator', 'Bienes', 'Admin'] as const).some((r) => this.auth.hasRole(r));
  readonly view = signal<View>('mine');
  readonly reservations = signal<Reservation[]>([]);
  readonly isLoading = signal(true);
  readonly errorMessage = signal<string | null>(null);
  readonly sendingId = signal<string | null>(null);
  readonly selectedDetail = signal<ReservationDetail | null>(null);
  readonly isLoadingDetail = signal(false);
  readonly detailError = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly cancelling = signal<{ id: string; justification: string; isSaving: boolean } | null>(null);
  readonly deleting = signal<{ id: string; isSaving: boolean } | null>(null);
  // Id de la reserva cuyo voucher se está viendo. null = modal cerrado.
  readonly voucherId = signal<string | null>(null);

  readonly cards: { id: StatusFilter; label: string; desc: string; icon: string; tone: string }[] = [
    { id: 'all', label: 'Todas', desc: 'Total de solicitudes', icon: 'bi-list', tone: 'icon-all' },
    { id: 'pending', label: 'En revisión', desc: 'En el flujo', icon: 'bi-clock', tone: 'icon-warn' },
    { id: 'approved', label: 'Aprobadas', desc: 'Con comprobante', icon: 'bi-check-lg', tone: 'icon-ok' },
    { id: 'draft', label: 'Borradores', desc: 'Sin enviar', icon: 'bi-pencil', tone: 'icon-all' },
    { id: 'closed', label: 'Cerradas', desc: 'Rechazadas o canceladas', icon: 'bi-x-lg', tone: 'icon-bad' },
  ];

  readonly filter = signal<StatusFilter>('all');
  readonly colFilters = signal<Record<ColKey, string>>({ ...NO_FILTERS });
  readonly openFilter = signal<ColKey | null>(null);

  readonly columns = computed<{ key: ColKey; label: string; type: 'text' | 'date' }[]>(() => [
    { key: 'turn', label: 'Turno', type: 'text' },
    ...(this.view() === 'others' ? [{ key: 'requester' as const, label: 'Solicitante', type: 'text' as const }] : []),
    { key: 'space', label: 'Espacio', type: 'text' },
    { key: 'date', label: 'Fecha', type: 'date' },
    { key: 'reason', label: 'Motivo', type: 'text' },
  ]);

  // Solo los estados que existen en la lista actual.
  readonly statusOptions = computed(() => [...new Set(this.reservations().map((r) => r.currentStatus))]);

  readonly hasFilters = computed(() =>
    this.filter() !== 'all' || Object.values(this.colFilters()).some((v) => v !== ''));

  count(f: StatusFilter): number {
    return this.reservations().filter((r) => matchesFilter(r, f)).length;
  }

  readonly filtered = computed(() => {
    const f = this.colFilters();
    const has = (value: string | undefined, q: string) => !q || normalize(value ?? '').includes(normalize(q));
    return this.reservations().filter((r) =>
      matchesFilter(r, this.filter()) &&
      has(r.turn, f.turn) && has(r.requesterName, f.requester) && has(r.spaceName, f.space) &&
      has(r.reason, f.reason) && (!f.date || r.date.slice(0, 10) === f.date) &&
      (!f.status || r.currentStatus === f.status));
  });

  readonly pageSize = 8;
  private readonly requestedPage = signal(1);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  // Si la última página se vacía, Math.min la recorta sin necesidad de un effect.
  readonly currentPage = computed(() => Math.min(this.requestedPage(), this.totalPages()));
  readonly firstIndex = computed(() => (this.currentPage() - 1) * this.pageSize);
  readonly paged = computed(() => this.filtered().slice(this.firstIndex(), this.firstIndex() + this.pageSize));
  readonly pages = computed(() => Array.from({ length: this.totalPages() }, (_, i) => i + 1));

  goToPage(page: number): void {
    this.requestedPage.set(Math.min(Math.max(1, page), this.totalPages()));
  }

  setFilter(value: StatusFilter): void {
    this.detailError.set(null);
    this.actionError.set(null);
    this.requestedPage.set(1);
    this.filter.set(value);
  }

  setColumn(key: ColKey, value: string): void {
    this.colFilters.update((f) => ({ ...f, [key]: value }));
    this.requestedPage.set(1);
  }

  toggleColumn(key: ColKey): void {
    this.openFilter.update((current) => (current === key ? null : key));
  }

  clearAllFilters(): void {
    this.filter.set('all');
    this.colFilters.set({ ...NO_FILTERS });
    this.openFilter.set(null);
    this.requestedPage.set(1);
  }

  selectView(view: View): void {
    if (view === this.view()) return;
    this.view.set(view);
    this.clearAllFilters();
    this.detailError.set(null);
    this.actionError.set(null);
    this.load();
  }

  constructor(private reservationsService: ReservationService, private route: ActivatedRoute) { }

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const estado = params.get('estado') as StatusFilter | null;
    if (estado && FILTER_KEYS.includes(estado)) this.filter.set(estado);
    if (params.get('tab') === 'others' && this.canActForOthers) this.view.set('others');

    this.load();
  }

  private fetch() {
    return this.view() === 'others'
      ? this.reservationsService.listCreatedForOthers()
      : this.reservationsService.listMine();
  }

  private load(): void {
    const view = this.view();
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.reservations.set([]);
    this.fetch().subscribe({
      next: (reservations) => {
        if (view !== this.view()) return; // llegó tarde: ya se cambió de pestaña
        this.reservations.set(reservations);
        this.isLoading.set(false);
      },
      error: () => {
        if (view !== this.view()) return;
        this.errorMessage.set('No se pudieron cargar las reservas.');
        this.isLoading.set(false);
      },
    });
  }

  private refresh(): void {
    const view = this.view();
    this.fetch().subscribe({
      next: (reservations) => { if (view === this.view()) this.reservations.set(reservations); },
      error: (err) => console.error(err),
    });
  }

  sendDraft(id: string): void {
    this.actionError.set(null);
    const reservation = this.reservations().find((r) => r.id === id);
    if (!reservation) return;

    this.sendingId.set(id);
    this.reservationsService.submit(id, reservation.reason).subscribe({
      next: () => {
        this.sendingId.set(null);
        this.refresh();
      },
      error: (err) => {
        this.actionError.set(apiErrorMessage(err, 'No se pudo enviar la solicitud. Intenta de nuevo.'));
        this.sendingId.set(null);
      }
    })
  }

  openDetail(id: string): void {
    this.detailError.set(null); // limpia un aviso anterior
    this.isLoadingDetail.set(true);
    this.reservationsService.getById(id).subscribe({
      next: (detail) => {
        this.selectedDetail.set(detail);
        this.isLoadingDetail.set(false);
      },
      error: (err) => {
        // Muestra el `description` del backend; si no hay, el texto de respaldo.
        this.detailError.set(apiErrorMessage(err, 'No se pudo cargar el detalle.'));
        this.isLoadingDetail.set(false);
      },
    });
  }

  closeDetail(): void {
    this.selectedDetail.set(null);
  }

  openCancel(id: string): void {
    this.actionError.set(null);
    this.cancelling.set({ id, justification: 'Cancelada por el solicitante', isSaving: false });
  }

  closeCancel(): void {
    this.cancelling.set(null);
  }

  confirmCancel(): void {
    const current = this.cancelling();
    if (!current || !current.justification.trim()) return;

    this.cancelling.set({ ...current, isSaving: true });

    this.reservationsService.cancel(current.id, current.justification).subscribe({
      next: () => {
        this.cancelling.set(null);
        this.refresh();
      },
      error: (err) => {
        this.actionError.set(apiErrorMessage(err, 'No se pudo cancelar la solicitud.'));
        this.cancelling.set(null);
        this.refresh();
      },
    });
  }

  openDelete(id: string): void {
    this.actionError.set(null);
    this.deleting.set({ id, isSaving: false });
  }

  closeDelete(): void {
    this.deleting.set(null);
  }

  confirmDelete(): void {
    const current = this.deleting();
    if (!current) return;

    this.deleting.set({ ...current, isSaving: true });

    this.reservationsService.delete(current.id).subscribe({
      next: () => {
        // 204: ya no existe. Cerramos y recargamos /mine (la fila desaparece).
        this.deleting.set(null);
        this.refresh();
      },
      error: (err) => {
        // 403/404/409: mostramos el `description` y recargamos para ver el estado real.
        this.actionError.set(apiErrorMessage(err, 'No se pudo eliminar el borrador.'));
        this.deleting.set(null);
        this.refresh();
      },
    });
  }

  openVoucher(id: string): void {
    this.voucherId.set(id);
  }

  closeVoucher(): void {
    this.voucherId.set(null);
  }
}