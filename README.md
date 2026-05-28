# Prysmn Places Hunter v1.0

Google Places API lead finder for Prysmn. Finds tradies with no website, broken websites, or poor online presence — the real diamonds.

## Setup

1. Get a Google Places API key:
   - Go to https://console.cloud.google.com/
   - Enable **Places API (New)**
   - Create API key in **APIs & Services → Credentials**
   - Free tier: $200/month credit (~600 requests)

2. Install:
   ```bash
   npm install
   ```

3. Set your API key:
   ```bash
   export GOOGLE_PLACES_API_KEY="your-key-here"
   ```

## Usage

### Hunt for leads
```bash
# Basic hunt
node hunt.mjs hunt --trade "plumber" --location "Blacktown NSW"

# More results
node hunt.mjs hunt --trade "landscaper" --location "Sunbury VIC" --max 30

# Shorthand (npm scripts)
npm run hunt -- --trade "roofer" --location "Melbourne"
```

### Research a specific lead
```bash
node hunt.mjs research --place-id "ChIJ..."
```

### Re-score all saved results
```bash
node hunt.mjs score --all
```

## Scoring System (0–30)

| Signal | Points | Why |
|--------|--------|-----|
| No website | +10 | Your ideal buyer |
| Dead/broken website | +8 | They need you |
| Outdated website | +5 | Easy pitch |
| Rating < 2.0 | +5 | Struggling business |
| Rating < 3.0 | +3 | Room to improve |
| No reviews | +3 | Weak online presence |
| < 10 reviews | +2 | Minimal social proof |
| Phone-only (no web) | +4 | Digital virgin |
| No photos | +2 | Bare minimum listing |
| New listing (< 6mo) | +1 | Fresh business |

### Score Tiers
- **18+**: 🔥 Hot lead — contact immediately
- **12–17**: ⚡ Warm — worth a call
- **Below 12**: ❄️ Cold — probably already has decent web presence

## Output

Results are saved to `data/` as JSON files:
- `hunt_plumber_20260528_123456.json` — full hunt results
- `research_Business_Name.json` — detailed research on one lead
