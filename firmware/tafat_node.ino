/*
 * TAFAT — nœud sentinelle (Wokwi / ESP32 devkit v1)
 * ------------------------------------------------
 * Rôle : détecter une anomalie locale (fumée, chaleur, obscurité) et
 * demander un VERDICT au serveur, puis agir SEUL si le réseau tombe.
 *
 * Ce nœud ne prétend pas confirmer un feu : il corrobore sur place et
 * déclenche l'alerte du village. La confirmation vient du serveur
 * (signalements + météo + satellite).
 *
 * Câblage :
 *   MQ2 (ou potentiomètre de simulation)  AO  -> GPIO34
 *   DHT22                                 SDA -> GPIO15
 *   LDR (module photorésistance)          AO  -> GPIO35
 *   Buzzer                                 +  -> GPIO25
 *   LED verte                              A  -> GPIO26
 *   LED rouge                              A  -> GPIO27
 *   Relais (sirène / pompe)                IN -> GPIO32
 *
 * Wokwi : le capteur MQ2 n'est pas modélisé, on utilise un potentiomètre
 * comme substitut honnête. Dites-le au jury.
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>

// --- à adapter -------------------------------------------------------------
#define WIFI_SSID "Wokwi-GUEST"
#define WIFI_PASS ""
#define API_HOST "host.wokwi.internal"   // passerelle Wokwi -> votre PC
#define API_PORT 3100
#define API_PATH "/api/node"
#define NODE_SECRET "change-me"          // == NODE_SHARED_SECRET côté serveur
#define NODE_ID "tafat-node-01"
#define NODE_LAT 36.680
#define NODE_LNG 4.120

// --- broches ---------------------------------------------------------------
#define PIN_SMOKE 34
#define PIN_DHT 15
#define PIN_LDR 35
#define PIN_BUZZER 25
#define PIN_LED_G 26
#define PIN_LED_R 27
#define PIN_RELAY 32

DHT dht(PIN_DHT, DHT22);

enum Level { CALM, WATCH, ALERT, EVAC };
Level level = CALM;
unsigned long lastPost = 0;
unsigned long lastBeep = 0;

void applyLevel(Level l) {
  level = l;
  digitalWrite(PIN_RELAY, l == EVAC ? HIGH : LOW);

  switch (l) {
    case CALM:
      digitalWrite(PIN_LED_G, HIGH);
      digitalWrite(PIN_LED_R, LOW);
      noTone(PIN_BUZZER);
      break;
    case WATCH:
      digitalWrite(PIN_LED_G, LOW);
      digitalWrite(PIN_LED_R, (millis() / 500) % 2);
      noTone(PIN_BUZZER);
      break;
    case ALERT:
      digitalWrite(PIN_LED_G, LOW);
      digitalWrite(PIN_LED_R, HIGH);
      if (millis() - lastBeep > 2000) {
        lastBeep = millis();
        tone(PIN_BUZZER, 1000, 250);
      }
      break;
    case EVAC:
      digitalWrite(PIN_LED_G, LOW);
      digitalWrite(PIN_LED_R, HIGH);
      tone(PIN_BUZZER, 1200);
      break;
  }
}

Level parseLevel(const String &body) {
  int i = body.indexOf("\"level\":\"");
  if (i < 0) return CALM;
  String v = body.substring(i + 9, body.indexOf('"', i + 9));
  if (v == "evac") return EVAC;
  if (v == "alert") return ALERT;
  if (v == "watch") return WATCH;
  return CALM;
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  Serial.print("[wifi] connexion");
  WiFi.begin(WIFI_SSID, WIFI_PASS, 6);
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 15000) {
    delay(400);
    Serial.print(".");
  }
  Serial.println(WiFi.status() == WL_CONNECTED ? " ok" : " échec");
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_SMOKE, INPUT);
  pinMode(PIN_LDR, INPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED_G, OUTPUT);
  pinMode(PIN_LED_R, OUTPUT);
  pinMode(PIN_RELAY, OUTPUT);
  dht.begin();
  applyLevel(CALM);
  connectWifi();
  Serial.println("[tafat] nœud prêt");
}

void loop() {
  // animation locale entre deux requêtes
  if (level == WATCH || level == ALERT) applyLevel(level);
  if (level == EVAC) tone(PIN_BUZZER, 1200);

  if (millis() - lastPost < 5000) {
    delay(50);
    return;
  }
  lastPost = millis();

  int smokeRaw = analogRead(PIN_SMOKE);            // 0..4095
  int smoke = map(smokeRaw, 0, 4095, 0, 1023);     // échelle du serveur
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t)) t = 0;
  if (isnan(h)) h = 0;
  int lux = analogRead(PIN_LDR);

  Serial.printf("[mesure] fumee=%d temp=%.1f rh=%.0f lux=%d\n", smoke, t, h, lux);

  connectWifi();
  if (WiFi.status() != WL_CONNECTED) {
    // mode dégradé : seuil local, pas de serveur
    if (smoke > 650) applyLevel(ALERT);
    return;
  }

  HTTPClient http;
  String url = String("http://") + API_HOST + ":" + String(API_PORT) + API_PATH;
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-node-secret", NODE_SECRET);
  http.setTimeout(4000);

  String payload = String("{\"nodeId\":\"") + NODE_ID +
                   "\",\"smoke\":" + smoke +
                   ",\"tempC\":" + String(t, 1) +
                   ",\"rh\":" + String(h, 0) +
                   ",\"lux\":" + lux +
                   ",\"lat\":" + String(NODE_LAT, 5) +
                   ",\"lng\":" + String(NODE_LNG, 5) + "}";

  int code = http.POST(payload);
  if (code > 0) {
    String body = http.getString();
    Level next = parseLevel(body);
    Serial.printf("[serveur] %d -> niveau %d\n", code, next);
    applyLevel(next);
  } else {
    Serial.printf("[serveur] erreur %d\n", code);
    // pas de réseau : sécurité locale minimale
    if (smoke > 800) applyLevel(EVAC);
    else if (smoke > 650) applyLevel(ALERT);
  }
  http.end();
}
