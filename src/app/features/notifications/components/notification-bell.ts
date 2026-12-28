import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';

import {
  NotificationService,
  Notification
} from '../services/notification.service';

import { AlertService } from '../../alerts/services/alert.service';
import { Alert } from '../../alerts/models/alert.interface';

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

  // "Tu reporte fue atendido" es el texto de los avisos anteriores
  private isResolution(notification: Notification): boolean {
    return /^Tu (alerta fue resuelta|reporte fue atendido)/.test(notification.message);
  }

  ngOnInit(): void {
    this.loadNotifications();
    this.loadAlerts();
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
      this.loadNotifications();
      this.loadAlerts();
    }
  }

  markNotificationAsRead(
    notification: Notification
  ): void {

    const goToAlert = () => {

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