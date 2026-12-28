import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AlertService } from '../../services/alert.service';
import { AlertReservation, AlertTarget, CreateAlertRequest } from '../../models/alert.interface';
import { AuthService } from '../../../../core/auth/auth.service';
import { SpaceService } from '../../../spaces/services/space.service';
import { ResourceService } from '../../../resources/services/resource.service';

@Component({
  selector: 'app-alert-form',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './alert-form.html',
  // Se reutilizan los estilos de "Reservar recursos"
  styleUrls: [
    '../../../reservations/pages/reservation-form/reservation-form.scss',
    './alert-form.scss'
  ],
})
export class AlertForm implements OnInit {

  private alertService = inject(AlertService);
  private router = inject(Router);
  private spaceService = inject(SpaceService);
  private resourceService = inject(ResourceService);

  // Bienes y Admin eligen entre todo; los demás, entre lo de sus reservas
  readonly canPickAnything = inject(AuthService).hasRole('Bienes', 'Admin');

  type = signal(1);
  description = signal('');
  resourceId = signal<string | null>(null);
  spaceId = signal<string | null>(null);

  loading = signal(false);
  error = signal<string | null>(null);

  reservations = signal<AlertReservation[]>([]);
  reservationId = signal<string | null>(null);
  allSpaces = signal<AlertTarget[]>([]);
  allResources = signal<AlertTarget[]>([]);
  loadingOptions = signal(true);

  private selectedReservation = computed(() =>
    this.reservations().find(r => r.reservationId === this.reservationId()) ?? null
  );

  spaceOptions = computed<AlertTarget[]>(() => {
    if (this.canPickAnything) return this.allSpaces();
    const space = this.selectedReservation()?.space;
    return space ? [space] : [];
  });

  resourceOptions = computed<AlertTarget[]>(() =>
    this.canPickAnything ? this.allResources() : this.selectedReservation()?.resources ?? []
  );

  noReservations = computed(() =>
    !this.canPickAnything && !this.loadingOptions() && this.reservations().length === 0
  );

  ngOnInit(): void {
    const fail = () => {
      this.error.set('No se pudieron cargar las opciones.');
      this.loadingOptions.set(false);
    };

    if (this.canPickAnything) {
      this.spaceService.getAll().subscribe({
        next: (data) => {
          this.allSpaces.set(data);
          this.loadingOptions.set(false);
        },
        error: fail
      });
      this.resourceService.getAll().subscribe({
        next: (data) => this.allResources.set(data),
        error: fail
      });
      return;
    }

    this.alertService.getMyReservations().subscribe({
      next: (data) => {
        this.reservations.set(data);
        this.loadingOptions.set(false);
      },
      error: fail
    });
  }

  selectReservation(id: string | null): void {
    this.reservationId.set(id);
    this.spaceId.set(null);
    this.resourceId.set(null);
  }

  reservationLabel(r: AlertReservation): string {
    const day = r.date.slice(0, 10).split('-').reverse().join('/');
    const time = `${r.startTime.slice(0, 5)} a ${r.endTime.slice(0, 5)}`;
    return `${day} · ${time} · ${r.space?.name ?? 'Solo recursos'}`;
  }

  // ---- Solo presentación ----

  readonly typeOptions = [
    { value: 1, label: 'Daño' },
    { value: 2, label: 'No disponible' },
    { value: 3, label: 'Mantenimiento' },
    { value: 4, label: 'Incidencia' },
    { value: 5, label: 'Otro' }
  ];

  // Un solo recurso: al pulsar el marcado se desmarca
  toggleResource(id: string): void {
    this.resourceId.set(this.resourceId() === id ? null : id);
  }

  save(): void {
    this.error.set(null);

    if (!this.description().trim()) {
      this.error.set('La descripción es obligatoria.');
      return;
    }

    if (!this.resourceId() && !this.spaceId()) {
      this.error.set('Debe seleccionar un recurso o un espacio.');
      return;
    }

    const request: CreateAlertRequest = {
      type: this.type(),
      description: this.description().trim(),
      resourceId: this.resourceId(),
      spaceId: this.spaceId()
    };

    this.loading.set(true);

    this.alertService.create(request).subscribe({
      next: () => {
        this.loading.set(false);
        this.router.navigate(['/alerts']);
      },
      error: (err) => {
        console.error('Error al crear alerta:', err);
        this.error.set('No se pudo crear la alerta.');
        this.loading.set(false);
      }
    });
  }

  cancel(): void {
    this.router.navigate(['/alerts']);
  }
}