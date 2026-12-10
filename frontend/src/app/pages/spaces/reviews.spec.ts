import '@angular/compiler';
import { getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { provideHttpClient } from '@angular/common/http';

try {
  getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
} catch {
  // Already initialized
}
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Reviews } from './reviews';
import { AuthService } from '../../auth/auth.service';
import { signal } from '@angular/core';

describe('Reviews component', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let authServiceMock: {
    has: ReturnType<typeof vi.fn>;
    login: ReturnType<typeof vi.fn>;
    authenticated: ReturnType<typeof signal>;
  };

  const sampleReview = {
    id: 1,
    reservationId: 10,
    circuitId: 2,
    guideId: 3,
    auteur: 'Karim B.',
    noteGuide: 5,
    noteCircuit: 4,
    commentaire: 'Magnifique expérience au coucher du soleil.',
    dateCreation: '2026-11-09T14:30:00',
    publie: true,
  };

  beforeEach(async () => {
    authServiceMock = {
      has: vi.fn((role: string) => role === 'USER'),
      login: vi.fn(),
      authenticated: signal(true),
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'avis', component: Reviews, data: { scope: 'public' } },
          { path: 'espace-touriste/avis', component: Reviews, data: { scope: 'me' } },
          { path: 'administration/avis', component: Reviews, data: { scope: 'admin' } },
        ]),
        { provide: AuthService, useValue: authServiceMock },
      ],
    });

    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    // Circuit titles and guides for the review cards & dropdowns: answered empty if not explicitly flushed.
    http.match('/api/circuits').forEach((req) => {
      if (!req.cancelled) req.flush([]);
    });
    http.match('/api/guides').forEach((req) => {
      if (!req.cancelled) req.flush([]);
    });
    http.match('/api/avis/me').forEach((req) => {
      if (!req.cancelled) req.flush([]);
    });
    http.verify();
  });

  it('renders public reviews list and stars with aria-label', async () => {
    await harness.navigateByUrl('/avis', Reviews);
    const req = http.expectOne('/api/avis');
    expect(req.request.method).toBe('GET');
    req.flush([sampleReview]);

    const eligReq = http.expectOne((r) => r.url === '/api/avis/eligibilite');
    eligReq.flush({ eligible: false, reservations: [] });
    harness.detectChanges();

    const author = harness.routeNativeElement?.querySelector('.review-author');
    expect(author?.textContent).toContain('Karim B.');

    const stars = harness.routeNativeElement?.querySelectorAll('.stars');
    expect(stars?.length).toBeGreaterThan(0);
    expect(stars?.[0].getAttribute('aria-label')).toBe('5 sur 5');
    expect(stars?.[1].getAttribute('aria-label')).toBe('4 sur 5');

    const comment = harness.routeNativeElement?.querySelector('.review-text');
    expect(comment?.textContent).toContain('Magnifique expérience au coucher du soleil.');

    const date = harness.routeNativeElement?.querySelector('.review-date');
    expect(date?.textContent).toContain('09/11/2026');
  });

  it('fetches and displays moyenne when circuitId filter is present', async () => {
    await harness.navigateByUrl('/avis?circuitId=2', Reviews);
    const req = http.expectOne('/api/avis?circuitId=2');
    req.flush([sampleReview]);

    const moyReq = http.expectOne('/api/avis/moyenne?circuitId=2');
    moyReq.flush({ cibleType: 'CIRCUIT', cibleId: 2, moyenne: 4.5, nombreAvis: 8 });

    const eligReq = http.expectOne((r) => r.url === '/api/avis/eligibilite');
    eligReq.flush({ eligible: false, reservations: [] });

    harness.detectChanges();

    const moyCard = harness.routeNativeElement?.querySelector('.moyenne-card');
    expect(moyCard?.textContent).toContain('4.5 / 5');
    expect(moyCard?.textContent).toContain('(8 avis)');
  });

  it('shows login button on public page when visitor is not logged in', async () => {
    authServiceMock.has.mockReturnValue(false);
    await harness.navigateByUrl('/avis', Reviews);
    http.expectOne('/api/avis').flush([]);
    harness.detectChanges();

    const loginBtn = harness.routeNativeElement?.querySelector('.login-box button');
    expect(loginBtn?.textContent).toContain('Se connecter');

    (loginBtn as HTMLButtonElement).click();
    expect(authServiceMock.login).toHaveBeenCalledWith('/avis');
  });

  it('allows admin moderation toggle via PATCH /api/avis/:id/publication', async () => {
    const comp = await harness.navigateByUrl('/administration/avis', Reviews);
    http.expectOne('/api/circuits').flush([]);
    http.expectOne('/api/guides').flush([]);
    http.expectOne('/api/avis/admin').flush([sampleReview]);
    harness.detectChanges();

    comp.toggle(sampleReview);
    const patchReq = http.expectOne('/api/avis/1/publication');
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ publie: false });
    patchReq.flush({ ...sampleReview, publie: false });

    // Triggers refresh
    http.expectOne('/api/avis/admin').flush([{ ...sampleReview, publie: false }]);
  });

  it('populates circuit and guide filters, syncs URL, and combines filters', async () => {
    await harness.navigateByUrl('/avis', Reviews);
    http.match('/api/circuits').forEach((r) =>
      r.flush([
        { id: 2, titre: 'Atlas & Vallées', description: null, ville: 'Marrakech', dureeHeures: 8, prix: 500, guideId: 3 },
      ]),
    );
    http.match('/api/guides').forEach((r) =>
      r.flush([{ id: 3, nom: 'El Fassi', prenom: 'Amine', disponible: true }]),
    );
    http.expectOne('/api/avis').flush([sampleReview]);
    http.expectOne((r) => r.url === '/api/avis/eligibilite').flush({ eligible: false, reservations: [] });
    http.expectOne('/api/avis/me').flush([]);
    harness.detectChanges();

    const circuitSelect = harness.routeNativeElement?.querySelector('#filter-circuit') as HTMLSelectElement;
    const guideSelect = harness.routeNativeElement?.querySelector('#filter-guide') as HTMLSelectElement;
    expect(circuitSelect.textContent).toContain('Tous les circuits');
    expect(circuitSelect.textContent).toContain('Atlas & Vallées');
    expect(guideSelect.textContent).toContain('Tous les guides');
    expect(guideSelect.textContent).toContain('Amine El Fassi');

    // Select circuit 2 -> URL ?circuitId=2 + GET /api/avis?circuitId=2 + GET /api/avis/moyenne?circuitId=2
    circuitSelect.value = '2';
    circuitSelect.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));

    http.expectOne('/api/avis?circuitId=2').flush([sampleReview]);
    http
      .expectOne('/api/avis/moyenne?circuitId=2')
      .flush({ cibleType: 'CIRCUIT', cibleId: 2, moyenne: 4.5, nombreAvis: 1 });
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('.moyenne-card')).not.toBeNull();

    // Combine with guide 3 -> URL ?circuitId=2&guideId=3 + NO moyenne call/card
    guideSelect.value = '3';
    guideSelect.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));

    http.expectOne('/api/avis?circuitId=2&guideId=3').flush([]);
    http.expectNone((r) => r.url.startsWith('/api/avis/moyenne'));
    harness.detectChanges();

    expect(harness.routeNativeElement?.querySelector('.moyenne-card')).toBeNull();
    expect(harness.routeNativeElement?.textContent).toContain('Aucun avis pour cette sélection');
    expect(harness.routeNativeElement?.querySelector('[aria-live="polite"]')?.textContent).toContain(
      'Aucun avis trouvé',
    );

    // Click Réinitialiser les filtres button -> clears URL and reloads all
    const resetBtn = Array.from(harness.routeNativeElement?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.includes('Réinitialiser les filtres'),
    ) as HTMLButtonElement;
    resetBtn.click();
    await new Promise((r) => setTimeout(r, 0));

    http.expectOne('/api/avis').flush([sampleReview]);
    harness.detectChanges();
    expect(harness.routeNativeElement?.querySelector('[aria-live="polite"]')?.textContent).toContain(
      '1 avis affiché',
    );
  });

  it('hides moyenne card when nombreAvis is 0 even if backend returns 0.0', async () => {
    await harness.navigateByUrl('/avis?guideId=3', Reviews);
    http.expectOne('/api/avis?guideId=3').flush([]);
    http
      .expectOne('/api/avis/moyenne?guideId=3')
      .flush({ cibleType: 'GUIDE', cibleId: 3, moyenne: 0.0, nombreAvis: 0 });
    http.expectOne((r) => r.url === '/api/avis/eligibilite').flush({ eligible: false, reservations: [] });
    http.expectOne('/api/avis/me').flush([]);
    harness.detectChanges();

    expect(harness.routeNativeElement?.querySelector('.moyenne-card')).toBeNull();
  });

  it('keeps filter dropdowns usable when circuits or guides API fails', async () => {
    vi.useFakeTimers();
    try {
      await harness.navigateByUrl('/avis', Reviews);
      http.expectOne('/api/circuits').flush({}, { status: 500, statusText: 'Error' });
      http.expectOne('/api/guides').flush({}, { status: 500, statusText: 'Error' });
      http.expectOne('/api/avis').flush([sampleReview]);
      http.expectOne((r) => r.url === '/api/avis/eligibilite').flush({ eligible: false, reservations: [] });
      http.expectOne('/api/avis/me').flush([]);

      await vi.advanceTimersByTimeAsync(500);
      http.expectOne('/api/circuits').flush({}, { status: 500, statusText: 'Error' });
      http.expectOne('/api/guides').flush({}, { status: 500, statusText: 'Error' });
      harness.detectChanges();

      expect(harness.routeNativeElement?.querySelector('#filter-circuit')).not.toBeNull();
      expect(harness.routeNativeElement?.querySelector('#filter-guide')).not.toBeNull();
      expect(harness.routeNativeElement?.textContent).toContain('Liste des circuits indisponible.');
      expect(harness.routeNativeElement?.textContent).toContain('Liste des guides indisponible.');
      expect(harness.routeNativeElement?.textContent).toContain('Circuit n° 2');
      expect(harness.routeNativeElement?.textContent).toContain('Guide n° 3');
      expect(harness.routeNativeElement?.textContent).toContain('Magnifique expérience');
    } finally {
      vi.useRealTimers();
    }
  });

  it('displays guide and circuit names on cards using one shared call per list without refetching on filter', async () => {
    await harness.navigateByUrl('/avis', Reviews);
    http.expectOne('/api/circuits').flush([
      { id: 2, titre: 'Atlas & Vallées', description: null, ville: 'Marrakech', dureeHeures: 8, prix: 500, guideId: 3 },
    ]);
    http.expectOne('/api/guides').flush([{ id: 3, nom: 'El Fassi', prenom: 'Amine', disponible: true }]);
    http.expectOne('/api/avis').flush([sampleReview]);
    http.expectOne((r) => r.url === '/api/avis/eligibilite').flush({ eligible: false, reservations: [] });
    http.expectOne('/api/avis/me').flush([]);
    harness.detectChanges();

    const text = harness.routeNativeElement?.textContent ?? '';
    expect(text).toContain('Guide : Amine El Fassi');
    expect(text).toContain('Circuit : Atlas & Vallées');
    expect(text).toContain('Note du guide');
    expect(text).toContain('Note du circuit');

    const circuitSelect = harness.routeNativeElement?.querySelector('#filter-circuit') as HTMLSelectElement;
    circuitSelect.value = '2';
    circuitSelect.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));

    http.expectOne('/api/avis?circuitId=2').flush([sampleReview]);
    http
      .expectOne('/api/avis/moyenne?circuitId=2')
      .flush({ cibleType: 'CIRCUIT', cibleId: 2, moyenne: 4.5, nombreAvis: 1 });
    http.expectNone('/api/circuits');
    http.expectNone('/api/guides');
  });

  it('displays guide and circuit names with publication status in Mes avis and Admin', async () => {
    await harness.navigateByUrl('/espace-touriste/avis', Reviews);
    http.expectOne('/api/circuits').flush([
      { id: 2, titre: 'Désert de Merzouga', description: null, ville: 'Merzouga', dureeHeures: 12, prix: 800, guideId: 3 },
    ]);
    http.expectOne('/api/guides').flush([{ id: 3, nom: 'Benali', prenom: 'Youssef', disponible: true }]);
    http.expectOne('/api/avis/me').flush([{ ...sampleReview, publie: false }]);
    harness.detectChanges();

    const text = harness.routeNativeElement?.textContent ?? '';
    expect(text).toContain('En attente');
    expect(text).toContain('Guide : Youssef Benali');
    expect(text).toContain('Circuit : Désert de Merzouga');
    expect(text).not.toContain('Circuit n° 2');
  });

  it('isolates failure of one list without blocking the other list or reviews', async () => {
    vi.useFakeTimers();
    try {
      await harness.navigateByUrl('/avis', Reviews);
      http.expectOne('/api/circuits').flush([
        { id: 2, titre: 'Atlas & Vallées', description: null, ville: 'Marrakech', dureeHeures: 8, prix: 500, guideId: 3 },
      ]);
      http.expectOne('/api/guides').flush({}, { status: 500, statusText: 'Error' });
      http.expectOne('/api/avis').flush([sampleReview]);
      http.expectOne((r) => r.url === '/api/avis/eligibilite').flush({ eligible: false, reservations: [] });
      http.expectOne('/api/avis/me').flush([]);

      await vi.advanceTimersByTimeAsync(500);
      http.expectOne('/api/guides').flush({}, { status: 500, statusText: 'Error' });
      harness.detectChanges();

      const text = harness.routeNativeElement?.textContent ?? '';
      expect(text).toContain('Circuit : Atlas & Vallées');
      expect(text).toContain('Guide : Guide n° 3');
      expect(text).not.toContain('Liste des circuits indisponible.');
      expect(text).toContain('Liste des guides indisponible.');
      expect(text).toContain('Magnifique expérience');
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries once after 500ms and succeeds without looping, and reloads lists on Actualiser', async () => {
    vi.useFakeTimers();
    try {
      await harness.navigateByUrl('/avis', Reviews);
      http.expectOne('/api/circuits').flush([]);
      http.expectOne('/api/guides').flush({}, { status: 500, statusText: 'Error' });
      http.expectOne('/api/avis').flush([sampleReview]);
      http.expectOne((r) => r.url === '/api/avis/eligibilite').flush({ eligible: false, reservations: [] });
      http.expectOne('/api/avis/me').flush([]);

      await vi.advanceTimersByTimeAsync(500);
      http.expectOne('/api/guides').flush([{ id: 3, nom: 'El Fassi', prenom: 'Amine', disponible: true }]);
      harness.detectChanges();

      expect(harness.routeNativeElement?.textContent).toContain('Guide : Amine El Fassi');
      expect(harness.routeNativeElement?.textContent).not.toContain('Liste des guides indisponible.');
      http.expectNone('/api/guides');

      // Click Actualiser -> reloads avis, circuits, and guides
      const refreshBtn = Array.from(harness.routeNativeElement?.querySelectorAll('button') ?? []).find(
        (b) => b.textContent?.trim() === 'Actualiser',
      ) as HTMLButtonElement;
      refreshBtn.click();

      http.expectOne('/api/avis').flush([sampleReview]);
      http.expectOne('/api/circuits').flush([
        { id: 2, titre: 'Médina de Fès', description: null, ville: 'Fès', dureeHeures: 4, prix: 250, guideId: 3 },
      ]);
      http.expectOne('/api/guides').flush([{ id: 3, nom: 'El Fassi', prenom: 'Amine', disponible: true }]);
      harness.detectChanges();

      expect(harness.routeNativeElement?.textContent).toContain('Circuit : Médina de Fès');
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows Modifier only for reviews returned by GET /api/avis/me (by id, never by author name) and updates in place', async () => {
    const otherSameName = {
      ...sampleReview,
      id: 2,
      commentaire: 'Avis homonyme non modifiable',
    };
    await harness.navigateByUrl('/avis', Reviews);
    http.expectOne('/api/avis').flush([sampleReview, otherSameName]);
    http.expectOne((r) => r.url === '/api/avis/eligibilite').flush({ eligible: false, reservations: [] });
    http.expectOne('/api/avis/me').flush([sampleReview]);
    harness.detectChanges();

    const editButtons = Array.from(harness.routeNativeElement?.querySelectorAll('button') ?? []).filter(
      (b) => b.textContent?.trim() === 'Modifier',
    );
    expect(editButtons.length).toBe(1);

    (editButtons[0] as HTMLButtonElement).click();
    harness.detectChanges();

    const textarea = harness.routeNativeElement?.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'Expérience encore meilleure !';
    textarea.dispatchEvent(new Event('input'));
    harness.detectChanges();

    const saveBtn = harness.routeNativeElement?.querySelector('button.btn-publish') as HTMLButtonElement;
    expect(saveBtn.textContent?.trim()).toBe('Enregistrer');
    saveBtn.click();

    const putReq = http.expectOne('/api/avis/1');
    expect(putReq.request.method).toBe('PUT');
    expect(putReq.request.body).toEqual({
      noteGuide: 5,
      noteCircuit: 4,
      commentaire: 'Expérience encore meilleure !',
    });
    putReq.flush({ ...sampleReview, commentaire: 'Expérience encore meilleure !' });
    harness.detectChanges();

    // Updated in place without reloading GET /api/avis
    http.expectNone('/api/avis');
    expect(harness.routeNativeElement?.textContent).toContain('Votre avis a été modifié.');
    expect(harness.routeNativeElement?.textContent).toContain('Expérience encore meilleure !');
  });

  it('allows editing in Mes avis (/espace-touriste/avis)', async () => {
    await harness.navigateByUrl('/espace-touriste/avis', Reviews);
    http.expectOne('/api/avis/me').flush([sampleReview]);
    harness.detectChanges();

    const editBtn = Array.from(harness.routeNativeElement?.querySelectorAll('button') ?? []).find(
      (b) => b.textContent?.trim() === 'Modifier',
    ) as HTMLButtonElement;
    expect(editBtn).toBeTruthy();
    editBtn.click();
    harness.detectChanges();

    const saveBtn = harness.routeNativeElement?.querySelector('button.btn-publish') as HTMLButtonElement;
    saveBtn.click();

    const putReq = http.expectOne('/api/avis/1');
    expect(putReq.request.method).toBe('PUT');
    putReq.flush({ ...sampleReview, noteGuide: 5, commentaire: 'Mis à jour depuis Mes avis' });
    harness.detectChanges();

    expect(harness.routeNativeElement?.textContent).toContain('Votre avis a été modifié.');
    expect(harness.routeNativeElement?.textContent).toContain('Mis à jour depuis Mes avis');
  });
});
