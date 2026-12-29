import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router } from '@angular/router';
import { filter, interval, merge, Observable } from 'rxjs';

import {
  NotificationService,
  Notification
} from '../services/notification.service';

import { AlertService } from '../../alerts/services/alert.service';
import { Alert } from '../../alerts/models/alert.interface';
import { AuthService } from '../../../core/auth/auth.service';
import { ReservationService } from '../../reservations/services/reservation.service';
import { Reservation, ReservationStatus } from '../../reservations/models/reservation.interface';

// Bandeja de reservas que un rol tiene por revisar.
interface Inbox {
  route: string;
  status: ReservationStatus;
  role: 'Coordinator' | 'Vicerrector' | 'Bienes';
  action: string;
  load: () => Observable<Reservation[]>;
}

@Component({
  selector: 'app-notification-bell',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './notification-bell.html',
  styleUrl: './notification-bell.scss'
})
export class NotificationBellComponent implements OnInit {

  private notificationService = inject(NotificationService);
  private alertService = inject(AlertService);
  private router = inject(Router);
  private authService = inject(AuthService);
  private reservationService = inject(ReservationService);
  private destroyRef = inject(DestroyRef);

  // El admin puede atender las tres bandejas, así que ve las tres.
  private readonly inboxes: Inbox[] = ([
    { route: '/reservations/pending-coordinator', status: 'PendingCoordinator', role: 'Coordinator',
      action: 'revisar', load: () => this.reservationService.listForMyCareer() },
    { route: '/reservations/pending-vicerrector', status: 'PendingVicerrector', role: 'Vicerrector',
      action: 'autorizar', load: () => this.reservationService.listForVicerrector() },
    { route: '/reservations/pending-assets', status: 'PendingAssets', role: 'Bienes',
      action: 'asignar', load: () => this.reservationService.listForAssets() },
  ] as Inbox[]).filter(inbox => this.authService.hasRole(inbox.role, 'Admin'));

  private pendingCounts = signal<Record<string, number>>({});

  pendingItems = computed(() => this.inboxes
    .map(inbox => {
      const count = this.pendingCounts()[inbox.route] ?? 0;
      const noun = count === 1 ? 'solicitud pendiente' : 'solicitudes pendientes';
      return { route: inbox.route, count, text: `${count} ${noun} de ${inbox.action}` };
    })
    .filter(item => item.count > 0));

  notifications = signal<Notification[]>([]);
  alerts = signal<Alert[]>([]);

  showNotifications = signal(false);

  // Avisos de alertas pendientes y, para quien reportó, el de su resolución.
  visibleNotifications = computed(() => {
    const alerts = this.alerts();

    return this.notifications().filter(notification => {

      if (!notification.alertId) {
        return true;
      }

      const alert = alerts.find(
        a => a.id === notification.alertId
      );

      if (!alert) {
        return false;
      }

      return this.isResolution(notification) || !alert.isResolved;
    });
  });

  unreadNotifications = computed(() =>
    this.visibleNotifications().filter(
      notification => !notification.isRead
    )
  );

  // Número de la campana: solicitudes por revisar más avisos sin leer.
  badgeCount = computed(() =>
    this.pendingItems().reduce((total, item) => total + item.count, 0)
    + this.unreadNotifications().length
  );

  // "Tu reporte fue atendido" es el texto de los avisos anteriores
  private isResolution(notification: Notification): boolean {
    return /^Tu (alerta fue resuelta|reporte fue atendido)/.test(notification.message);
  }

  ngOnInit(): void {
    this.refresh();

    // Se actualiza al cambiar de pantalla y cada minuto
    merge(
      this.router.events.pipe(filter(event => event instanceof NavigationEnd)),
      interval(60_000)
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refresh());
  }

  private refresh(): void {
    this.loadNotifications();
    this.loadAlerts();
    this.loadPending();
  }

  private loadPending(): void {
    for (const inbox of this.inboxes) {
      inbox.load().subscribe({
        next: rows => this.pendingCounts.update(counts => ({
          ...counts,
          [inbox.route]: rows.filter(r => r.currentStatus === inbox.status).length
        })),
        error: err => console.error('Error al contar solicitudes pendientes:', err)
      });
    }
  }

  openInbox(route: string): void {
    this.showNotifications.set(false);
    this.router.navigate([route]);
  }

  loadNotifications(): void {
    this.notificationService.getMyNotifications().subscribe({
      next: (data) => {
        this.notifications.set(data);
      },
      error: (err) => {
        console.error(
          'Error al cargar notificaciones:',
          err
        );
      }
    });
  }

  loadAlerts(): void {
    this.alertService.getAll().subscribe({
      next: (data) => {
        this.alerts.set(data);
      },
      error: (err) => {
        console.error(
          'Error al cargar alertas para notificaciones:',
          err
        );
      }
    });
  }

  toggleNotifications(): void {
    this.showNotifications.update(
      value => !value
    );

    // Al abrir se traen los avisos nuevos
    if (this.showNotifications()) {
      this.refresh();
    }
  }

  markNotificationAsRead(
    notification: Notification
  ): void {

    const goToAlert = () => {

      if (!notification.alertId) {
        this.openReservations(notification);
        return;
      }

      if (notification.alertId) {

        this.showNotifications.set(false);

        // "t" hace que el detalle se abra aunque ya se esté en esa alerta
        this.router.navigate(['/alerts'], {
          queryParams: {
            alertId: notification.alertId,
            t: Date.now()
          }
        });

      }
    };

    // Si ya estaba leída, solamente ir a la alerta.
    if (notification.isRead) {
      goToAlert();
      return;
    }

    this.notificationService
      .markAsRead(notification.id)
      .subscribe({

        next: () => {

          this.notifications.update(
            notifications =>
              notifications.map(n =>
                n.id === notification.id
                  ? { ...n, isRead: true }
                  : n
              )
          );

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

  // Avisos de reservas: la cancelada lleva al revisor a su bandeja; el resto, a las reservas.
  private openReservations(notification: Notification): void {
    this.showNotifications.set(false);

    const inbox = this.inboxes[0];
    if (inbox && notification.message.includes('cancelada por el solicitante')) {
      this.router.navigate([inbox.route]);
      return;
    }

    const createdForOther = notification.message.includes('que creaste');
    this.router.navigate(['/reservations'], createdForOther ? { queryParams: { tab: 'others' } } : {});
  }

  getNotificationMessage(
    notification: Notification
  ): string {

    if (!notification.alertId) {
      return notification.message;
    }

    if (this.isResolution(notification)) {
      return 'Tu alerta fue resuelta';
    }

    const alert = this.alerts().find(
      a => a.id === notification.alertId
    );

    if (alert?.createdByName) {
      return `${alert.createdByName} reportó una alerta`;
    }

    return 'Se reportó una nueva alerta';
  }
}