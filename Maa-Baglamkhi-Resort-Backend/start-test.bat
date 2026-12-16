@echo off
REM MBR test/scratch boot: mute ALL outbound WhatsApp/SMS (WHATSAPP_OUTBOUND_DISABLED=1)
REM so suite/fixture bookings can NEVER message a real number (HAG-44 round, 2026-12-15).
REM Production (pm2, start.bat) must NOT use this script.
SET "WHATSAPP_OUTBOUND_DISABLED=1"
node index.js
