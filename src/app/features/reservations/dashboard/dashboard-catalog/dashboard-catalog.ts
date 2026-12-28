import { Component, ElementRef, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ResourceService } from '../../../resources/services/resource.service';
import { SpaceService } from '../../../spaces/services/space.service';
import { SPACE_TYPE_LABELS, SpaceType } from '../../models/reservation.interface';

interface CatalogCard {
  id: string;
  kind: 'space' | 'resource';
  name: string;
  tag: string;
  detail: string;
  icon: string;
}

const SPACE_ICONS: Record<number, string> = {
  1: 'bi-easel', 2: 'bi-pc-display', 3: 'bi-mic', 4: 'bi-cup-hot', 5: 'bi-building',
};

@Component({
  selector: 'app-dashboard-catalog',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './dashboard-catalog.html',
  styleUrl: './dashboard-catalog.scss',
})
export class DashboardCatalogComponent implements OnInit {
  private readonly spaceService = inject(SpaceService);
  private readonly resourceService = inject(ResourceService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);

  readonly spaces = signal<CatalogCard[]>([]);
  readonly resources = signal<CatalogCard[]>([]);

  readonly rows = [
    { id: 'spaces', title: 'Espacios disponibles', link: '/reservations/new', items: this.spaces },
    { id: 'resources', title: 'Recursos disponibles', link: '/reservations/new-resources', items: this.resources },
  ];

  ngOnInit(): void {
    // Si un catálogo falla, su carrusel simplemente no se muestra.
    this.spaceService.getAll().subscribe((rows) =>
      this.spaces.set(rows.filter((s) => s.isActive).map((s) => ({
        id: s.id,
        kind: 'space',
        name: s.name,
        tag: SPACE_TYPE_LABELS[s.type as SpaceType] ?? 'Espacio',
        detail: `${s.location} · ${s.capacity} personas`,
        icon: SPACE_ICONS[s.type] ?? 'bi-building',
      }))));
    this.resourceService.getAll().subscribe((rows) =>
      this.resources.set(rows.filter((r) => r.status).map((r) => ({
        id: r.id,
        kind: 'resource',
        name: r.name,
        tag: `${r.availableQuantity} en inventario`,
        detail: r.description ?? 'Recurso institucional',
        icon: 'bi-box-seam',
      }))));
  }

  scroll(rowId: string, direction: -1 | 1): void {
    const track = this.host.nativeElement.querySelector<HTMLElement>(`[data-row="${rowId}"]`);
    track?.scrollBy({ left: direction * track.clientWidth * 0.8, behavior: 'smooth' });
  }
}
