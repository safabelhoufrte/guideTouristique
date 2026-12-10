\# API du service Avis



Service : `avis-service`, port 8084. Base : `/api/avis`.



\## Routes



| Méthode | Route | Accès | Description |

|---|---|---|---|

| GET | `/api/avis` | public | Liste des avis publiés (filtres `circuitId`, `guideId`) |

| GET | `/api/avis/moyenne` | public | Note moyenne d'un circuit ou d'un guide |

| GET | `/api/avis/{id}` | public | Détail d'un avis |

| GET | `/api/avis/eligibilite` | USER | Réservations éligibles du voyageur connecté |

| GET | `/api/avis/me` | USER | Avis du voyageur connecté |

| POST | `/api/avis` | USER | Publier un avis |

| PUT | `/api/avis/{id}` | USER | Modifier son propre avis |

| PATCH | `/api/avis/{id}/publication` | ADMIN | Publier ou masquer un avis |

| DELETE | `/api/avis/{id}` | ADMIN | Supprimer un avis |



\## Règle d'éligibilité



Un avis n'est possible que si la réservation :

\- appartient à l'utilisateur connecté (email du token) ;

\- a le statut `ACCEPTEE` ;

\- a une date de visite passée.



L'identité vient toujours du token, jamais du corps de la requête.



\## Codes de réponse de `POST /api/avis`



| Code | Cas |

|---|---|

| 201 | Avis créé |

| 400 | Note hors de 1 à 5 ou commentaire invalide |

| 401 | Pas de token |

| 403 | Réservation d'un autre utilisateur, non acceptée ou future |

| 409 | Un avis existe déjà pour cette réservation |

| 503 | `reservation-service` indisponible ou réponse invalide |



\## Modification d'un avis (`PUT /api/avis/{id}`)



Seul l'auteur authentifié (rôle `USER`, comparaison entre le `sub` du JWT et `user_subject`) peut modifier les notes et le commentaire de son avis. Les champs `reservationId`, `circuitId`, `guideId`, `auteur`, `dateCreation` et `publie` ne sont pas modifiables.



\### Codes de réponse de `PUT /api/avis/{id}`



| Code | Cas |

|---|---|

| 200 | Avis mis à jour (`AvisResponse`) |

| 400 | Note hors de 1 à 5, commentaire vide ou > 2000 caractères, ou champ non autorisé |

| 401 | Pas de token |

| 403 | Avis appartenant à un autre utilisateur ou rôle différent de `USER` |

| 404 | Avis introuvable |



\### Exemple de requête et de réponse



Requête :



```json

{

  "noteGuide": 4,

  "noteCircuit": 5,

  "commentaire": "Très belle visite, guide à l'écoute."

}

```



Réponse `200 OK` :



```json

{

  "id": 12,

  "reservationId": 25,

  "circuitId": 10,

  "guideId": 7,

  "auteur": "Test Tourist",

  "noteGuide": 4,

  "noteCircuit": 5,

  "commentaire": "Très belle visite, guide à l'écoute.",

  "dateCreation": "2026-11-07T10:00:00",

  "publie": true

}

```



\## Tests



\- `mvn -B -ntp verify` (65 tests)

\- `mvn -B -ntp checkstyle:check` (0 violation)

\- Collection Postman : `docs/livrables/avis-service.postman\_collection.json`, exécutable avec Newman.

