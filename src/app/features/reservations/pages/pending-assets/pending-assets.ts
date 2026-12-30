import { CommonModule } from "@angular/common";
import { Component, computed, HostListener, OnInit, signal } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Reservation, RESERVATION_HISTORY_ACTION_LABELS, RESERVATION_STATUS_LABELS, RESERVATION_STEP_BY_STATUS, ReservationDetail, ReservationStatus, SpaceOption } from "../../models/reservation.interface";
import { OptionsService } from "../../services/options.service";
import { ReservationService } from "../../services/reservation.service";
import { apiErrorMessage } from "../../utils/api-error";
import { ReservationDetailModalComponent } from "../reservation-detail-modal/reservation-detail-modal.component";
import { createPager, TablePager } from '../../../../shared/components/table-pager/table-pager';

type TabId = 'Pendientes' | 'Asignadas' | 'Canceladas' | 'Todas';

type ColKey = 'turn' | 'requester' | 'career' | 'space' | 'date' | 'status';
const NO_FILTERS: Record<ColKey, string> = { turn: '', requester: '', career: '', space: '', date: '', status: '' };

interface Tab {
    id: TabId;
    label: string;
    matches: (status: ReservationStatus) => boolean;
    desc: string;
    icon: string;
    tone: string;
}

// Estado del modal de acción. A diferencia de los otros roles, acá "assign"
// necesita además la lista de espacios libres y el espacio elegido.
interface ActionState {
    reservation: Reservation;
    kind: 'assign' | 'reject';
    justification: string;
    selectedSpaceId: string | null;
    freeSpaces: SpaceOption[];
    isLoadingSpaces: boolean;
    isSaving: boolean;
}

@Component({
    selector: 'app-pending-assets',
    standalone: true,
    imports: [CommonModule, FormsModule, ReservationDetailModalComponent, TablePager],
    templateUrl: './pending-assets.html',
    // La interfaz es la de Coordinador; el archivo propio solo lleva las diferencias.
    styleUrls: ['../pending-coordinator/pending-coordinator.scss', './pending-assets.scss'],
})

export class PendingAssetsComponent implements OnInit {
    readonly statusLabels = RESERVATION_STATUS_LABELS;

    readonly tabs: Tab[] = [
        { id: 'Pendientes', label: 'Pendientes', desc: 'Esperan asignación', icon: 'bi-clock', tone: 'icon-warn', matches: (s) => s === 'PendingAssets' },
        { id: 'Asignadas', label: 'Asignadas', desc: 'Con espacio asignado', icon: 'bi-check-lg', tone: 'icon-ok', matches: (s) => s === 'Approved' },
        { id: 'Canceladas', label: 'Canceladas', desc: 'Por el solicitante', icon: 'bi-slash-circle', tone: 'icon-cancelled', matches: (s) => s === 'Cancelled' },
        { id: 'Todas', label: 'Todas', desc: 'Total de solicitudes', icon: 'bi-list', tone: 'icon-all', matches: () => true },
    ];

    readonly activeTab = signal<TabId>('Pendientes');
    readonly reservations = signal<Reservation[]>([]);
    readonly isLoading = signal(true);
    readonly errorMessage = signal<string | null>(null);

    readonly action = signal<ActionState | null>(null);

    readonly selectedDetail = signal<ReservationDetail | null>(null);
    readonly isLoadingDetail = signal(false);
    readonly detailError = signal<string | null>(null);

    private readonly roleLabels: Record<string, string> = {
        Student: 'Estudiante', Teacher: 'Docente', Coordinator: 'Coordinador',
    };

    // Filas de la pestaña con los embudos aplicados.
    readonly filteredReservations = computed(() => {
        const f = this.colFilters();
        const has = (value: string | null | undefined, text: string) =>
            !text || (value ?? '').toLowerCase().includes(text.trim().toLowerCase());
        return this.tabRows().filter((r) => has(r.turn, f.turn)
            && has(`${r.requesterName ?? ''} ${this.requesterLabel(r)}`, f.requester)
            && (!f.career || r.careerName === f.career)
            && (f.space === '__none__' ? !r.spaceName : !f.space || r.spaceName === f.space)
            && (!f.date || r.date.slice(0, 10) === f.date)
            && (!f.status || r.currentStatus === f.status));
    });

  readonly pager = createPager(this.filteredReservations);

    // ---------- Filtros de embudo (uno por columna) ----------
    readonly colFilters = signal<Record<ColKey, string>>({ ...NO_FILTERS });
    readonly openFilter = signal<ColKey | null>(null);

    readonly tabRows = computed(() => {
        const tab = this.tabs.find((t) => t.id === this.activeTab())!;
        return this.reservations().filter((r) => tab.matches(r.currentStatus));
    });

    // Las listas solo ofrecen lo que existe en la pestaña actual.
    readonly options = computed(() => {
        const unique = (values: (string | null | undefined)[]) =>
            [...new Set(values.filter((v): v is string => !!v))].sort();
        const rows = this.tabRows();
        return {
            career: unique(rows.map((r) => r.careerName)),
            space: unique(rows.map((r) => r.spaceName)),
            status: [...new Set(rows.map((r) => r.currentStatus))],
        };
    });

