// index.js
// Minimaler WhatsApp Bot mit @whiskeysockets/baileys
// Achtung: Nur zu Lernzwecken. Legalität beachten.

import pkg from "@whiskeysockets/baileys";
const { 
  default: makeWASocket, 
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  proto
} = pkg;

import pino from "pino";
import { Boom } from "@hapi/boom";

const logger = pino({ level: "info" });

async function startBot() {
  // 1) Baileys Version laden
  const { version, isLatest } = await fetchLatestBaileysVersion();
  logger.info({ version, isLatest }, "Baileys version info");

  // 2) Auth-State
  const { state, saveCreds } = await useMultiFileAuthState("./auth_info");

  // 3) Socket erstellen
  const sock = makeWASocket({
    version,
    logger,
    printQRInTerminal: true,
    auth: state
  });

  // 4) Auth-State speichern
  sock.ev.on("creds.update", saveCreds);

  // 5) Connection Handling
  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === "close") {
      const reason = lastDisconnect?.error ? new Boom(lastDisconnect.error) : null;
      logger.warn({ lastDisconnect }, "connection closed");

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

  // 6) Nachrichten-Handler mit switch
  sock.ev.on("messages.upsert", async (m) => {
    try {
      if (!m.messages) return;

      for (const msg of m.messages) {
        if (!msg.message || msg.key?.fromMe) continue;

        const from = msg.key.remoteJid;
        const sender = jidNormalizedUser(msg.key.participant || msg.key.remoteJid);

        const messageContent = msg.message.conversation
          || msg.message.extendedTextMessage?.text
          || msg.message.requestPaymentMessage?.note
          || "";

        const text = typeof messageContent === "string" ? messageContent.trim() : "";
        if (!text) continue;

        logger.info({ from, sender, text }, "incoming message");

        // Befehl extrahieren
        const [command, ...args] = text.split(" ");
        switch (command.toLowerCase()) {
          case "!ping": {
            let latencyStr = "unknown";
            try {
              const ts = msg.messageTimestamp || msg.message?.messageTimestamp;
              if (ts) latencyStr = `${Date.now() - (Number(ts) * 1000)} ms`;
            } catch {}

            const reply = `Pong! 🏓\nLatenz: ${latencyStr}\nSender: ${sender}`;
            await sock.sendMessage(from, { text: reply }, { quoted: msg });
            logger.info("Replied to !ping");
            break;
          }

          case "!hello": {
            await sock.sendMessage(from, { text: `Hallo ${sender}! 👋` }, { quoted: msg });
            logger.info("Replied to !hello");
            break;
          }

          // Weitere Commands hier hinzufügen
          default:
            // Optional: unrecognized commands
            break;
        }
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

// Bot starten
startBot().catch(err => {
  console.error("Fehler beim Starten des Bots:", err);
});
