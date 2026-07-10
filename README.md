# AutoPusher 🚀

Desktopová Electron aplikace pro správu a automatické commitování/pushování více Git repozitářů najednou.

## Funkce

- 📁 **Výběr adresáře** — jeden projekt nebo složka s více projekty
- 🔍 **Check** — automaticky detekuje všechna Git repozitáře a jejich stav
- ✅ **Selektivní push** — vyber si přesně která repo pushnou
- ✍️ **Vlastní commit zprávy** — per-repo nebo globální
- ↓ **Pre-push pull (rebase)** — předejde konfliktům
- 📊 **Diff viewer** — zobrazí přesně co se změnilo
- 🕐 **Historie pushů** — log všech operací
- 🔔 **Systémové notifikace**

## Spuštění

```bash
npm install
npm start
```

## Klávesové zkratky

| Zkratka | Akce |
|---------|------|
| `Ctrl+R` | Refresh / Check |
| `Ctrl+Enter` | Push selected |
| `Escape` | Zavřít modaly |

## Technologie

- **Electron** — desktop shell
- **simple-git** — Git operace
- **Vanilla JS/HTML/CSS** — UI bez frameworku
