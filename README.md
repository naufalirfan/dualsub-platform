# DualSub Pro Platform (`dualsub.naufalputra.my.id`)

Platform Dual Subtitle terpadu berbasis **Cloudflare Workers (Hono) + Cloudflare D1** dengan 1 akun untuk:
- **Stremio Addon** (`id.my.naufalputra.dualsub`) — Mode Free BYOK & Pro (Server AI, Delay Mode, Smart FPS Alignment)
- **Browser Extension (MV3)** untuk **Chrome, Edge, Brave, Opera & Firefox** — mendukung **Netflix, Disney+, Prime Video, HBO Max & YouTube** dengan Klik Kata Kamus Kontekstual, Vocab Deck & Auto-Pause
- **Web Portal**: `/configure`, `/extension`, `/pricing`, `/account`, `/vocab` (Spaced Repetition & Gap-Fill Quiz)

## Perintah Utama
```bash
npm run build:ext   # Build ekstensi Chrome & Firefox + ZIP ke worker/public/downloads/
npm test            # Jalankan unit test Worker & Extension
npm run dev         # Jalankan Wrangler dev lokal
npm run deploy      # Deploy ke Cloudflare Workers (dualsub.naufalputra.my.id)
```
