#!/usr/bin/env bash
# MBR test/scratch boot: mute ALL outbound WhatsApp/SMS so suite/fixture
# bookings can NEVER message a real number (HAG-44 round, 2026-12-15).
# Production (pm2 / start.sh) must NOT use this script.
export WHATSAPP_OUTBOUND_DISABLED=1
exec node index.js "$@"
