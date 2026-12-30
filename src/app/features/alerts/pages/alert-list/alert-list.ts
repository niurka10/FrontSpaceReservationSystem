import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertService } from '../../services/alert.service';
import { Alert } from '../../models/alert.interface';
import { AuthService } from '../../../../core/auth/auth.service';
import {
    NotificationService,
    Notification
} from '../../../notifications/services/notification.service';
import { createPager, TablePager } from '../../../../shared/components/table-pager/table-pager';

type ColumnFilter = 'type' | 'description' | 'target' | 'date';
type TextFilter = 'type' | 'description' | 'target' | 'from' | 'to';

const NO_FILTERS: Record<TextFilter, string> = {
    type: '', description: '', target: '', from: '', to: ''
};

@Component({
    selector: 'app-alert-list',
    standalone: true,
    imports: [CommonModule, TablePager],
    templateUrl: './alert-list.html',
    styleUrl: './alert-list.scss'
})
export class AlertList implements OnInit {

    private alertService = inject(AlertService);
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private authService = inject(AuthService);
    private notificationService = inject(NotificationService);

    alerts = signal<Alert[]>([]);
    loading = signal(true);
    error = signal<string | null>(null);

    // Pestaña actual
    activeTab = signal<'pending' | 'resolved' | 'all'>('pending');

    // Filtros de columna; se combinan con la pestaña
    filters = signal({ ...NO_FILTERS });
    openFilter = signal<ColumnFilter | null>(null);

    readonly typeOptions = [
        { value: '1', label: 'Daño' },
        { value: '2', label: 'No disponible' },
        { value: '3', label: 'Mantenimiento' },
        { value: '4', label: 'Incidencia' },
        { value: '5', label: 'Otro' }
    ];

    readonly targetOptions = [
        { value: 'space', label: 'Solo espacio' },
        { value: 'resource', label: 'Solo recurso' },
        { value: 'both', label: 'Espacio y recurso' }
    ];

    activeChips = computed(() => {
        const f = this.filters();
        const chips: { key: ColumnFilter; text: string }[] = [];

        if (f.type) {
            const label = this.typeOptions.find(o => o.value === f.type)?.label;
            chips.push({ key: 'type', text: `Tipo: ${label}` });
        }
        if (f.description.trim()) {
            chips.push({ key: 'description', text: `Descripción: ${f.description.trim()}` });
        }
        if (f.target) {
            const label = this.targetOptions.find(o => o.value === f.target)?.label;
            chips.push({ key: 'target', text: `Destino: ${label}` });
        }
        if (f.from || f.to) {
            const range = [
                f.from && `desde ${this.formatDay(f.from)}`,
                f.to && `hasta ${this.formatDay(f.to)}`
            ].filter(Boolean).join(' ');
            chips.push({ key: 'date', text: `Fecha: ${range}` });
        }

        return chips;
    });

    // Alertas filtradas según la pestaña y los filtros de columna
    filteredAlerts = computed(() => {
        const tab = this.activeTab();
        const f = this.filters();
        const term = this.normalize(f.description);

        return this.alerts().filter(alert => {
            if (tab === 'pending' && alert.isResolved) return false;
            if (tab === 'resolved' && !alert.isResolved) return false;
            if (f.type && String(alert.type) !== f.type) return false;
            if (term && !this.normalize(alert.description).includes(term)) return false;
            if (f.target && this.targetOf(alert) !== f.target) return false;

            const day = this.localDay(alert.createdAt);
            if (f.from && day < f.from) return false;
            if (f.to && day > f.to) return false;

            return true;
        });
    });

  readonly pager = createPager(this.filteredAlerts);

    private targetOf(alert: Alert): 'space' | 'resource' | 'both' {
        if (alert.spaceId && alert.resourceId) return 'both';
        return alert.spaceId ? 'space' : 'resource';
    }

    toggleFilter(column: ColumnFilter): void {
        this.openFilter.update(open => open === column ? null : column);
    }

    closeFilter(): void {
        this.openFilter.set(null);
    }

    setFilter(key: TextFilter, value: string): void {
        this.filters.update(f => ({ ...f, [key]: value }));
    }

    pick(key: 'type' | 'target', value: string): void {
        this.setFilter(key, value);
        this.closeFilter();
    }

    hasFilter(column: ColumnFilter): boolean {
        return this.activeChips().some(chip => chip.key === column);
    }

    clearFilter(column: ColumnFilter): void {
        if (column === 'date') {
            this.filters.update(f => ({ ...f, from: '', to: '' }));
        } else {
            this.setFilter(column, '');
        }
    }

    clearFilters(): void {
        this.filters.set({ ...NO_FILTERS });
        this.closeFilter();
    }

    // Ignora mayúsculas y tildes al buscar
    private normalize(text: string): string {
        return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    }

