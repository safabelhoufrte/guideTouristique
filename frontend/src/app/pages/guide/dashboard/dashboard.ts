import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Circuit } from '../../../models/circuit';
import { Avis } from '../../../services/workspace.service';
import { AuthService } from '../../../auth/auth.service';
import { circuitPhoto } from '../../../models/circuit-photo';
import {
  GuideProfile,
  GuideProfileUpdate,
  GuideReservation,
  GuideWorkspaceService
} from '../../../services/guide-workspace.service';

import { CircuitService } from '../../../services/circuit.service';

type Page = 'dashboard' | 'profil' | 'circuits' | 'reservations' | 'avis';

@Component({
  selector: 'app-guide-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss'
})
export class GuideDashboard implements OnInit {
  private workspace = inject(GuideWorkspaceService);
  private circuitService = inject(CircuitService);

  showCircuitForm = false;
  circuitSaving = false;
  circuitMessage = '';
  circuitMessageError = false;

  newCircuit = {
    titre: '',
    description: '',
    ville: '',
    dureeHeures: 3,
    prix: 150
  };
  private auth = inject(AuthService);
  // The app is zoneless: values changed inside subscribe() must be signalled to Angular,
  // otherwise the screen stays on "Chargement de votre profil…" until the next click.
  private cdr = inject(ChangeDetectorRef);

  page: Page = 'dashboard';
  loading = true;
  errorMessage = '';
  guide: GuideProfile | null = null;
  circuits: Circuit[] = [];
  avis: Avis[] = [];
  reservations: GuideReservation[] = [];
  reservationsLoading = false;
  reservationsError = '';

  reservationActionId: number | null = null;
  reservationActionError = '';
  

  // Reste false tant que les endpoints de Mariam
  // ne sont pas vérifiés et sécurisés.
  reservationActionsReady = true;

  reservationAConfirmer: number | null = null;
  heureDepart = '09:00';
  lieuDepart = '';

  ouvrirConfirmation(id: number): void {
    this.reservationAConfirmer = id;
    this.heureDepart = '09:00';
    this.lieuDepart = '';
  }

  confirmerReservation(id: number): void {
    if (!this.heureDepart || !this.lieuDepart.trim()) {
      this.reservationActionError =
        'Veuillez renseigner l’heure et le lieu de départ.';
      return;
    }

    this.reservationActionId = id;
    this.reservationActionError = '';

    this.workspace.accepterReservation(id, {
      heureDepart: this.heureDepart,
      lieuDepart: this.lieuDepart.trim()
    }).subscribe({
      next: () => {
        this.reservationActionId = null;
        this.reservationAConfirmer = null;
        this.loadReservations();
        this.cdr.markForCheck();
      },
      error: (error: HttpErrorResponse) => {
        this.reservationActionId = null;
        this.reservationActionError =
          `Impossible de confirmer la réservation (HTTP ${error.status}).`;
        this.cdr.markForCheck();
      }
    });
  }

  circuitsLoading = false;
  avisLoading = false;
  circuitsError = '';
  avisError = '';
  edit = false;
  saving = false;
  saveMessage = '';

  photoSaving = false;
  photoMessage = '';
  photoError = false;
  photoVersion = 0;

  get maPhotoUrl(): string | null {
    if (!this.guide?.photo) return null;

    const separator = this.guide.photo.includes('?') ? '&' : '?';

    return `${this.guide.photo}${separator}v=${this.photoVersion}`;
  }

  choisirMaPhoto(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];

    // Permet de sélectionner à nouveau le même fichier.
    input.value = '';

    if (!file || this.photoSaving) return;

    this.photoMessage = '';
    this.photoError = false;

    const typesAcceptes = [
      'image/jpeg',
      'image/png',
      'image/webp'
    ];

    if (!typesAcceptes.includes(file.type)) {
      this.photoMessage = 'Choisissez une image JPG, PNG ou WebP.';
      this.photoError = true;
      return;
    }

