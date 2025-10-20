// index.js
// Minimaler WhatsApp "Ping"-Bot mit @whiskeysockets/baileys
// Achtung: Nur zu Lernzwecken. Siehe Hinweise zur Legalität und WhatsApp-Policies.

import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  proto
} from "@whiskeysockets/baileys";
import pino from "pino";
import { Boom } from "@hapi/boom";

const logger = pino({ level: "info" });

async function startBot() {
  // 1) Lade neueste Version (optional, aber empfohlen)
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info({ version, isLatest }, "Baileys version info");

  // 2) Auth state (speichert Keys in ./auth_info)
  const { state, saveCreds } = await useMultiFileAuthState("./auth_info");

  // 3) Socket erstellen
  const sock = makeWASocket({
    version,
    logger,
    printQRInTerminal: true,
    auth: state
  });

  // 4) Auth-State automatisch speichern bei Änderungen
  sock.ev.on("creds.update", saveCreds);

  // 5) Event: Verbindung / Disconnect handling
  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === "close") {
      const reason = (lastDisconnect?.error) ? new Boom(lastDisconnect.error) : null;
      logger.warn({ lastDisconnect }, "connection closed");
      // Falls nötig: reconnect logic
      if (reason?.output?.statusCode !== DisconnectReason.loggedOut) {
        logger.info("trying to reconnect...");
        startBot().catch(e => logger.error(e));
      } else {
        logger.error("Logged out -- delete auth_info and re-scan QR to login again.");
      }
    } else if (connection === "open") {
      logger.info("✅ Verbindung offen, Bot ist online!");
    }
  });

  // 6) Nachrichten-Handler
  sock.ev.on("messages.upsert", async (m) => {
    try {
      if (!m.messages) return;
      for (const msg of m.messages) {
        if (!msg.message || msg.key?.fromMe) continue; // ignore system or own messages

        const from = msg.key.remoteJid;
        const sender = jidNormalizedUser(msg.key.participant || msg.key.remoteJid);
        // Extrahiere Text (verschiedene message types)
        const messageContent = msg.message.conversation
          || msg.message.extendedTextMessage?.text
          || msg.message.requestPaymentMessage?.note
          || "";

        const text = (typeof messageContent === "string") ? messageContent.trim() : "";

        // Manche Systemnachrichten haben keinen Text
        if (!text) continue;

        logger.info({ from, sender, text }, "incoming message");

        // Command: !ping
        if (text === "!ping" || text.startsWith("!ping ")) {
          // Versuche Latenz zu berechnen (wenn timestamp vorhanden)
          let latencyStr = "unknown";
          try {
            // msg.messageTimestamp ist seconds since epoch (manchmal msg.messageTimestamp)
            const ts = msg.messageTimestamp || msg.message?.messageTimestamp || undefined;
            if (ts) {
              const latencyMs = Date.now() - (Number(ts) * 1000);
              latencyStr = `${latencyMs} ms`;
            }
          } catch (e) {
            // fallback: unknown
          }

          // Antwort bauen
          const reply = `Pong! 🏓\nLatenz: ${latencyStr}\nSender: ${sender}`;
          await sock.sendMessage(from, { text: reply }, { quoted: msg });
          logger.info("Replied to !ping");
        }

        // Beispiel: Andere Befehle können hier hinzugefügt werden
      }
    } catch (err) {
      logger.error({ err }, "Fehler im messages.upsert Handler");
    }
  });

  // 7) Fehler-Logging
  sock.ev.on("connection.error", (err) => {
    logger.error({ err }, "connection.error event");
  });

  return sock;
}

startBot().catch(err => {
  console.error("Fehler beim Starten des Bots:", err);
});
