import '@angular/compiler';
import { getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ReviewForm } from './review-form';

try {
  getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
} catch {
  // Already initialized
}

describe('Review eligibility and submission', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'avis/:id', component: ReviewForm }]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });
  afterEach(() => {
    // Circuit titles for the review cards (CircuitNames): answered empty, titles fall back to "Circuit n° X".
    http.match('/api/circuits').forEach((req) => req.flush([]));
    http.verify();
  });
  it('explains an ineligible booking without showing a submit form', async () => {
    await harness.navigateByUrl('/avis/25', ReviewForm);
    http
      .expectOne((r) => r.url === '/api/avis/eligibilite' && r.params.get('reservationId') === '25')
      .flush({ eligible: false, reservations: [] });
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain(
      'après la date d’une visite acceptée',
    );
    expect(harness.routeNativeElement?.querySelector('form')).toBeNull();
  });
  it('blocks duplicate submissions and sends no client-supplied author or guide', async () => {
    const component = await harness.navigateByUrl('/avis/25', ReviewForm);
    http
      .expectOne((r) => r.url === '/api/avis/eligibilite' && r.params.get('reservationId') === '25')
      .flush({ eligible: true, reservations: [{ reservationId: 25, circuitId: 10, guideId: 1 }] });
    component.form.patchValue({ commentaire: 'Une belle visite !' });
    component.save();
    component.save();
    const req = http.expectOne('/api/avis');
    expect(req.request.body).toEqual({
      reservationId: 25,
      noteGuide: 5,
      noteCircuit: 5,
      commentaire: 'Une belle visite !',
    });
    req.flush({ id: 1 });
    harness.detectChanges();
    expect(harness.routeNativeElement?.textContent).toContain('Merci pour votre avis');
  });
  it('shows a permission failure without fabricating reservation data', async () => {
    await harness.navigateByUrl('/avis/25', ReviewForm);
    http
      .expectOne((r) => r.url === '/api/avis/eligibilite' && r.params.get('reservationId') === '25')
      .flush({}, { status: 403, statusText: 'Forbidden' });
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('[role="alert"]')?.textContent).toContain(
      'permissions',
    );
    expect(harness.routeNativeElement?.querySelector('form')).toBeNull();
  });

  it('supports edit mode with read-only reservation, Enregistrer/Annuler, and PUT payload', async () => {
    const fixture = TestBed.createComponent(ReviewForm);
    const comp = fixture.componentInstance;
    const updatedSpy = vi.fn();
    const cancelledSpy = vi.fn();
    comp.reviewUpdated.subscribe(updatedSpy);
    comp.cancelled.subscribe(cancelledSpy);

    comp.embedded = true;
    comp.editingAvis = {
      id: 7,
      reservationId: 25,
      circuitId: 10,
      guideId: 3,
      auteur: 'Karim B.',
      noteGuide: 4,
      noteCircuit: 5,
      commentaire: 'Commentaire initial',
      dateCreation: '2026-11-09T14:30:00',
      publie: true,
    };
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('réservation n° 25');
    expect(el.querySelector('select#reservation-select')).toBeNull();

    const submitBtn = el.querySelector('button.btn-publish') as HTMLButtonElement;
    expect(submitBtn.textContent?.trim()).toBe('Enregistrer');

    comp.form.patchValue({ noteGuide: 3, noteCircuit: 4, commentaire: 'Commentaire modifié' });
    comp.save();

    const req = http.expectOne('/api/avis/7');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({
      noteGuide: 3,
      noteCircuit: 4,
      commentaire: 'Commentaire modifié',
    });

    const updated = {
      id: 7,
      reservationId: 25,
      circuitId: 10,
      guideId: 3,
      auteur: 'Karim B.',
      noteGuide: 3,
      noteCircuit: 4,
      commentaire: 'Commentaire modifié',
      dateCreation: '2026-11-09T14:30:00',
      publie: true,
    };
    req.flush(updated);
    fixture.detectChanges();

    expect(updatedSpy).toHaveBeenCalledWith(updated);

    const cancelBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Annuler'),
    ) as HTMLButtonElement;
    cancelBtn.click();
    expect(cancelledSpy).toHaveBeenCalled();
  });

  it('shows server error message on 403/400 during edit', () => {
    const fixture = TestBed.createComponent(ReviewForm);
    const comp = fixture.componentInstance;
    comp.embedded = true;
    comp.editingAvis = {
      id: 7,
      reservationId: 25,
      circuitId: 10,
      guideId: 3,
      auteur: 'Karim B.',
      noteGuide: 4,
      noteCircuit: 5,
      commentaire: 'Commentaire initial',
      dateCreation: '2026-11-09T14:30:00',
      publie: true,
    };
    fixture.detectChanges();

    comp.save();
    http
      .expectOne('/api/avis/7')
      .flush({ message: 'Cet avis ne vous appartient pas.' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(
      'Cet avis ne vous appartient pas.',
    );
  });
});