    // Día local en formato yyyy-mm-dd, el mismo que entrega <input type="date">
    private localDay(value: string): string {
        const d = new Date(value);
        const pad = (n: number) => String(n).padStart(2, '0');
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    private formatDay(day: string): string {
        return day.split('-').reverse().join('/');
    }

    showResolveModal = signal(false);
    selectedAlert = signal<Alert | null>(null);
    selectedAlertId = signal<string | null>(null);
    resolutionObservation = signal('');
    showDetailModal = signal(false);
    detailAlert = signal<Alert | null>(null);

    notifications = signal<Notification[]>([]);

    unreadNotifications = computed(() =>
        this.notifications().filter(n => !n.isRead)
    );

    showNotifications = signal(false);

    // Verifica si el usuario tiene permiso para resolver alertas
    canResolve(): boolean {
        return this.authService.hasRole('Bienes', 'Admin');
    }

    // Alerta cuyo detalle hay que abrir al llegar desde la campana
    private alertToOpen: string | null = null;

    ngOnInit(): void {

        this.route.queryParams.subscribe(params => {

            const alertId = params['alertId'] ?? null;

            this.selectedAlertId.set(alertId);
            this.alertToOpen = alertId;

            this.loadAlerts();
            this.loadNotifications();
        });
    }

    loadAlerts(): void {
        this.loading.set(true);
        this.error.set(null);

        this.alertService.getAll().subscribe({
            next: (data) => {

                this.alerts.set(data);
                this.loading.set(false);

                const alertId = this.selectedAlertId();

                if (alertId) {

                    const alert = data.find(a => a.id === alertId);

                    if (alert) {
                        this.selectedAlert.set(alert);

                        // Solo una vez: recargar tras resolver no lo reabre
                        if (this.alertToOpen === alertId) {
                            this.alertToOpen = null;
                            this.openDetailModal(alert);
                        }
                    } else {
                        console.warn(
                            'No se encontró la alerta con ID:',
                            alertId
                        );
                    }
                }
            },

            error: (err) => {
                console.error('Error al cargar alertas:', err);
                this.error.set('No se pudieron cargar las alertas.');
                this.loading.set(false);
            }
        });
    }

    setTab(tab: 'pending' | 'resolved' | 'all'): void {
        this.activeTab.set(tab);
    }

    create(): void {
        this.router.navigate(['/alerts/new']);
    }

    openDetailModal(alert: Alert): void {
        this.detailAlert.set(alert);
        this.showDetailModal.set(true);
    }

    closeDetailModal(): void {
        this.showDetailModal.set(false);
        this.detailAlert.set(null);
    }
    openResolveModal(alert: Alert): void {
        this.selectedAlert.set(alert);
        this.resolutionObservation.set('');
        this.showResolveModal.set(true);
    }

    cancelResolve(): void {
        this.showResolveModal.set(false);
        this.selectedAlert.set(null);
        this.resolutionObservation.set('');
    }

    confirmResolve(): void {
        const alert = this.selectedAlert();
        const observation = this.resolutionObservation().trim();

        if (!alert) {
            return;
        }

        if (!observation) {
            this.error.set('La observación es obligatoria.');
            return;
        }

        this.alertService.resolve(alert.id, observation).subscribe({
            next: () => {
                this.showResolveModal.set(false);
                this.selectedAlert.set(null);
                this.resolutionObservation.set('');

                // Volver a cargar para que la alerta
                // salga de Pendientes y aparezca en Resueltas.
                this.loadAlerts();

                // Actualizar también las notificaciones.
                this.loadNotifications();
            },
            error: (err) => {
                console.error('Error al resolver alerta:', err);
                this.error.set('No se pudo resolver la alerta.');
            }
        });
    }

    loadNotifications(): void {
        this.notificationService.getMyNotifications().subscribe({
            next: (data) => {
                this.notifications.set(data);
            },
            error: (err) => {
                console.error('Error al cargar notificaciones:', err);
            }
        });
    }

    markNotificationAsRead(notification: Notification): void {

        const goToAlert = () => {
            if (notification.alertId) {
                this.router.navigate(['/alerts'], {
                    queryParams: {
                        alertId: notification.alertId
                    }
                });
            }
        };

        // Si ya estaba leída, igual podemos ir a la alerta.
        if (notification.isRead) {
            goToAlert();
            return;
        }

        this.notificationService.markAsRead(notification.id).subscribe({
            next: () => {

                this.notifications.update(notifications =>
                    notifications.map(n =>
                        n.id === notification.id
                            ? { ...n, isRead: true }
                            : n
                    )
                );

                // Después de marcar como leída,
                // ir exactamente a la alerta relacionada.
                goToAlert();
            },

            error: (err) => {
                console.error(
                    'Error al marcar notificación como leída:',
                    err
                );
            }
        });
    }
    toggleNotifications(): void {
        this.showNotifications.update(value => !value);
    }
}

