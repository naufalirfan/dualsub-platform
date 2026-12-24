# DualSub Pro — Store Listing & Submission Kit

## 1. File Paket Siap Upload
- **Chrome Web Store**: `D:\Naufal\AI\dualsub-platform\worker\public\downloads\dualsub-chrome.zip`
- **Firefox Add-ons (AMO)**: `D:\Naufal\AI\dualsub-platform\worker\public\downloads\dualsub-firefox.zip`
- **Store Icon (128x128 PNG)**: `D:\Naufal\AI\dualsub-platform\docs\store-assets\icon-128.png`
- **Store Screenshot (1280x800 PNG)**: `D:\Naufal\AI\dualsub-platform\docs\store-assets\screenshot-1280x800.png`

---

## 2. Metadata Listing (Copy-Paste)
- **Name**: `DualSub Pro — Dual Subtitle & AI Translator`
- **Short Description / Summary**:
  `Watch Netflix, Disney+, Prime Video, HBO Max & YouTube with Dual Subtitles, Click-Word Dictionary, AI Translation & Vocab Deck.`
- **Detailed Description**:
  ```text
  DualSub Pro brings smart bilingual dual subtitles to Netflix, Disney+, Amazon Prime Video, HBO Max, and YouTube — synced with your Stremio DualSub Pro account.

  Key Features:
  • Dual Subtitles Overlay — Display primary and secondary subtitles simultaneously with customizable font size and styling.
  • Click-Word Instant Dictionary — Click any word in the subtitle to see its meaning, pronunciation, and context without leaving the video.
  • Scene-Aware AI Translation — Natural, context-aware subtitle translations powered by AI.
  • Delay Mode & Auto-Pause — Train your listening skills by delaying the translation or auto-pausing after each line.
  • Vocabulary Deck Sync — Save new words from movies and review them anytime at https://dualsub.naufalputra.my.id/vocab.
  • 7-Day Free Trial — Sign in with Google at https://dualsub.naufalputra.my.id/account to start immediately (no credit card required).

  Website: https://dualsub.naufalputra.my.id/
  Support: naufalfaster@gmail.com
  ```
- **Category**: Productivity / Accessibility (Chrome) | Language Support / Photos, Music & Videos (Firefox)
- **Homepage URL**: `https://dualsub.naufalputra.my.id/`
- **Support Email**: `naufalfaster@gmail.com`
- **Privacy Policy URL**: `https://dualsub.naufalputra.my.id/`

---

## 3. Chrome Web Store — Privacy & Permission Justifications
- **Single Purpose Description**:
  `Display dual-language subtitles with interactive click-to-translate dictionary and vocabulary saving on supported video streaming platforms (Netflix, Disney+, Prime Video, HBO Max, YouTube).`
- **`storage` permission**:
  `Stores user preferences (target language, subtitle styling, delay mode, auto-pause settings) and the user's DualSub Pro license token locally.`
- **Host permissions (`netflix.com`, `disneyplus.com`, `primevideo.com`, `amazon.com`, `max.com`, `hbomax.com`, `youtube.com`)**:
  `Required to detect video players, read active subtitle tracks, and render the dual-subtitle overlay directly on supported streaming sites.`
- **Host permission (`https://dualsub.naufalputra.my.id/*`)**:
  `Required to authenticate the user's license token, fetch AI subtitle translations / word definitions, and sync saved vocabulary cards.`
- **Data Usage Disclosure**:
  - Website content (active subtitle lines sent to DualSub Pro API only when translation or dictionary lookup is triggered).
  - Authentication info (License Token stored in `chrome.storage`).
  - Not sold to third parties; not used for advertising or creditworthiness.
