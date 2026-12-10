import '@angular/compiler';
import { getTestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';

try {
  getTestBed().initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
} catch {
  // Already initialized
}
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AvisService } from './avis.service';
import { extractAvisError } from '../models/avis';

describe('AvisService', () => {
  let service: AvisService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), AvisService],
    });
    service = TestBed.inject(AvisService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('fetches public avis with filters', () => {
    service.getAvis('public', { circuitId: 3 }).subscribe();
    const req = http.expectOne('/api/avis?circuitId=3');
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  it('fetches avis for current user (/me)', () => {
    service.getAvis('me').subscribe();
    const req = http.expectOne('/api/avis/me');
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  it('fetches avis for admin (/admin)', () => {
    service.getAvis('admin').subscribe();
    const req = http.expectOne('/api/avis/admin');
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  it('fetches moyenne with circuitId or guideId', () => {
    service.getMoyenne({ guideId: 4 }).subscribe();
    const req = http.expectOne('/api/avis/moyenne?guideId=4');
    expect(req.request.method).toBe('GET');
    req.flush({ cibleType: 'GUIDE', cibleId: 4, moyenne: 4.8, nombreAvis: 10 });
  });

  it('creates an avis via POST /api/avis', () => {
    const payload = { reservationId: 12, noteGuide: 5, noteCircuit: 4, commentaire: 'Super' };
    service.createAvis(payload).subscribe();
    const req = http.expectOne('/api/avis');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(payload);
    req.flush({ id: 99, ...payload });
  });

  it('updates an avis via PUT /api/avis/:id', () => {
    const payload = { noteGuide: 4, noteCircuit: 5, commentaire: 'Avis mis à jour' };
    service.updateAvis(42, payload).subscribe();
    const req = http.expectOne('/api/avis/42');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(payload);
    req.flush({ id: 42, reservationId: 12, circuitId: 3, guideId: 7, ...payload });
  });

  it('extracts JSON message for 403/400/404/409 and falls back cleanly', () => {
    expect(
      extractAvisError(
        new HttpErrorResponse({
          status: 403,
          error: { message: 'Cet avis ne vous appartient pas.' },
        }),
      ),
    ).toBe('Cet avis ne vous appartient pas.');

    expect(extractAvisError(new HttpErrorResponse({ status: 403, error: {} }))).toBe(
      'Vous n’avez pas les permissions nécessaires.',
    );

    expect(
      extractAvisError(new HttpErrorResponse({ status: 404, error: { message: 'Avis introuvable.' } })),
    ).toBe('Avis introuvable.');

    expect(extractAvisError(new HttpErrorResponse({ status: 401 }))).toBe(
      'Votre session a expiré. Reconnectez-vous.',
    );
  });

  it('patches avis publication state via PATCH /api/avis/:id/publication', () => {
    service.publishAvis(42, true).subscribe();
    const req = http.expectOne('/api/avis/42/publication');
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ publie: true });
    req.flush({ id: 42, publie: true });
  });

  it('checks eligibility via GET /api/avis/eligibilite?reservationId=', () => {
    let result: unknown;
    service.checkEligibility(25).subscribe((e) => (result = e));
    const req = http.expectOne(
      (r) => r.url === '/api/avis/eligibilite' && r.params.get('reservationId') === '25',
    );
    expect(req.request.method).toBe('GET');
    req.flush({ eligible: true, reservations: [{ reservationId: 25, circuitId: 1, guideId: 2 }] });
    expect(result).toEqual({
      reservationId: 25,
      circuitId: 1,
      guideId: 2,
      eligible: true,
      raison: '',
    });
  });
});