    if (file.size > 1_500_000) {
      this.photoMessage = 'La photo ne doit pas dépasser 1,5 Mo.';
      this.photoError = true;
      return;
    }

    this.photoSaving = true;

    this.workspace.uploadMaPhoto(file).subscribe({
      next: () => {
        this.workspace.me().subscribe({
          next: guide => {
            this.guide = guide;
            this.photoVersion++;
            this.photoSaving = false;
            this.photoError = false;
            this.photoMessage = 'Photo modifiée avec succès.';
            this.cdr.markForCheck();
          },
          error: () => {
            this.photoSaving = false;
            this.photoError = false;
            this.photoMessage =
              'Photo enregistrée. Actualisez la page pour la voir.';
            this.cdr.markForCheck();
          }
        });
      },
      error: (e: HttpErrorResponse) => {
        this.photoSaving = false;
        this.photoError = true;
        this.photoMessage =
          `Impossible de modifier la photo (HTTP ${e.status || 'réseau'}).`;
        this.cdr.markForCheck();
      }
    });
  }

  supprimerPhotoProfil(): void {
    if (!this.guide?.photo || this.photoSaving) return;

    if (!window.confirm('Supprimer votre photo de profil ?')) {
      return;
    }

    this.photoSaving = true;
    this.photoMessage = '';
    this.photoError = false;

    this.workspace.supprimerMaPhoto().subscribe({
      next: () => {
        if (this.guide) {
          this.guide = { ...this.guide, photo: null };
        }

        this.photoVersion++;
        this.photoSaving = false;
        this.photoMessage = 'Photo supprimée avec succès.';
        this.cdr.markForCheck();
      },
      error: (e: HttpErrorResponse) => {
        this.photoSaving = false;
        this.photoError = true;
        this.photoMessage =
          `Suppression impossible (HTTP ${e.status || 'réseau'}).`;
        this.cdr.markForCheck();
      }
    });
  }
  form: GuideProfileUpdate = { nom:'', prenom:'', ville:'', langues:[], email:'', telephone:'', tarifParJour:0 };
  
    afficherAjoutLangue = false;
    langueSelectionnee = '';

    languesDisponibles: string[] = [
    'Français',
    'Anglais',
    'Arabe',
    'Amazigh',
    'Espagnol',
    'Allemand',
    'Italien',
    'Portugais',
    'Chinois',
    'Japonais',
    'Russe',
    'Turc',
    'Néerlandais',
    'Hindi',
    'Coréen',
    'Suédois'
    ];

    get languesAjoutables(): string[] {
    return this.languesDisponibles.filter(langue =>
        !this.form.langues.some(
        existante =>
            existante.toLowerCase() === langue.toLowerCase()
        )
    );
    }

    ajouterLangue(): void {
    const langue = this.langueSelectionnee;

    if (!this.edit || !langue ||
        !this.languesAjoutables.includes(langue)) {
        return;
    }

    this.form.langues = [...this.form.langues, langue];
    this.langueSelectionnee = '';
    this.afficherAjoutLangue = false;
    }

    supprimerLangue(langue: string): void {
    if (!this.edit) return;

    this.form.langues = this.form.langues.filter(
        l => l !== langue
    );
    }
  circuitFilter = '';

  ngOnInit(): void { this.reload(); }

  reload(): void {
    this.loading = true;
    this.errorMessage = '';
    this.workspace.me().subscribe({
      next: guide => {
        this.guide = guide;
        this.loading = false;
        this.loadCircuits(guide.id);
        this.loadAvis(guide.id);
        this.loadReservations();
        this.cdr.markForCheck();
      },
      error: (error: HttpErrorResponse) => {
        this.loading = false;
        if (error.status === 401) {
          // Session expired: back to the Keycloak login page.
          void this.auth.login('/espace-guide');
          return;
        }
        this.errorMessage =
          error.status === 404
            ? 'Aucun profil guide n’est encore lié à votre compte. Demandez à un administrateur de le relier.'
            : error.status === 403
              ? 'Ce compte n’a pas le rôle Guide.'
              : `Profil indisponible (HTTP ${error.status || 'réseau'}). Vérifiez le service Guide (port 8081).`;
        this.cdr.markForCheck();
      }
    });
  }

  get pageTitle(): string {
    return {dashboard:'Tableau de bord',profil:'Mon profil',circuits:'Mes circuits',reservations:'Réservations',avis:'Mes avis'}[this.page];
  }

  select(page: Page): void { this.page = page; this.saveMessage = ''; }

  openCircuitForm(): void {
    this.showCircuitForm = true;
    this.circuitMessage = '';
    this.circuitMessageError = false;
  }

  closeCircuitForm(): void {
    this.showCircuitForm = false;
    this.circuitMessage = '';
  }

  createCircuit(): void {
    if (!this.guide || this.circuitSaving) return;

    const titre = this.newCircuit.titre.trim();
    const description = this.newCircuit.description.trim();
    const ville = this.newCircuit.ville.trim();
    const dureeHeures = Number(this.newCircuit.dureeHeures);
    const prix = Number(this.newCircuit.prix);

    if (
      !titre || !description || !ville ||
      !Number.isInteger(dureeHeures) || dureeHeures <= 0 ||
      !Number.isFinite(prix) || prix < 0
    ) {
      this.circuitMessage = 'Veuillez remplir correctement les champs.';
      this.circuitMessageError = true;
      return;
    }

    this.circuitSaving = true;
    this.circuitMessage = '';

    this.circuitService.save(null, {
      titre,
      description,
      ville,
      dureeHeures,
      prix,
      guideId: this.guide.id,
      image: null
    }).subscribe({
      next: () => {
        this.circuitSaving = false;
        this.showCircuitForm = false;
        this.circuitMessageError = false;
        this.circuitMessage = 'Circuit créé avec succès.';

        this.newCircuit = {
          titre: '',
          description: '',
          ville: '',
          dureeHeures: 3,
          prix: 150
        };

        this.loadCircuits(this.guide!.id);
        this.cdr.markForCheck();
      },

      error: (error: HttpErrorResponse) => {
        this.circuitSaving = false;
        this.circuitMessageError = true;
        this.circuitMessage =
          error.status === 403
            ? 'Création refusée : vérifiez les droits du guide.'
            : error.status === 401
              ? 'Session expirée : reconnectez-vous.'
              : `Création impossible (HTTP ${error.status || 'réseau'}).`;

        this.cdr.markForCheck();
      }
    });
  }

  photoUrl(c: Circuit): string {
    return `url("${circuitPhoto(c).src}")`;
  }

  photoAlt(c: Circuit): string {
    return circuitPhoto(c).alt;
  }
  loadReservations(): void {
    this.reservationsLoading = true;
    this.reservationsError = '';

    this.workspace.reservationsDuGuide().subscribe({
      next: (rows) => {
        this.reservations = rows;
        this.reservationsLoading = false;
        this.cdr.markForCheck();
      },

      error: (error: HttpErrorResponse) => {
        this.reservationsLoading = false;
        this.reservations = [];

        if (error.status === 401) {
          this.reservationsError =
            'Session expirée ou token invalide.';
        } else if (error.status === 403) {
          this.reservationsError =
            'Accès refusé aux réservations du guide.';
        } else if (error.status === 404) {
          this.reservationsError =
            'Profil Guide introuvable.';
        } else {
          this.reservationsError =
            `Service Réservation indisponible (HTTP ${
              error.status || 'réseau'
            }).`;
        }

        this.cdr.markForCheck();
      }
    });
  }


  traiterReservation(reservation: GuideReservation): void {
    this.reservationActionId = reservation.id;
    this.reservationActionError = '';

    this.workspace.refuserReservation(reservation.id).subscribe({
      next: () => {
        this.reservationActionId = null;
        this.loadReservations();
        this.cdr.markForCheck();
      },
      error: () => {
        this.reservationActionId = null;
        this.reservationActionError =
          'Impossible de refuser cette réservation.';
        this.cdr.markForCheck();
      }
    });
  }


  loadCircuits(guideId: number): void {
    this.circuitsLoading = true; this.circuitsError = '';
    this.workspace.circuits(guideId).subscribe({
      next: rows => { this.circuits = rows.filter(c => c.guideId === guideId); this.circuitsLoading = false; this.cdr.markForCheck(); },
      error: () => { this.circuitsLoading = false; this.circuitsError = 'Service Circuit inaccessible : les circuits ne peuvent pas être affichés.'; this.cdr.markForCheck(); }
    });
  }

  loadAvis(guideId: number): void {
    this.avisLoading = true; this.avisError = '';
    this.workspace.publicReviews().subscribe({
      next: rows => { this.avis = rows.filter(a => a.guideId === guideId && a.publie); this.avisLoading = false; this.cdr.markForCheck(); },
      error: () => { this.avisLoading = false; this.avisError = 'Service Avis inaccessible : aucun avis chargé.'; this.cdr.markForCheck(); }
    });
  }

  get visibleCircuits(): Circuit[] {
    const text = this.circuitFilter.trim().toLocaleLowerCase();
    return this.circuits.filter(c => !text || (c.titre + ' ' + (c.ville ?? '')).toLocaleLowerCase().includes(text));
  }
  get initiale(): string { return (this.guide?.prenom || this.guide?.nom || 'G').charAt(0).toUpperCase(); }
  get fullName(): string { return [this.guide?.prenom, this.guide?.nom].filter(Boolean).join(' ') || 'Guide'; }
  get noteMoyenne(): string {
    if (!this.avis.length) return '—';
    return (this.avis.reduce((s,a) => s + a.noteGuide,0)/this.avis.length).toFixed(1);
  }

  startEdit(): void {
    if (!this.guide) return;
    const g = this.guide;
    this.form = {nom:g.nom, prenom:g.prenom, ville:g.ville, langues:[...g.langues], email:g.email,
      telephone:g.telephone, tarifParJour:g.tarifParJour};
    this.afficherAjoutLangue = false;
    this.langueSelectionnee = '';
    this.edit = true; this.saveMessage = '';
  }
  cancelEdit(): void { this.edit = false; this.saveMessage = ''; }

  saveProfile(): void {
    if (this.saving || !this.form.nom.trim() || this.form.tarifParJour < 0) return;
    this.saving = true; this.saveMessage = '';
    const body: GuideProfileUpdate = {
      ...this.form,
      nom:this.form.nom.trim(),
      prenom:this.form.prenom?.trim() || null,
      ville:this.form.ville?.trim() || null,
      email:this.form.email?.trim() || null,
      telephone:this.form.telephone?.trim() || null,
      langues: [...this.form.langues]
    };
    this.workspace.updateMe(body).subscribe({
      next: g => { this.guide = g; this.saving = false; this.edit = false; this.saveMessage = 'Profil enregistré avec succès.'; this.cdr.markForCheck(); },
      error: (e: HttpErrorResponse) => { this.saving = false; this.saveMessage = `Modification refusée (HTTP ${e.status || 'réseau'}). Vérifiez les champs et l'API.`; this.cdr.markForCheck(); }
    });
  }

  get reservationsEnAttente(): number {
    return this.reservations.filter(
      r => r.statut === 'EN_ATTENTE'
    ).length;
  }

  get reservationsConfirmees(): number {
    return this.reservations.filter(
      r => r.statut === 'ACCEPTEE'
    ).length;
  }

  get demandesRecentes(): GuideReservation[] {
    return [...this.reservations]
      .sort((a, b) =>
        new Date(b.dateCreation).getTime() -
        new Date(a.dateCreation).getTime()
      )
      .slice(0, 3);
  }

  nomCircuit(circuitId: number): string {
    return this.circuits.find(
      c => c.id === circuitId
    )?.titre ?? `Circuit n° ${circuitId}`;
  }

  logout(): void { void this.auth.logout(); }
}
