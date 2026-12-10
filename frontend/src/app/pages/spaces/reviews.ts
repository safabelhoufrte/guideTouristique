import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  combineLatest,
  finalize,
  forkJoin,
  map,
  of,
  retry,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import { Avis, AvisMoyenne, extractAvisError, UserEligibility } from '../../models/avis';
import { Circuit, Guide } from '../../models/circuit';
import { AvisService } from '../../services/avis.service';
import { CircuitService } from '../../services/circuit.service';
import { GuideService } from '../../services/guide.service';
import { AuthService } from '../../auth/auth.service';
import { ReviewForm } from './review-form';

@Component({
  selector: 'app-reviews',
  imports: [DatePipe, DecimalPipe, RouterLink, ReviewForm],
  host: { class: 'workspace-ui' },
  styles: [
    `
      .reviews-public-grid {
        display: grid;
        grid-template-columns: 1.35fr 1fr;
        gap: 28px;
        align-items: start;
        margin-top: 20px;
      }
      @media (max-width: 900px) {
        .reviews-public-grid {
          grid-template-columns: 1fr;
        }
      }
      .review-card {
        padding: 24px;
      }
      .review-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 12px;
      }
      .review-author {
        font-size: 18px;
        font-weight: 700;
        color: var(--primary, #0e7490);
      }
      .review-date {
        font-size: 14px;
        color: var(--muted, #64748b);
      }
      .review-stars-group {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
        margin-bottom: 12px;
      }
      .stars-line {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        min-width: 0;
        max-width: 100%;
      }
      .stars-label {
        font-size: 14px;
        font-weight: 600;
        color: var(--primary, #0e7490);
        overflow-wrap: anywhere;
      }
      .stars {
        color: #f59e0b;
        font-size: 16px;
        letter-spacing: 1px;
        flex-shrink: 0;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
      .moyenne-card {
        margin-bottom: 24px;
        padding: 20px 24px;
      }
      .moyenne-card h3 {
        font-size: 18px;
        color: var(--primary, #0e7490);
        margin-bottom: 8px;
      }
      .moyenne-score {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }
      .score-val {
        font-size: 26px;
        font-weight: 700;
        color: var(--primary, #0e7490);
      }
      .count {
        color: var(--muted, #64748b);
        font-size: 14px;
      }
      .login-box {
        padding: 24px;
      }
      .login-box p {
        color: var(--muted, #64748b);
        line-height: 1.6;
        margin-top: 8px;
      }
      .reservation-panel {
        padding: 24px;
      }
      .reservation-panel p {
        color: var(--muted, #64748b);
        margin: 8px 0 16px;
      }
      .reservation-panel select,
      .reservation-panel input {
        width: 100%;
        min-height: 44px;
        padding: 11px 14px;
        border: 1px solid var(--panel-border, #d5e4e8);
        border-radius: 10px;
        font: inherit;
        color: #3a6ea5;
      }
      .manual-id-block {
        margin-top: 20px;
        padding-top: 18px;
        border-top: 1px solid var(--panel-border, #d5e4e8);
      }
      .manual-id-block label {
        margin-bottom: 8px;
      }
      .filter-card {
        margin-top: 20px;
        padding: 20px 24px;
      }
      .filter-grid {
        display: grid;
        grid-template-columns: 1fr 1fr auto;
        gap: 16px;
        align-items: end;
      }
      .filter-field {
        min-width: 0;
      }
      .filter-actions {
        display: flex;
        align-items: center;
        min-height: 44px;
      }
      .reset-filters-link {
        color: var(--primary, #0e7490);
        font-weight: 600;
        font-size: 14px;
        text-decoration: underline;
        white-space: nowrap;
      }
      .filter-note {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--muted, #64748b);
      }
      .results-count {
        margin: 0 0 16px;
        font-size: 14px;
        color: var(--muted, #64748b);
      }
      @media (max-width: 720px) {
        .filter-grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <div
      [class.workspace]="scope === 'public'"
      [style.padding-top.px]="scope === 'public' ? 32 : null"
    >
      <header class="section-header">
        <div>
          <h2>
            {{
              scope === 'admin'
                ? 'Modérer les avis'
                : scope === 'me'
                  ? 'Mes avis'
                  : 'Avis des voyageurs'
            }}
          </h2>
          <p>
            {{
              scope === 'admin'
                ? 'Publiez ou masquez les contributions.'
                : 'Des souvenirs et des retours sur les visites.'
            }}
          </p>
        </div>
        <button class="button secondary" type="button" (click)="refresh.next()">Actualiser</button>
      </header>

      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }

      @if (scope === 'public') {
        <section class="surface filter-card" aria-label="Filtrer les avis">
          <div class="filter-grid">
            <div class="filter-field">
              <label for="filter-circuit">Circuit</label>
              <select
                id="filter-circuit"
                [value]="selectedCircuitId()"
                (change)="onCircuitChange($event)"
              >
                <option value="">Tous les circuits</option>
                @for (c of circuitsState().items; track c.id) {
                  <option [value]="c.id" [selected]="c.id.toString() === selectedCircuitId()">
                    {{ c.titre }}
                  </option>
                }
              </select>
              @if (circuitsState().error) {
                <p class="filter-note" role="status">Liste des circuits indisponible.</p>
              }
            </div>

            <div class="filter-field">
              <label for="filter-guide">Guide</label>
              <select
                id="filter-guide"
                [value]="selectedGuideId()"
                (change)="onGuideChange($event)"
              >
                <option value="">Tous les guides</option>
                @for (g of guidesState().items; track g.id) {
                  <option [value]="g.id" [selected]="g.id.toString() === selectedGuideId()">
                    {{ guideLabel(g) }}
                  </option>
                }
              </select>
              @if (guidesState().error) {
                <p class="filter-note" role="status">Liste des guides indisponible.</p>
              }
            </div>

            <div class="filter-actions">
              <a class="reset-filters-link" routerLink="/avis">Réinitialiser les filtres</a>
            </div>
          </div>
        </section>

        <div class="reviews-public-grid">
          <!-- Colonne gauche : avis et moyenne -->
          <div class="reviews-col-left">
            @if (hasSingleFilter() && vm().moyenne; as m) {
              @if (m.nombreAvis > 0 && m.moyenne !== null) {
                <div class="moyenne-card surface">
                  <h3>Note globale</h3>
                  <div class="moyenne-score">
                    <span class="score-val">{{ m.moyenne | number: '1.1-1' }} / 5</span>
                    <span class="stars" [attr.aria-label]="m.moyenne + ' sur 5'">
                      <span aria-hidden="true">{{ getStars(m.moyenne) }}</span>
                    </span>
                    <span class="count">({{ m.nombreAvis }} avis)</span>
                  </div>
                </div>
              }
            }

            @if (!vm().loading && !vm().error) {
              <p class="results-count" aria-live="polite" role="status">
                {{ resultsAnnouncement() }}
              </p>
            }

            @if (vm().loading) {
              <p class="surface" role="status">Chargement des avis…</p>
            } @else if (vm().error) {
              <p class="error" role="alert">{{ vm().error }}</p>
            } @else if (!visibleRows().length) {
              <section class="surface empty">
                @if (hasAnyFilter()) {
                  <h3>Aucun avis pour cette sélection</h3>
                  <p>Essayez de modifier ou de réinitialiser les filtres.</p>
                  <button class="button secondary" type="button" (click)="resetFilters()">
                    Réinitialiser les filtres
                  </button>
                } @else {
                  <h3>Aucun avis pour le moment</h3>
                  <p>Soyez le premier à partager votre expérience !</p>
                }
              </section>
            } @else {
              <div class="stack">
                @for (a of visibleRows(); track a.id) {
                  <article class="surface review-card">
                    @if (editingReviewId() === a.id) {
                      <app-review-form
                        [editingAvis]="a"
                        [embedded]="true"
                        (reviewUpdated)="onReviewUpdated($event)"
                        (cancelled)="cancelEdit()"
                      ></app-review-form>
                    } @else {
                      <div class="review-header">
                        <strong class="review-author">{{ a.auteur }}</strong>
                        <span class="review-date">{{ a.dateCreation | date: 'dd/MM/yyyy' }}</span>
                      </div>
                      <div class="review-stars-group">
                        <div class="stars-line">
                          <span class="stars-label">Guide : {{ guideName(a.guideId) }}</span>
                          <span class="sr-only">Note du guide</span>
                          <span class="stars" [attr.aria-label]="a.noteGuide + ' sur 5'">
                            <span aria-hidden="true">{{ getStars(a.noteGuide) }}</span>
                          </span>
                        </div>
                        <div class="stars-line">
                          <span class="stars-label">Circuit : {{ circuitName(a.circuitId) }}</span>
                          <span class="sr-only">Note du circuit</span>
                          <span class="stars" [attr.aria-label]="a.noteCircuit + ' sur 5'">
                            <span aria-hidden="true">{{ getStars(a.noteCircuit) }}</span>
                          </span>
                        </div>
                      </div>
                      <p class="review-text">{{ a.commentaire }}</p>
                      @if (updatedReviewId() === a.id) {
                        <p class="success" role="status">Votre avis a été modifié.</p>
                      }
                      @if (canEdit(a)) {
                        <div class="actions">
                          <button class="button secondary" type="button" (click)="startEdit(a)">
                            Modifier
                          </button>
                        </div>
                      }
                    }
                  </article>
                }
              </div>
            }
          </div>

          <!-- Colonne droite : Donner mon avis -->
          <aside class="reviews-col-right">
            @if (!auth.has('USER')) {
              <div class="surface login-box">
                <h3 class="panel-heading">Donner mon avis</h3>
                <p>
                  Vous avez participé à l'une de nos visites ? Connectez-vous avec votre compte
                  voyageur pour publier votre avis.
                </p>
                <div style="margin-top: 18px;">
                  <button class="button primary" style="width: 100%;" (click)="login()">
                    Se connecter
                  </button>
                </div>
              </div>
            } @else {
              @if (loadingEligibility()) {
                <div class="surface login-box">
                  <h3 class="panel-heading">Donner mon avis</h3>
                  <p class="muted">Vérification de vos réservations…</p>
                </div>
              } @else if (!userEligibility()?.eligible) {
                <div class="surface login-box">
                  <h3 class="panel-heading">Donner mon avis</h3>
                  <p>Vous pouvez publier un avis après une réservation.</p>
                  <div style="margin-top: 18px;">
                    <a
                      class="button primary"
                      style="width: 100%; display: block; text-align: center; text-decoration: none;"
                      routerLink="/circuits"
                    >
                      Découvrir les circuits
                    </a>
                  </div>
                </div>
              } @else {
                <app-review-form
                  [eligibleReservations]="userEligibility()?.reservations || []"
                  [embedded]="true"
                  (reviewCreated)="onReviewCreated()"
                ></app-review-form>
              }
            }
          </aside>
        </div>
      } @else {
        <!-- Mode 'me' ou 'admin' -->
        @if (vm().loading) {
          <p class="surface" role="status">Chargement des avis…</p>
        } @else if (vm().error) {
          <p class="error" role="alert">{{ vm().error }}</p>
        } @else if (!visibleRows().length) {
          <section class="surface empty">
            <h3>Aucun avis pour le moment</h3>
            <p>Les avis sont possibles après une visite acceptée.</p>
            @if (scope === 'me') {
              <a class="button primary" routerLink="/espace-touriste">Voir mes réservations</a>
            }
          </section>
        } @else {
          <div class="stack">
            @for (a of visibleRows(); track a.id) {
              <article class="surface review-card">
                @if (editingReviewId() === a.id) {
                  <app-review-form
                    [editingAvis]="a"
                    [embedded]="true"
                    (reviewUpdated)="onReviewUpdated($event)"
                    (cancelled)="cancelEdit()"
                  ></app-review-form>
                } @else {
                  <div class="booking-heading">
                    <strong class="review-author">{{ a.auteur }}</strong>
                    <span class="badge">{{
                      a.publie ? 'Publié' : scope === 'me' ? 'En attente' : 'Masqué'
                    }}</span>
                  </div>
                  <div class="review-stars-group">
                    <div class="stars-line">
                      <span class="stars-label">Guide : {{ guideName(a.guideId) }}</span>
                      <span class="sr-only">Note du guide</span>
                      <span class="stars" [attr.aria-label]="a.noteGuide + ' sur 5'">
                        <span aria-hidden="true">{{ getStars(a.noteGuide) }}</span>
                      </span>
                    </div>
                    <div class="stars-line">
                      <span class="stars-label">Circuit : {{ circuitName(a.circuitId) }}</span>
                      <span class="sr-only">Note du circuit</span>
                      <span class="stars" [attr.aria-label]="a.noteCircuit + ' sur 5'">
                        <span aria-hidden="true">{{ getStars(a.noteCircuit) }}</span>
                      </span>
                    </div>
                  </div>
                  <p class="review-text">{{ a.commentaire }}</p>
                  <p class="muted">
                    {{ circuitName(a.circuitId) }} · {{ a.dateCreation | date: 'dd/MM/yyyy' }}
                  </p>
                  @if (updatedReviewId() === a.id) {
                    <p class="success" role="status">Votre avis a été modifié.</p>
                  }
                  @if (scope === 'me') {
                    <div class="actions">
                      <button class="button secondary" type="button" (click)="startEdit(a)">
                        Modifier
                      </button>
                    </div>
                  }
                  @if (scope === 'admin') {
                    <div class="actions">
                      <button class="button secondary" [disabled]="busy()" (click)="toggle(a)">
                        {{ a.publie ? 'Masquer cet avis' : 'Publier cet avis' }}
                      </button>
                    </div>
                  }
                }
              </article>
            }
          </div>
        }
      }
    </div>
  `,
})
export class Reviews {
  private readonly api = inject(AvisService);
  private readonly circuitService = inject(CircuitService);
  private readonly guideService = inject(GuideService);

  readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly scope = (this.route.snapshot.data['scope'] || 'public') as 'public' | 'me' | 'admin';

  readonly refresh = new Subject<void>();
  readonly error = signal('');
  readonly busy = signal(false);

  readonly userEligibility = signal<UserEligibility | null>(null);
  readonly loadingEligibility = signal(false);
  readonly myReviewIds = signal<Set<number>>(new Set());

  readonly selectedCircuitId = signal('');
  readonly selectedGuideId = signal('');

  readonly editingReviewId = signal<number | null>(null);
  readonly updatedReviewId = signal<number | null>(null);
  private readonly patchedReviews = signal<Map<number, Avis>>(new Map());

  readonly circuitsState = toSignal(
    this.refresh.pipe(
      startWith(undefined),
      switchMap(() =>
        this.circuitService.list().pipe(
          retry({ count: 1, delay: 500 }),
          map((items) => ({ items, error: false })),
          catchError(() => of({ items: [] as Circuit[], error: true })),
        ),
      ),
    ),
    { initialValue: { items: [] as Circuit[], error: false } },
  );

  readonly guidesState = toSignal(
    this.refresh.pipe(
      startWith(undefined),
      switchMap(() =>
        this.guideService.list().pipe(
          retry({ count: 1, delay: 500 }),
          map((items) => ({ items, error: false })),
          catchError(() => of({ items: [] as Guide[], error: true })),
        ),
      ),
    ),
    { initialValue: { items: [] as Guide[], error: false } },
  );

  private readonly circuitNameMap = computed(
    () => new Map(this.circuitsState().items.map((c) => [c.id, c.titre])),
  );

  private readonly guideNameMap = computed(
    () => new Map(this.guidesState().items.map((g) => [g.id, this.guideLabel(g)])),
  );

  readonly hasAnyFilter = computed(
    () => this.selectedCircuitId() !== '' || this.selectedGuideId() !== '',
  );
  readonly hasSingleFilter = computed(
    () => (this.selectedCircuitId() !== '') !== (this.selectedGuideId() !== ''),
  );

  readonly vm = toSignal(
    combineLatest([this.refresh.pipe(startWith(undefined)), this.route.queryParamMap]).pipe(
      tap(([_, qp]) => {
        const circuitId = this.parsePositiveId(qp.get('circuitId'));
        const guideId = this.parsePositiveId(qp.get('guideId'));
        this.selectedCircuitId.set(circuitId ? String(circuitId) : '');
        this.selectedGuideId.set(guideId ? String(guideId) : '');
        this.patchedReviews.set(new Map());
        this.editingReviewId.set(null);
      }),
      switchMap(([_, qp]) => {
        const circuitId = this.parsePositiveId(qp.get('circuitId'));
        const guideId = this.parsePositiveId(qp.get('guideId'));
        const filters = circuitId || guideId ? { circuitId, guideId } : undefined;
        const singleFilter = (circuitId !== undefined) !== (guideId !== undefined);

        const avis$ = this.api.getAvis(this.scope, filters);
        const moyenne$ =
          this.scope === 'public' && singleFilter
            ? this.api.getMoyenne({ circuitId, guideId }).pipe(catchError(() => of(null)))
            : of(null);

        return forkJoin({ rows: avis$, moyenne: moyenne$ }).pipe(
          tap(({ rows }) => {
            if (this.scope === 'me') {
              this.myReviewIds.set(new Set(rows.map((r) => r.id)));
            }
          }),
          map(({ rows, moyenne }) => ({ loading: false, rows, moyenne, error: '' })),
          catchError((e) =>
            of({
              loading: false,
              rows: [] as Avis[],
              moyenne: null as AvisMoyenne | null,
              error: extractAvisError(e),
            }),
          ),
          startWith({
            loading: true,
            rows: [] as Avis[],
            moyenne: null as AvisMoyenne | null,
            error: '',
          }),
        );
      }),
    ),
    {
      initialValue: {
        loading: true,
        rows: [] as Avis[],
        moyenne: null as AvisMoyenne | null,
        error: '',
      },
    },
  );

  readonly visibleRows = computed(() => {
    const patches = this.patchedReviews();
    return this.vm().rows.map((row) => patches.get(row.id) ?? row);
  });

  readonly resultsAnnouncement = computed(() => {
    const count = this.visibleRows().length;
    if (count === 0) return 'Aucun avis trouvé.';
    return count === 1 ? '1 avis affiché.' : `${count} avis affichés.`;
  });

  constructor() {
    const qpRes = this.route.snapshot.queryParamMap.get('reservationId');
    const num = qpRes ? Number(qpRes) : undefined;
    const resId = Number.isSafeInteger(num) && (num as number) > 0 ? num : undefined;
    if (this.scope === 'public' && this.auth.has('USER')) {
      this.checkUserEligibility(resId);
      this.loadMyReviewIds();
    }
  }

  private parsePositiveId(raw: string | null): number | undefined {
    if (!raw) return undefined;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n > 0 ? n : undefined;
  }

  guideLabel(g: Guide): string {
    const parts = [g.prenom, g.nom].filter((p): p is string => !!p && p.trim().length > 0);
    return parts.length ? parts.join(' ') : `Guide n° ${g.id}`;
  }

  circuitName(circuitId: number): string {
    return this.circuitNameMap().get(circuitId) ?? `Circuit n° ${circuitId}`;
  }

  guideName(guideId: number): string {
    return this.guideNameMap().get(guideId) ?? `Guide n° ${guideId}`;
  }

  onCircuitChange(event: Event) {
    const circuitId = (event.target as HTMLSelectElement).value;
    this.navigateWithFilters(circuitId, this.selectedGuideId());
  }

  onGuideChange(event: Event) {
    const guideId = (event.target as HTMLSelectElement).value;
    this.navigateWithFilters(this.selectedCircuitId(), guideId);
  }

  resetFilters() {
    this.navigateWithFilters('', '');
  }

  private navigateWithFilters(circuitId: string, guideId: string) {
    const c = this.parsePositiveId(circuitId);
    const g = this.parsePositiveId(guideId);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: {
        circuitId: c ?? null,
        guideId: g ?? null,
      },
      queryParamsHandling: 'merge',
    });
  }

  loadMyReviewIds() {
    this.api
      .getAvis('me')
      .pipe(catchError(() => of([] as Avis[])))
      .subscribe((list) => this.myReviewIds.set(new Set(list.map((a) => a.id))));
  }

  canEdit(a: Avis): boolean {
    return (this.scope === 'public' || this.scope === 'me') && this.myReviewIds().has(a.id);
  }

  startEdit(a: Avis) {
    this.updatedReviewId.set(null);
    this.editingReviewId.set(a.id);
  }

  cancelEdit() {
    this.editingReviewId.set(null);
  }

  onReviewUpdated(updated: Avis) {
    const next = new Map(this.patchedReviews());
    next.set(updated.id, updated);
    this.patchedReviews.set(next);
    this.editingReviewId.set(null);
    this.updatedReviewId.set(updated.id);
  }

  checkUserEligibility(reservationId?: number) {
    this.loadingEligibility.set(true);
    this.api
      .getUserEligibility(reservationId)
      .pipe(finalize(() => this.loadingEligibility.set(false)))
      .subscribe({
        next: (res) => this.userEligibility.set(res),
        error: () => this.userEligibility.set({ eligible: false, reservations: [] }),
      });
  }

  hasFilter(): boolean {
    const qp = this.route.snapshot.queryParamMap;
    return qp.has('circuitId') || qp.has('guideId');
  }

  getStars(note: number): string {
    const n = Math.max(0, Math.min(5, Math.round(note)));
    return '★'.repeat(n) + '☆'.repeat(5 - n);
  }

  login() {
    this.auth.login('/avis');
  }

  onReviewCreated() {
    this.refresh.next();
    if (this.scope === 'public' && this.auth.has('USER')) {
      this.checkUserEligibility();
      this.loadMyReviewIds();
    }
  }

  toggle(a: Avis) {
    if (this.busy()) return;
    this.busy.set(true);
    this.api
      .publishAvis(a.id, !a.publie)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => this.refresh.next(),
        error: (e) => this.error.set(extractAvisError(e)),
      });
  }
}
