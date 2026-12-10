package ma.tourisme.avis;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.*;
import ma.tourisme.avis.client.ReservationClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.containers.PostgreSQLContainer;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(AvisSecurityIntegrationTest.TestJwt.class)
class AvisSecurityIntegrationTest {

  static final PostgreSQLContainer<?> DB = new PostgreSQLContainer<>("postgres:16")
      .withEnv("GUIDE_DB_PASSWORD", "test-guide-only")
      .withEnv("CIRCUIT_DB_PASSWORD", "test-circuit-only")
      .withEnv("RESERVATION_DB_PASSWORD", "test-reservation-only")
      .withEnv("AVIS_DB_PASSWORD", "test-avis-only")
      .withCopyFileToContainer(
          org.testcontainers.utility.MountableFile.forHostPath(
              java.nio.file.Path.of("../db/init.sql").toAbsolutePath()
          ),
          "/docker-entrypoint-initdb.d/init.sql"
      
      
      );

  static {
    DB.start();
  }

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry r) {
    r.add("spring.datasource.url", () -> "jdbc:postgresql://" + DB.getHost() + ":" + DB.getMappedPort(5432) + "/tourisme_db");
    r.add("spring.datasource.username", () -> "avis");
    r.add("spring.datasource.password", () -> "test-avis-only");
    r.add("spring.jackson.deserialization.fail-on-unknown-properties", () -> "false");
  }

  @LocalServerPort
  int port;

  @Autowired
  JdbcTemplate jdbc;

  final ObjectMapper json = new ObjectMapper();
  static final HttpClient HTTP = HttpClient.newHttpClient();

  @TestConfiguration
  static class TestJwt {
    @Bean
    @Primary
    JwtDecoder decoder() {
      return token -> {
        String role;
        if (token.startsWith("admin")) {
          role = "ADMIN";
        } else if (token.startsWith("guide")) {
          role = "GUIDE";
        } else if (token.equals("norole")) {
          role = "OTHER";
        } else {
          role = "USER";
        }

        String sub = switch (token) {
          case "user" -> "11111111-1111-4111-8111-111111111111";
          case "other" -> "22222222-2222-4222-8222-222222222222";
          case "third" -> "33333333-3333-4333-8333-333333333333";
          case "guide" -> "44444444-4444-4444-8444-444444444444";
          case "admin" -> "55555555-5555-4555-8555-555555555555";
          default -> "99999999-9999-4999-8999-999999999999";
        };

        String name = token.equals("user") ? "Test Tourist"
            : token.equals("other") ? "Other Tourist"
            : token.equals("admin") ? "Admin User"
            : "Guide User";

        List<String> roles = token.equals("norole") ? List.of() : List.of(role);

        return Jwt.withTokenValue(token)
            .header("alg", "test")
            .subject(sub)
            .issuedAt(Instant.now())
            .expiresAt(Instant.now().plusSeconds(300))
            .claim("realm_access", Map.of("roles", roles))
            .claim("name", name)
            .claim("email", token.equals("user") ? "touriste@demo.example" : (token + "@demo.example"))
            .build();
      };
    }
  }

  HttpResponse<String> call(String method, String path, String body, String token) throws Exception {
    var req = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
        .header("Content-Type", "application/json");
    if (token != null) {
      req.header("Authorization", "Bearer " + token);
    }
    return HTTP.send(
        req.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body)).build(),
        HttpResponse.BodyHandlers.ofString()
    );
  }

  JsonNode expect(String method, String path, String body, String token, int status) throws Exception {
    var response = call(method, path, body, token);
    assertEquals(status, response.statusCode(), "Path: " + path + " - Body: " + response.body());
    return response.body().isBlank() ? json.nullNode() : json.readTree(response.body());
  }

  @MockitoBean
  ReservationClient reservations;

  @BeforeEach
  void clear() {
    jdbc.update("DELETE FROM avis");
    when(reservations.requireEligible(eq(25L), any()))
        .thenReturn(new ReservationClient.References(10L, 7L));
    when(reservations.requireEligible(eq(26L), any()))
        .thenReturn(new ReservationClient.References(12L, 8L));
  }

  String request() {
    return "{\"reservationId\":25,\"noteGuide\":5,\"noteCircuit\":4,\"commentaire\":\"Très belle visite\"}";
  }

  String updateRequest() {
    return "{\"noteGuide\":4,\"noteCircuit\":5,\"commentaire\":\"Avis modifié\"}";
  }

  // 1. Sans token : 401
  @Test
  @DisplayName("1. Sans token : 401 sur les endpoints protégés")
  void testSansTokenRenvoie401() throws Exception {
    expect("POST", "/api/avis", request(), null, 401);
    expect("PUT", "/api/avis/1", updateRequest(), null, 401);
    expect("GET", "/api/avis/me", null, null, 401);
    expect("GET", "/api/avis/eligibilite", null, null, 401);
    expect("GET", "/api/avis/admin", null, null, 401);
    expect("PATCH", "/api/avis/1/publication", "{\"publie\":false}", null, 401);
    expect("DELETE", "/api/avis/1", null, null, 401);
  }

  // 2. Mauvais rôle : 403
  @Test
  @DisplayName("2. Mauvais rôle : 403 (GUIDE/ADMIN pour créer/modifier/me, USER pour admin/publication/suppression)")
  void testMauvaisRoleRenvoie403() throws Exception {
    // Rôle GUIDE n'a pas accès à POST /api/avis ni PUT /api/avis/{id} (réservé à USER)
    expect("POST", "/api/avis", request(), "guide", 403);
    expect("PUT", "/api/avis/1", updateRequest(), "guide", 403);

    // Même un ADMIN ne peut pas modifier un avis via PUT (réservé à USER)
    expect("PUT", "/api/avis/1", updateRequest(), "admin", 403);

    // Rôle GUIDE n'a pas accès à GET /api/avis/me (réservé à USER)
    expect("GET", "/api/avis/me", null, "guide", 403);

    // Jeton sans rôle : 403
    expect("POST", "/api/avis", request(), "norole", 403);
    expect("PUT", "/api/avis/1", updateRequest(), "norole", 403);

    // Rôle USER n'a pas accès aux actions ADMIN
    expect("GET", "/api/avis/admin", null, "user", 403);
    expect("PATCH", "/api/avis/1/publication", "{\"publie\":false}", "user", 403);
    expect("DELETE", "/api/avis/1", null, "user", 403);
  }

  // 3. Visite d'un autre touriste refusée (403)
  @Test
  @DisplayName("3. Visite d'un autre touriste refusée (403 et aucune insertion en base)")
  void testVisiteAutreTouristeRefusee() throws Exception {
    when(reservations.requireEligible(eq(99L), any()))
        .thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Cette réservation ne vous appartient pas."));

    expect("POST", "/api/avis", request().replace("25", "99"), "user", 403);

    assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM avis", Integer.class));
  }

  // 4. Visite future, non acceptée ou inexistante refusée
  @Test
  @DisplayName("4. Visite future, non acceptée (403) ou inexistante (403) refusée")
  void testVisiteFutureNonAccepteeOuInexistanteRefusee() throws Exception {
    // Visite future ou non acceptée -> 403 Forbidden
    when(reservations.requireEligible(eq(88L), any()))
        .thenThrow(new ResponseStatusException(
            HttpStatus.FORBIDDEN, "Un avis est possible uniquement après la date d’une visite acceptée."));
    expect("POST", "/api/avis", request().replace("25", "88"), "user", 403);

    // Réservation inexistante dans reservation-service -> 403 Forbidden
    when(reservations.requireEligible(eq(87L), any()))
        .thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Cette réservation ne vous appartient pas ou est introuvable."));
    expect("POST", "/api/avis", request().replace("25", "87"), "user", 403);

    assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM avis", Integer.class));
  }

  // 5. Réponse non conforme ou panne de reservation-service -> jamais de publication (503)
  @Test
  @DisplayName("5. Réponse non conforme ou panne de reservation-service -> 503 et jamais de publication")
  void testPanneOuReponseNonConformeReservationServiceRenvoie503SansPublication() throws Exception {
    // Panne réseau ou timeout de reservation-service
    when(reservations.requireEligible(eq(77L), any()))
        .thenThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Le service Réservation est momentanément indisponible."));
    expect("POST", "/api/avis", request().replace("25", "77"), "user", 503);

    // Réponse non conforme (identifiant incorrect, circuit/guide manquant) détectée par le client
    when(reservations.requireEligible(eq(76L), any()))
        .thenThrow(new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Le service Réservation est momentanément indisponible."));
    expect("POST", "/api/avis", request().replace("25", "76"), "user", 503);

    assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM avis", Integer.class));
  }

  // 6. Notes hors 1-5 et commentaire vide ou > 2000 caractères rejetés
  @Test
  @DisplayName("6. Notes hors 1-5 et commentaire vide ou > 2000 caractères rejetés (400)")
  void testValidationNotesEtCommentaireInvalidesRejetees400() throws Exception {
    // Note guide < 1
    expect("POST", "/api/avis", request().replace("\"noteGuide\":5", "\"noteGuide\":0"), "user", 400);

    // Note guide > 5
    expect("POST", "/api/avis", request().replace("\"noteGuide\":5", "\"noteGuide\":6"), "user", 400);

    // Note circuit < 1
    expect("POST", "/api/avis", request().replace("\"noteCircuit\":4", "\"noteCircuit\":0"), "user", 400);

    // Note circuit > 5
    expect("POST", "/api/avis", request().replace("\"noteCircuit\":4", "\"noteCircuit\":6"), "user", 400);

    // Commentaire vide
    expect("POST", "/api/avis", request().replace("\"Très belle visite\"", "\"\""), "user", 400);

    // Commentaire espaces blancs
    expect("POST", "/api/avis", request().replace("\"Très belle visite\"", "\"   \""), "user", 400);

    // Commentaire > 2000 caractères
    String longCommentaire = "a".repeat(2001);
    expect("POST", "/api/avis", request().replace("\"Très belle visite\"", "\"" + longCommentaire + "\""), "user", 400);

    // reservationId négatif ou zéro
    expect("POST", "/api/avis", request().replace("\"reservationId\":25", "\"reservationId\":0"), "user", 400);
    expect("POST", "/api/avis", request().replace("\"reservationId\":25", "\"reservationId\":-1"), "user", 400);

    assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM avis", Integer.class));
  }

  // 7. Deux créations simultanées sur la même réservation -> une seule réussit, l'autre 409
  @Test
  @DisplayName("7. Deux créations simultanées sur la même réservation -> une seule réussit (201), l'autre échoue (409)")
  void testDeuxCreationsSimultaneesMemeReservationUneSeuleReussitAutre409() throws Exception {
    int threads = 2;
    ExecutorService executor = Executors.newFixedThreadPool(threads);
    CyclicBarrier barrier = new CyclicBarrier(threads);
    List<Future<HttpResponse<String>>> futures = new ArrayList<>();

    for (int i = 0; i < threads; i++) {
      futures.add(executor.submit(() -> {
        barrier.await();
        return call("POST", "/api/avis", request(), "user");
      }));
    }

    List<Integer> statuses = new ArrayList<>();
    for (Future<HttpResponse<String>> f : futures) {
      statuses.add(f.get(10, TimeUnit.SECONDS).statusCode());
    }
    executor.shutdown();

    assertTrue(statuses.contains(201), "Une des deux créations simultanées doit réussir (201)");
    assertTrue(statuses.contains(409), "L'autre création simultanée doit échouer en conflit (409)");
    assertEquals(1, jdbc.queryForObject("SELECT count(*) FROM avis WHERE reservation_id = 25", Integer.class));
  }

  // 8. /me n'affiche que les avis du compte connecté
  @Test
  @DisplayName("8. /me n'affiche que les avis du compte connecté (isolation touristes)")
  void testMeAfficheUniquementAvisDuCompteConnecte() throws Exception {
    // User 1 crée un avis sur reservation 25
    expect("POST", "/api/avis", request(), "user", 201);

    // User 2 crée un avis sur reservation 26
    String reqUser2 = "{\"reservationId\":26,\"noteGuide\":4,\"noteCircuit\":5,\"commentaire\":\"Magnifique !\"}";
    expect("POST", "/api/avis", reqUser2, "other", 201);

    // User 1 ne voit que le sien
    var avisUser1 = expect("GET", "/api/avis/me", null, "user", 200);
    assertEquals(1, avisUser1.size());
    assertEquals(25, avisUser1.get(0).path("reservationId").asLong());
    assertEquals("Test Tourist", avisUser1.get(0).path("auteur").asText());

    // User 2 ne voit que le sien
    var avisUser2 = expect("GET", "/api/avis/me", null, "other", 200);
    assertEquals(1, avisUser2.size());
    assertEquals(26, avisUser2.get(0).path("reservationId").asLong());
    assertEquals("Other Tourist", avisUser2.get(0).path("auteur").asText());

    // Un troisième utilisateur ne voit rien
    var avisUser3 = expect("GET", "/api/avis/me", null, "third", 200);
    assertEquals(0, avisUser3.size());
  }

  // 9. ADMIN publie/masque et les avis masqués disparaissent de la liste publique
  @Test
  @DisplayName("9. ADMIN publie/masque et les avis masqués disparaissent de la liste publique (et 404 pour non-admin)")
  void testAdminPublieMasqueEtAvisMasquesDisparaissentListePublique() throws Exception {
    var created = expect("POST", "/api/avis", request(), "user", 201);
    long id = created.path("id").asLong();
    assertTrue(created.path("publie").asBoolean());

    // Visible dans la liste publique
    assertEquals(1, expect("GET", "/api/avis", null, null, 200).size());
    expect("GET", "/api/avis/" + id, null, null, 200);

    // ADMIN masque l'avis
    var patched = expect("PATCH", "/api/avis/" + id + "/publication", "{\"publie\":false}", "admin", 200);
    assertFalse(patched.path("publie").asBoolean());

    // L'avis masqué disparaît de la liste publique
    assertEquals(0, expect("GET", "/api/avis", null, null, 200).size());

    // GET /api/avis/{id} renvoie 404 pour un non-admin (visiteur ou USER)
    expect("GET", "/api/avis/" + id, null, null, 404);
    expect("GET", "/api/avis/" + id, null, "user", 404);

    // GET /api/avis/{id} renvoie 200 pour ADMIN
    expect("GET", "/api/avis/" + id, null, "admin", 200);

    // GET /api/avis/admin renvoie tous les avis (y compris masqués)
    assertEquals(1, expect("GET", "/api/avis/admin", null, "admin", 200).size());

    // ADMIN republie l'avis
    expect("PATCH", "/api/avis/" + id + "/publication", "{\"publie\":true}", "admin", 200);
    assertEquals(1, expect("GET", "/api/avis", null, null, 200).size());
    expect("GET", "/api/avis/" + id, null, null, 200);
  }

  // 10. Champs auteur, guideId ou circuitId envoyés dans le corps sont ignorés
  @Test
  @DisplayName("10. Champs auteur, guideId, circuitId, userSubject injectés dans le corps sont ignorés")
  void testChampsAuteurGuideIdCircuitIdEnvoyesSontIgnores() throws Exception {
    String maliciousPayload = "{"
        + "\"reservationId\":25,"
        + "\"noteGuide\":5,"
        + "\"noteCircuit\":4,"
        + "\"commentaire\":\"Très belle visite\","
        + "\"auteur\":\"Hacker_X\","
        + "\"guideId\":9999,"
        + "\"circuitId\":8888,"
        + "\"userSubject\":\"fake-subject-uuid\","
        + "\"publie\":false"
        + "}";

    var saved = expect("POST", "/api/avis", maliciousPayload, "user", 201);
    long id = saved.path("id").asLong();

    // Valeurs issues de reservation-service et du JWT, PAS du corps frelaté
    assertEquals(10, saved.path("circuitId").asLong(), "Le circuitId doit provenir de reservation-service (10)");
    assertEquals(7, saved.path("guideId").asLong(), "Le guideId doit provenir de reservation-service (7)");
    assertEquals("Test Tourist", saved.path("auteur").asText(), "L'auteur doit provenir du JWT (claim name)");
    assertTrue(saved.path("publie").asBoolean(), "Un nouvel avis est publié par défaut");
    assertFalse(saved.has("userSubject"), "userSubject ne doit jamais être exposé dans la réponse");

    // Vérification en base SQL
    Map<String, Object> row = jdbc.queryForMap("SELECT * FROM avis WHERE id = ?", id);
    assertEquals(10L, ((Number) row.get("circuit_id")).longValue());
    assertEquals(7L, ((Number) row.get("guide_id")).longValue());
    assertEquals("Test Tourist", row.get("auteur"));
    assertEquals("11111111-1111-4111-8111-111111111111", row.get("user_subject"));
  }

  // 11. Calcul moyenne avis publiés uniquement
  @Test
  @DisplayName("11. GET /api/avis/moyenne calcule la note moyenne des avis publiés uniquement")
  void testCalculMoyenneAvisPubliesUniquement() throws Exception {
    var saved = expect("POST", "/api/avis", request(), "user", 201);
    long id = saved.path("id").asLong();

    // Moyenne calculée sur avis publié
    var moyCircuit = expect("GET", "/api/avis/moyenne?circuitId=10", null, null, 200);
    assertEquals(4.0, moyCircuit.path("moyenne").asDouble());
    assertEquals(1, moyCircuit.path("nombreAvis").asLong());

    var moyGuide = expect("GET", "/api/avis/moyenne?guideId=7", null, null, 200);
    assertEquals(5.0, moyGuide.path("moyenne").asDouble());
    assertEquals(1, moyGuide.path("nombreAvis").asLong());

    // Masquage de l'avis
    expect("PATCH", "/api/avis/" + id + "/publication", "{\"publie\":false}", "admin", 200);

    // L'avis masqué n'est plus pris en compte dans la moyenne
    var moyCircuitApres = expect("GET", "/api/avis/moyenne?circuitId=10", null, null, 200);
    assertEquals(0.0, moyCircuitApres.path("moyenne").asDouble());
    assertEquals(0, moyCircuitApres.path("nombreAvis").asLong());

    // Requête sans paramètre : 400
    expect("GET", "/api/avis/moyenne", null, null, 400);
  }

  // 12. Suppression réservée à ADMIN
  @Test
  @DisplayName("12. DELETE /api/avis/{id} réservé à ADMIN (403 pour USER, 204 pour ADMIN)")
  void testSuppressionAdminUniquement() throws Exception {
    var saved = expect("POST", "/api/avis", request(), "user", 201);
    long id = saved.path("id").asLong();

    // USER ne peut pas supprimer
    expect("DELETE", "/api/avis/" + id, null, "user", 403);

    // ADMIN peut supprimer
    call("DELETE", "/api/avis/" + id, null, "admin");
    expect("GET", "/api/avis/" + id, null, "admin", 404);
  }

  // 13. GET /api/avis/eligibilite
  @Test
  @DisplayName("13. GET /api/avis/eligibilite indique si le touriste connecté peut publier")
  void testEligibiliteEndpoint() throws Exception {
    // Avec reservationId paramètre
    var resEligible = expect("GET", "/api/avis/eligibilite?reservationId=25", null, "user", 200);
    assertTrue(resEligible.path("eligible").asBoolean());
    assertEquals(25, resEligible.path("reservations").get(0).path("reservationId").asLong());

    // Sans réservation éligible
    when(reservations.requireEligible(eq(88L), any()))
        .thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Non éligible"));
    var resIneligible = expect("GET", "/api/avis/eligibilite?reservationId=88", null, "user", 200);
    assertFalse(resIneligible.path("eligible").asBoolean());

    // Après création d'un avis pour 25, la réservation 25 n'est plus éligible (doublon bloqué)
    expect("POST", "/api/avis", request(), "user", 201);
    var resApresAvis = expect("GET", "/api/avis/eligibilite?reservationId=25", null, "user", 200);
    assertFalse(resApresAvis.path("eligible").asBoolean());
  }

  // 14. Email manquant dans le token refusé (403)
  @Test
  @DisplayName("14. Token sans email -> 403 Forbidden")
  void testTokenSansEmailRefuse() throws Exception {
    when(reservations.requireEligible(eq(25L), any()))
        .thenThrow(new ResponseStatusException(HttpStatus.FORBIDDEN, "Email manquant dans le token."));
    expect("POST", "/api/avis", request(), "user", 403);
  }

  // 15. Modification par l'auteur (200), champs non modifiables préservés.
  // Les tests désactivent fail-on-unknown-properties (voir plus haut) ; en production,
  // un champ non modifiable envoyé dans le corps renvoie 400.
  @Test
  @DisplayName("15. PUT /api/avis/{id} par l'auteur -> 200 et champs immutables préservés")
  void testModifierAvisParAuteurReussitEtPreserveChampsImmutables() throws Exception {
    var created = expect("POST", "/api/avis", request(), "user", 201);
    long id = created.path("id").asLong();
    String dateCreationInitiale = created.path("dateCreation").asText();

    // Même si un admin a masqué l'avis, le statut publie et la dateCreation restent inchangés
    expect("PATCH", "/api/avis/" + id + "/publication", "{\"publie\":false}", "admin", 200);

    String payload = "{"
        + "\"reservationId\":999,"
        + "\"circuitId\":888,"
        + "\"guideId\":777,"
        + "\"auteur\":\"Hacker\","
        + "\"publie\":true,"
        + "\"noteGuide\":3,"
        + "\"noteCircuit\":5,"
        + "\"commentaire\":\"  Visite très enrichissante  \""
        + "}";

    var updated = expect("PUT", "/api/avis/" + id, payload, "user", 200);
    assertEquals(id, updated.path("id").asLong());
    assertEquals(3, updated.path("noteGuide").asInt());
    assertEquals(5, updated.path("noteCircuit").asInt());
    assertEquals("Visite très enrichissante", updated.path("commentaire").asText());
    assertEquals(25L, updated.path("reservationId").asLong());
    assertEquals(10L, updated.path("circuitId").asLong());
    assertEquals(7L, updated.path("guideId").asLong());
    assertEquals("Test Tourist", updated.path("auteur").asText());
    assertEquals(dateCreationInitiale, updated.path("dateCreation").asText());
    assertFalse(updated.path("publie").asBoolean());
  }

  // 16. Modification par un autre utilisateur (403) et avis inexistant (404)
  @Test
  @DisplayName("16. PUT /api/avis/{id} -> 403 pour un autre utilisateur, 404 si inexistant")
  void testModifierAvisAutreUtilisateur403EtInexistant404() throws Exception {
    var created = expect("POST", "/api/avis", request(), "user", 201);
    long id = created.path("id").asLong();

    var forbidden = expect("PUT", "/api/avis/" + id, updateRequest(), "other", 403);
    assertTrue(forbidden.has("timestamp"));
    assertEquals(403, forbidden.path("status").asInt());
    assertEquals("Forbidden", forbidden.path("error").asText());
    assertEquals("Cet avis ne vous appartient pas.", forbidden.path("message").asText());
    assertEquals("/api/avis/" + id, forbidden.path("path").asText());

    // L'avis original n'a pas changé
    var original = expect("GET", "/api/avis/" + id, null, null, 200);
    assertEquals("Très belle visite", original.path("commentaire").asText());
    assertEquals(5, original.path("noteGuide").asInt());

    var notFound = expect("PUT", "/api/avis/99999", updateRequest(), "user", 404);
    assertTrue(notFound.has("timestamp"));
    assertEquals(404, notFound.path("status").asInt());
    assertEquals("Not Found", notFound.path("error").asText());
    assertEquals("Avis introuvable.", notFound.path("message").asText());
    assertEquals("/api/avis/99999", notFound.path("path").asText());
  }

  // 17. Validation PUT /api/avis/{id} -> 400 sur notes/commentaire invalides
  @Test
  @DisplayName("17. PUT /api/avis/{id} -> 400 sur notes hors 1-5 ou commentaire invalide")
  void testValidationModificationInvalide400() throws Exception {
    var created = expect("POST", "/api/avis", request(), "user", 201);
    long id = created.path("id").asLong();

    var errGuideMin = expect("PUT", "/api/avis/" + id, updateRequest().replace("\"noteGuide\":4", "\"noteGuide\":0"), "user", 400);
    assertTrue(errGuideMin.has("timestamp"));
    assertEquals(400, errGuideMin.path("status").asInt());
    assertEquals("Bad Request", errGuideMin.path("error").asText());
    assertFalse(errGuideMin.path("message").asText().isBlank());
    assertEquals("/api/avis/" + id, errGuideMin.path("path").asText());

    expect("PUT", "/api/avis/" + id, updateRequest().replace("\"noteGuide\":4", "\"noteGuide\":6"), "user", 400);
    expect("PUT", "/api/avis/" + id, updateRequest().replace("\"noteCircuit\":5", "\"noteCircuit\":0"), "user", 400);
    expect("PUT", "/api/avis/" + id, updateRequest().replace("\"noteCircuit\":5", "\"noteCircuit\":6"), "user", 400);
    expect("PUT", "/api/avis/" + id, updateRequest().replace("\"Avis modifié\"", "\"\""), "user", 400);
    expect("PUT", "/api/avis/" + id, updateRequest().replace("\"Avis modifié\"", "\"   \""), "user", 400);
    expect("PUT", "/api/avis/" + id, updateRequest().replace("\"Avis modifié\"", "\"" + "a".repeat(2001) + "\""), "user", 400);

    // L'avis original reste intact
    var original = expect("GET", "/api/avis/" + id, null, null, 200);
    assertEquals("Très belle visite", original.path("commentaire").asText());
  }
}
