import { Component, computed, input, linkedSignal, output, Signal } from '@angular/core';

export const TABLE_PAGE_SIZE = 8;

/** Paginado en pantalla para una lista ya filtrada. Vuelve a la página 1 si cambia la cantidad de filas. */
export function createPager<T>(rows: Signal<T[]>, size = TABLE_PAGE_SIZE) {
  const requested = linkedSignal({ source: () => rows().length, computation: () => 1 });
  const totalPages = computed(() => Math.max(1, Math.ceil(rows().length / size)));
  const page = computed(() => Math.min(requested(), totalPages()));
  const firstIndex = computed(() => (page() - 1) * size);

  return {
    size,
    page,
    firstIndex,
    total: computed(() => rows().length),
    items: computed(() => rows().slice(firstIndex(), firstIndex() + size)),
    go: (p: number) => requested.set(Math.min(Math.max(1, p), totalPages())),
    /** Abre la página donde está la fila buscada. */
    reveal: (match: (row: T) => boolean) => {
      const i = rows().findIndex(match);
      if (i >= 0) requested.set(Math.floor(i / size) + 1);
    },
  };
}

@Component({
  selector: 'app-table-pager',
  standalone: true,
  template: `
    @if (always() || pages().length > 1) {
    <div class="pager-bar">
      <span>Mostrando {{ from() }}–{{ to() }} de {{ total() }}</span>
      <div class="controls">
        <button type="button" aria-label="Anterior" [disabled]="page() === 1" (click)="pageChange.emit(page() - 1)">
          <i class="bi bi-chevron-left" aria-hidden="true"></i>
        </button>
        @for (p of pages(); track p) {
        <button type="button" [class.is-current]="p === page()" [attr.aria-current]="p === page() ? 'page' : null"
          (click)="pageChange.emit(p)">{{ p }}</button>
        }
        <button type="button" aria-label="Siguiente" [disabled]="page() === pages().length"
          (click)="pageChange.emit(page() + 1)">
          <i class="bi bi-chevron-right" aria-hidden="true"></i>
        </button>
      </div>
    </div>
    }
  `,
  styles: `
    .pager-bar {
      display: flex; align-items: center; justify-content: space-between;
      flex-wrap: wrap; gap: 12px; margin-top: 16px; padding: 0 4px;
      font-size: 13.5px; color: #6c7690;
    }
    .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
    button {
      min-width: 36px; height: 36px; padding: 0 10px;
      border: 1px solid #d5e3ee; border-radius: 9px;
      background: #fff; color: #06304f; font-weight: 700; cursor: pointer;
    }
    button:hover:not(:disabled) { background: #e6f1f8; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    button.is-current { background: #0b5a8f; border-color: #0b5a8f; color: #fff; }
    :host:not(:empty) { display: block; }
    .pager-bar { padding-bottom: 8px; }
  `,
})
export class TablePager {
  /** Muestra la barra aunque todo quepa en una página. */
  readonly always = input(false);
  readonly page = input.required<number>();
  readonly total = input.required<number>();
  readonly size = input(TABLE_PAGE_SIZE);
  readonly pageChange = output<number>();

  readonly pages = computed(() =>
    Array.from({ length: Math.max(1, Math.ceil(this.total() / this.size())) }, (_, i) => i + 1));
  readonly from = computed(() => (this.total() === 0 ? 0 : (this.page() - 1) * this.size() + 1));
  readonly to = computed(() => Math.min(this.page() * this.size(), this.total()));
}