    readonly statusOptions = computed(() =>
        this.options().status.map((s) => ({ value: s as string, label: this.statusLabels[s] })));

    readonly hasFilters = computed(() => Object.values(this.colFilters()).some((v) => v !== ''));

    toggleColumn(key: ColKey): void {
        this.openFilter.update((current) => (current === key ? null : key));
    }

    setColumn(key: ColKey, value: string): void {
        this.colFilters.update((f) => ({ ...f, [key]: value }));
    }

    pick(key: ColKey, value: string): void {
        this.setColumn(key, this.colFilters()[key] === value ? '' : value);
        this.openFilter.set(null);
    }

    clearAllFilters(): void {
        this.colFilters.set({ ...NO_FILTERS });
        this.openFilter.set(null);
    }

    readonly tabCounts = computed(() => Object.fromEntries(
        this.tabs.map((t) => [t.id, this.reservations().filter((r) => t.matches(r.currentStatus)).length]),
    ) as Record<TabId, number>);

    @HostListener('document:click')
    closeMenus(): void {
        this.openFilter.set(null);
    }

    constructor(
        private reservationService: ReservationService,
        private optionsService: OptionsService,
    ) { }

    ngOnInit(): void {
        this.load();
    }

    load(): void {
        this.isLoading.set(true);
        this.errorMessage.set(null);

        this.reservationService.listForAssets().subscribe({
            next: (reservations) => {
                this.reservations.set(reservations);
                this.isLoading.set(false);
            },
            error: (err) => {
                console.error(err);
                this.errorMessage.set('Error al cargar las reservas. Intenta nuevamente más tarde.');
                this.isLoading.set(false);
            },
        });
    }

    selectTab(tab: TabId): void {
        this.detailError.set(null);
        this.activeTab.set(tab);
        this.clearAllFilters();
    }

    requesterLabel(r: Reservation): string {
        const role = this.roleLabels[r.requesterRole ?? ''] ?? r.requesterRole;
        return [r.requesterIdentification || 'Sin cédula', role].filter(Boolean).join(' · ');
    }
    // ---------- modal de asignar / rechazar ----------

    openAction(reservation: Reservation, kind: 'assign' | 'reject'): void {
        this.action.set({
            reservation,
            kind,
            justification: '',
            // Si ya traía un espacio tentativo, queda preseleccionado (Bienes
            // puede cambiarlo por otro libre o confirmarlo tal cual).
            selectedSpaceId: reservation.spaceId,
            freeSpaces: [],
            isLoadingSpaces: kind === 'assign',
            isSaving: false,
        });

        if (kind === 'assign') this.loadFreeSpaces(reservation);
    }

    private loadFreeSpaces(r: Reservation): void {
        // r.date viene como "2026-10-07T00:00:00Z": el endpoint solo quiere la fecha.
        this.optionsService
            .getFreeSpacesForSlot(r.date.slice(0, 10), r.startTime, r.endTime, r.id)
            .subscribe({
                next: (spaces) => {
                    this.action.update((a) => (a ? { ...a, freeSpaces: spaces, isLoadingSpaces: false } : a));
                },
                error: () => {
                    this.errorMessage.set('No se pudieron cargar los espacios disponibles.');
                    this.action.update((a) => (a ? { ...a, isLoadingSpaces: false } : a));
                },
            });
    }

    closeAction(): void {
        this.action.set(null);
    }

    // Habilita el botón "Confirmar". Rechazar exige justificación; asignar no,
    // pero una reserva que ya tenía espacio o eligió uno puede confirmarse.
    // Una reserva solo de recursos (sin espacio) se puede asignar sin espacio.
    canConfirm(a: ActionState): boolean {
        if (a.isSaving) return false;
        if (a.kind === 'reject') return !!a.justification.trim();
        return !a.isLoadingSpaces;
    }

    confirmAction(): void {
        const current = this.action();
        if (!current || !this.canConfirm(current)) return;

        this.action.set({ ...current, isSaving: true });

        const id = current.reservation.id;
        const call =
            current.kind === 'assign'
                ? this.reservationService.assign(
                    id,
                    current.justification.trim() || 'Espacio asignado por Bienes',
                    current.selectedSpaceId,
                )
                : this.reservationService.reject(id, current.justification);

        call.subscribe({
            next: () => {
                this.action.set(null);
                this.load();
            },
            error: () => {
                this.errorMessage.set('No se pudo procesar la solicitud. Intenta de nuevo.');
                this.action.update((a) => (a ? { ...a, isSaving: false } : a));
            },
        });
    }

    // ---------- modal de detalle (ojito) ----------

    openDetail(reservationId: string): void {
        this.detailError.set(null); // limpia un aviso anterior
        this.isLoadingDetail.set(true);
        this.reservationService.getById(reservationId).subscribe({
            next: (detail) => {
                this.selectedDetail.set(detail);
                this.isLoadingDetail.set(false);
            },
            error: (err) => {
                // Muestra el `description` del backend; si no hay, el texto de respaldo.
                this.detailError.set(
                    apiErrorMessage(err, 'No se pudo cargar el detalle de la solicitud.')
                );
                this.isLoadingDetail.set(false);
            },
        });
    }

    closeDetail(): void {
        this.selectedDetail.set(null);
    }
}