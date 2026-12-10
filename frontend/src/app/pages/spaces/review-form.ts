import { Component, EventEmitter, inject, Input, Output, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { Avis, Eligibility, EligibleReservation, extractAvisError } from '../../models/avis';
import { AvisService } from '../../services/avis.service';
import { CircuitNames } from '../../services/circuit-names';

@Component({
  selector: 'app-review-form',
  imports: [RouterLink, ReactiveFormsModule],
  host: { class: 'workspace-ui' },
  styles: [
    `
      .btn-publish {
        display: inline-flex;
        justify-content: center;
        align-items: center;
        min-height: 44px;
        padding: 14px 28px;
        border: 1px solid transparent;
        border-radius: 10px;
        font: inherit;
        font-size: 16px;
        font-weight: 600;
        color: #ffffff;
        background: #ea580c;
        cursor: pointer;
        transition: background-color 0.18s;
        text-decoration: none;
      }
      .btn-publish:hover:not(:disabled) {
        background: #c2410c;
      }
      .btn-publish:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .sub-heading {
        margin: 0 0 16px;
        font-size: 18px;
        color: var(--primary, #0e7490);
        font-weight: 600;
      }
    `,
  ],
  template: `
    @if (!embedded) {
      <header class="section-header">
        <div>
          <h2>{{ editing() ? 'Modifier votre avis' : 'Racontez votre visite' }}</h2>
          <p>
            {{
              editing()
                ? 'Mettez à jour vos notes et votre commentaire.'
                : 'Votre avis aide les prochains voyageurs à choisir.'
            }}
          </p>
        </div>
      </header>
    } @else if (!editing()) {
      <h3 class="panel-heading">Donner mon avis</h3>
    }
    @if (!editing() && loading()) {
      <p class="surface" role="status">Vérification de votre réservation…</p>
    }
    @if (error()) {
      <p class="error" role="alert">{{ error() }}</p>
    }
    @if (!editing() && success()) {
      <section class="surface empty">
        <h3>Merci pour votre avis !</h3>
        <p>Votre contribution a bien été enregistrée.</p>
        @if (!embedded) {
          <a class="button primary" routerLink="/espace-touriste/avis">Voir mes avis</a>
        }
      </section>
    } @else if (!editing() && eligibility() && !eligibility()!.eligible) {
      <p class="notice">{{ eligibility()!.raison }}</p>
      @if (!embedded) {
        <a class="button secondary" routerLink="/espace-touriste">Retour aux réservations</a>
      }
    } @else if (editing() || eligibility()?.eligible) {
      <form class="surface" [formGroup]="form" (ngSubmit)="save()">
        @if (editing(); as editAvis) {
          <h4 class="sub-heading">
            {{ circuits.name(editAvis.circuitId) }} · réservation n° {{ editAvis.reservationId }}
          </h4>
        } @else if (eligibleReservationsList().length > 1) {
          <div style="margin-bottom: 16px;">
            <label for="reservation-select">Choisir une réservation</label>
            <select id="reservation-select" (change)="onSelectReservation($event)">
              @for (r of eligibleReservationsList(); track r.reservationId) {
                <option [value]="r.reservationId" [selected]="r.reservationId === currentId()">
                  {{ circuits.name(r.circuitId) }} · réservation n° {{ r.reservationId }}
                </option>
              }
            </select>
          </div>
        } @else if (eligibility(); as e) {
          <h4 class="sub-heading">
            {{ circuits.name(e.circuitId) }} · réservation n° {{ e.reservationId }}
          </h4>
        }
        <div class="form-grid" style="margin-top:22px">
          <div>
            <label [for]="fieldId('note-guide')">Votre guide</label>
            <select
              [id]="fieldId('note-guide')"
              formControlName="noteGuide"
              aria-label="Note du guide"
            >
              @for (n of notes; track n) {
                <option [ngValue]="n">{{ n }} ★ / 5</option>
              }
            </select>
          </div>
          <div>
            <label [for]="fieldId('note-circuit')">Votre circuit</label>
            <select
              [id]="fieldId('note-circuit')"
              formControlName="noteCircuit"
              aria-label="Note du circuit"
            >
              @for (n of notes; track n) {
                <option [ngValue]="n">{{ n }} ★ / 5</option>
              }
            </select>
          </div>
          <div class="full">
            <label [for]="fieldId('review-comment')">Votre commentaire</label>
            <textarea
              [id]="fieldId('review-comment')"
              formControlName="commentaire"
              maxlength="2000"
              placeholder="Qu’avez-vous aimé pendant cette visite ?"
            ></textarea>
          </div>
        </div>
        @if (submitted() && form.invalid) {
          <p class="form-errors" role="alert">
            Ajoutez un commentaire et deux notes entre 1 et 5.
          </p>
        }
        <div class="actions">
          <button class="btn-publish" type="submit" [disabled]="saving()">
            @if (editing()) {
              {{ saving() ? 'Enregistrement…' : 'Enregistrer' }}
            } @else {
              {{ saving() ? 'Publication…' : 'Publier' }}
            }
          </button>
          @if (editing()) {
            <button
              class="button secondary"
              type="button"
              [disabled]="saving()"
              (click)="cancel()"
            >
              Annuler
            </button>
          } @else if (!embedded) {
            <a class="button secondary" routerLink="/espace-touriste">Retour</a>
          }
        </div>
      </form>
    }
  `,
})
export class ReviewForm {
  private readonly api = inject(AvisService);
  readonly circuits = inject(CircuitNames);
  private readonly route = inject(ActivatedRoute);

  @Input() set reservationId(val: number | null | undefined) {
    if (val !== undefined && val !== null) {
      const num = Number(val);
      this.currentId.set(num);
      this.loadEligibility(num);
    }
  }

  @Input() set eligibleReservations(list: EligibleReservation[] | null | undefined) {
    if (list && list.length > 0) {
      this.eligibleReservationsList.set(list);
      const first = list[0];
      this.currentId.set(first.reservationId);
      this.eligibility.set({
        reservationId: first.reservationId,
        circuitId: first.circuitId,
        guideId: first.guideId,
        eligible: true,
        raison: '',
      });
    }
  }

  @Input() set editingAvis(avis: Avis | null | undefined) {
    this.editing.set(avis ?? null);
    this.error.set('');
    this.success.set(false);
    this.submitted.set(false);
    this.saving.set(false);
    if (avis) {
      this.form.patchValue({
        noteGuide: avis.noteGuide,
        noteCircuit: avis.noteCircuit,
        commentaire: avis.commentaire,
      });
    }
  }

  @Input() embedded = false;
  @Output() readonly reviewCreated = new EventEmitter<Avis>();
  @Output() readonly reviewUpdated = new EventEmitter<Avis>();
  @Output() readonly cancelled = new EventEmitter<void>();

  readonly editing = signal<Avis | null>(null);
  readonly eligibleReservationsList = signal<EligibleReservation[]>([]);
  readonly currentId = signal<number | null>(null);
  readonly notes = [5, 4, 3, 2, 1];
  readonly eligibility = signal<Eligibility | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly success = signal(false);
  readonly submitted = signal(false);

  readonly form = inject(FormBuilder).nonNullable.group({
    noteGuide: [5, [Validators.min(1), Validators.max(5)]],
    noteCircuit: [5, [Validators.min(1), Validators.max(5)]],
    commentaire: ['', [Validators.required, Validators.maxLength(2000)]],
  });

  constructor() {
    const rawId = this.route.snapshot.paramMap.get('id');
    if (rawId !== null) {
      const routeId = Number(rawId);
      if (!Number.isSafeInteger(routeId) || routeId < 1) {
        this.error.set('Réservation invalide.');
        return;
      }
      this.currentId.set(routeId);
      this.loadEligibility(routeId);
    }
  }

  onSelectReservation(event: Event) {
    const val = Number((event.target as HTMLSelectElement).value);
    if (Number.isSafeInteger(val) && val > 0) {
      this.currentId.set(val);
      const found = this.eligibleReservationsList().find((r) => r.reservationId === val);
      if (found) {
        this.eligibility.set({
          reservationId: found.reservationId,
          circuitId: found.circuitId,
          guideId: found.guideId,
          eligible: true,
          raison: '',
        });
      }
    }
  }

  loadEligibility(id: number) {
    if (!Number.isSafeInteger(id) || id < 1) {
      this.error.set('Réservation invalide.');
      return;
    }
    this.loading.set(true);
    this.error.set('');
    this.api
      .checkEligibility(id)
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (e) => this.eligibility.set(e),
        error: (e) => this.error.set(extractAvisError(e)),
      });
  }

  fieldId(base: string): string {
    const edit = this.editing();
    return edit ? `${base}-edit-${edit.id}` : base;
  }

  cancel() {
    this.error.set('');
    this.submitted.set(false);
    this.cancelled.emit();
  }

  save() {
    this.submitted.set(true);
    const editAvis = this.editing();
    if (editAvis) {
      if (this.form.invalid || this.saving()) {
        return;
      }
      const { noteGuide, noteCircuit, commentaire } = this.form.getRawValue();
      this.saving.set(true);
      this.error.set('');
      this.api
        .updateAvis(editAvis.id, { noteGuide, noteCircuit, commentaire })
        .pipe(finalize(() => this.saving.set(false)))
        .subscribe({
          next: (updated) => this.reviewUpdated.emit(updated),
          error: (e) => this.error.set(extractAvisError(e)),
        });
      return;
    }
    const resId = this.currentId();
    if (this.form.invalid || this.saving() || !this.eligibility()?.eligible || !resId) {
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.api
      .createAvis({ ...this.form.getRawValue(), reservationId: resId })
      .pipe(finalize(() => this.saving.set(false)))
      .subscribe({
        next: (created) => {
          this.success.set(true);
          this.reviewCreated.emit(created);
        },
        error: (e) => this.error.set(extractAvisError(e)),
      });
  }
}
